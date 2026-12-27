import { Bot } from "grammy";
import { createServer } from "http";
import { randomBytes } from "crypto";
import { config } from "./config.js";
import db from "./db.js";
import { encryptJWT, decryptJWT } from "./crypto.js";
import { t, userLang, fmtNum, fmtSigned } from "./i18n.js";
import { initAdmin, handleAdmin, createLoginCode, revokeAllSessions } from "./admin.js";
import { ensureWalletsSeeded, listWallets, walletQr, fetchAllBalances, currencyDisplay } from "./wallets.js";
import {
  getAdForUser,
  getAdsForUser,
  getAdRotateSettings,
  getSnoozeHours,
  snoozeAds,
  requestAdRemoval,
  listPrices,
  onAdSnoozed,
  removeAdsFor,
  confirmAdRemoval,
  isAdRemoved,
  countImpression,
  countClick,
  getCreative,
} from "./ads.js";
import {
  onPaymentDetected,
  onDonationConfirmed,
  detectIncoming,
  confirmDonation,
  rejectDonation,
  getDonation,
} from "./donations.js";

const bot = new Bot(config.tgBotToken);
initAdmin(bot, { getAllBalances, wipeUserData });
// разово переносим кошельки из .env в БД, если там ещё пусто
ensureWalletsSeeded(config);

function duoName(duolingoUserId) {
  try {
    const r = db.prepare("SELECT username FROM script_installs WHERE duolingo_user_id = ?").get(String(duolingoUserId));
    return (r && r.username) || String(duolingoUserId);
  } catch {
    return String(duolingoUserId);
  }
}

// пользователь скрыл рекламу на сутки — админу
onAdSnoozed(({ duolingoUserId }) => {
  const uname = duoName(duolingoUserId);
  bot.api.sendMessage(config.adminTgId,
    `😴 <b>Скрыта реклама на время</b>\n\n` +
    `👤 <b>${uname}</b>\n` +
    `🆔 <code>${duolingoUserId}</code>\n` +
    `📅 ${new Date().toLocaleString("ru")}`,
    { parse_mode: "HTML" }
  ).catch(() => {});
});

// пришёл платёж (детект по балансу) — админ подтверждает
onPaymentDetected((d) => {
  const uname = d.duolingoUserId ? duoName(d.duolingoUserId) : "—";
  // есть заявка на отключение с той же валютой — похоже на оплату отключения
  let pendingReq = null;
  try {
    pendingReq = db.prepare(
      "SELECT id, duolingo_user_id, amount FROM ad_removal_requests WHERE status = 'pending' AND currency = ? ORDER BY id DESC LIMIT 1"
    ).get(String(d.currency || "").toUpperCase()) || null;
  } catch {}
  const isAdRemoval = !!pendingReq;
  if (isAdRemoval && pendingReq.duolingo_user_id && !d.duolingoUserId) {
    // привязываем платёж к пользователю из заявки — иначе confirm не знает, кому гасить рекламу
    try {
      db.prepare("UPDATE donations SET duolingo_user_id = ? WHERE id = ?").run(String(pendingReq.duolingo_user_id), d.id);
      d.duolingoUserId = String(pendingReq.duolingo_user_id);
    } catch {}
  }
  const title = isAdRemoval
    ? "💸 <b>Пришёл платёж — похоже на отключение рекламы</b>"
    : "💸 <b>Пришёл платёж</b>";
  const extra = isAdRemoval
    ? `👤 Заявка: <b>${duoName(pendingReq.duolingo_user_id)}</b>\n🆔 <code>${pendingReq.duolingo_user_id}</code>\n`
    : (d.duolingoUserId ? `👤 <b>${uname}</b>\n🆔 <code>${d.duolingoUserId}</code>\n` : "");
  bot.api.sendMessage(config.adminTgId,
    title + "\n\n" +
    `💰 <b>${d.amount} ${d.currency}</b>\n` +
    (d.walletAddress ? `🏦 <code>${d.walletAddress}</code>\n` : "") +
    extra +
    `📅 ${new Date().toLocaleString("ru")}`,
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: isAdRemoval
          ? [
              [{ text: "✅ Откл. рекламы", callback_data: "don_ad_" + d.id }],
              [{ text: "✅ Только донат", callback_data: "don_ok_" + d.id }],
              [{ text: "✖ Отклонить", callback_data: "don_rej_" + d.id }],
            ]
          : [
              [{ text: "✅ Подтвердить", callback_data: "don_ok_" + d.id }],
              [{ text: "✖ Отклонить", callback_data: "don_rej_" + d.id }],
            ],
      },
    }
  ).catch(() => {});
});

// админ подтвердил — применяем следствия
onDonationConfirmed((d) => {
  if (d && d.kind === "ad-removal" && d.duolingoUserId) {
    try {
      removeAdsFor(d.duolingoUserId);
      confirmAdRemovalRequestFor(d.duolingoUserId, d.currency);
    } catch {}
  }
});

function confirmAdRemovalRequestFor(duolingoUserId, currency) {
  try {
    const r = db.prepare(
      "SELECT id FROM ad_removal_requests WHERE status = 'pending' AND duolingo_user_id = ? AND currency = ? ORDER BY id DESC LIMIT 1"
    ).get(String(duolingoUserId), String(currency || "").toUpperCase());
    if (r) confirmAdRemoval(r.id);
  } catch {}
}

/** Заявка на отключение из скрипта — админу (код платежа в note). */
function notifyAdRemovalRequest({ duolingoUserId, currency, amount, note }) {
  const uname = duoName(duolingoUserId);
  bot.api.sendMessage(config.adminTgId,
    "🧾 <b>Заявка на отключение рекламы</b>\n\n" +
    `👤 <b>${uname}</b>\n` +
    `🆔 <code>${duolingoUserId}</code>\n` +
    `💰 <b>${amount} ${currency}</b>\n` +
    (note ? `🔑 Код: <code>${note}</code>\n` : "") +
    `📅 ${new Date().toLocaleString("ru")}`,
    { parse_mode: "HTML" }
  ).catch(() => {});
}

// язык ответа: "en" только если скрипт прислал "en", иначе "ru" (старые пользователи не переключаются)
function langOf(tgId) {
  try {
    return userLang(db.prepare("SELECT lang FROM users WHERE tg_user_id = ?").get(tgId));
  } catch {
    return "ru";
  }
}

// локальная дата (YYYY-MM-DD) — не UTC, чтобы «сегодня» считалось по времени сервера
function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

// ответ на callback + безопасное редактирование («message is not modified» не роняет бота)
async function safeEdit(ctx, text, opts) {
  await ctx.answerCallbackQuery().catch(() => {});
  await ctx.editMessageText(text, opts).catch(() => {});
}

// блокировка забаненных пользователей
bot.use((ctx, next) => {
  if (ctx.from && ctx.from.id) {
    try {
      const banned = db.prepare("SELECT id FROM banned_users WHERE tg_user_id = ?").get(ctx.from.id);
      if (banned) {
        const L = langOf(ctx.from.id);
        // для callback — отвечаем тихо, для команд — сообщение
        if (ctx.callbackQuery) {
          ctx.answerCallbackQuery(t(L, "common.banned")).catch(() => {});
        } else {
          ctx.reply(t(L, "common.banned")).catch(() => {});
        }
        return;
      }
    } catch {}
  }
  return next();
});

// обновляем tg_username при каждом обращении
bot.use((ctx, next) => {
  if (ctx.from && ctx.from.id) {
    try {
      const existing = db.prepare("SELECT id FROM users WHERE tg_user_id = ?").get(ctx.from.id);
      if (existing) {
        db.prepare("UPDATE users SET tg_username = ? WHERE tg_user_id = ?").run(ctx.from.username || "", ctx.from.id);
      }
    } catch {}
  }
  return next();
});

// /start
bot.command("start", (ctx) => {
  const startPayload = ctx.match;
  // bugreport с проверкой привязки
  if (startPayload && startPayload.startsWith("bugreport")) {
    const duoId = startPayload.replace("bugreport_", "").replace("bugreport", "");
    if (duoId) {
      // проверяем: привязан ли этот TG к этому Duolingo ID
      const linked = db.prepare("SELECT * FROM users WHERE tg_user_id = ? AND duolingo_user_id = ?").get(ctx.from.id, duoId);
      if (!linked) {
        ctx.reply(t(langOf(ctx.from.id), "code.duoNotLinked"));
        return;
      }
    }
    bugReportState.set(ctx.from.id, "waiting");
    const L = langOf(ctx.from.id);
    ctx.reply(t(L, "bug.prompt"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "bug_cancel" }]] },
    });
    return;
  }
  if (startPayload) {
    // deep link с кодом линковки
    handleLinkCode(ctx, startPayload);
    return;
  }
  showMainMenu(ctx);
});

// === Меню ===
function mainMenuKeyboard(isAdmin, L) {
  const rows = [
    [
      { text: t(L, "menu.stats"), callback_data: "action_stats" },
      { text: t(L, "menu.friends"), callback_data: "action_friends" },
    ],
    [
      { text: t(L, "menu.league"), callback_data: "action_league" },
    ],
    [
      { text: t(L, "menu.settings"), callback_data: "menu_settings" },
      { text: t(L, "menu.bugreport"), callback_data: "bug_report_start" },
    ],
    [{ text: t(L, "menu.openSite"), url: "https://www.duolingo.com" }],
  ];
  if (isAdmin) {
    rows.push([{ text: "🔧 Админ-панель", callback_data: "menu_admin" }]);
  }
  return { inline_keyboard: rows };
}

function settingsMenuKeyboard(L, tgId) {
  let saverOn = 0;
  let autoDailyOn = 0;
  try {
    const su = db.prepare("SELECT streak_saver, auto_daily_quest FROM users WHERE tg_user_id = ?").get(tgId);
    saverOn = su ? Number(su.streak_saver) || 0 : 0;
    autoDailyOn = su ? Number(su.auto_daily_quest) || 0 : 0;
  } catch {}
  const flag = (v) => (v ? "✅" : "🔕");
  return {
    inline_keyboard: [
      [{ text: t(L, "settings.streakSaver", { flag: flag(saverOn) }), callback_data: "settings_toggle_streaksaver" }],
      [{ text: t(L, "settings.autoDailyQuest", { flag: flag(autoDailyOn) }), callback_data: "settings_toggle_autodaily" }],
      [{ text: t(L, "settings.notify"), callback_data: "settings_notify" }],
      [{ text: t(L, "settings.link"), callback_data: "settings_link" }],
      [{ text: t(L, "common.back"), callback_data: "menu_main" }],
    ],
  };
}

// рендер бан-листа с пагинацией
async function renderBanList(ctx, page) {
  const perPage = 10;
  // бан-лист объединяет баны по тг и по duolingo-профилю
  const tgBans = db.prepare("SELECT * FROM banned_users ORDER BY banned_at DESC").all();
  const duoBans = db.prepare("SELECT * FROM banned_duo ORDER BY banned_at DESC").all();
  const seenBan = new Set();
  const mergedBans = [];
  for (const r of tgBans) {
    const duoS = r.duolingo_user_id ? String(r.duolingo_user_id) : "";
    if (duoS) seenBan.add(duoS);
    mergedBans.push(r);
  }
  for (const r of duoBans) {
    const duoS = String(r.duolingo_user_id);
    if (seenBan.has(duoS)) continue;
    const u = db.prepare("SELECT tg_user_id, tg_username, duolingo_username FROM users WHERE duolingo_user_id = ?").get(duoS);
    mergedBans.push({
      tg_user_id: u && u.tg_user_id ? u.tg_user_id : null,
      tg_username: u && u.tg_username ? u.tg_username : "",
      duolingo_user_id: duoS,
      duolingo_username: u && u.duolingo_username ? u.duolingo_username : "",
      banned_at: r.banned_at,
    });
  }
  const total = mergedBans.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const p = Math.max(1, Math.min(page, totalPages));
  const rows = mergedBans.slice((p - 1) * perPage, (p - 1) * perPage + perPage);

  let text = `🚫 <b>Бан-лист</b> (${total})\n\n`;
  if (!rows.length) {
    text += "Список пуст.";
  } else {
    for (const r of rows) {
      const name = r.tg_username || r.tg_user_id || r.duolingo_username || r.duolingo_user_id;
      const duo = r.duolingo_username || r.duolingo_user_id || "—";
      text += `🚫 <b>${name}</b> · <code>${r.tg_user_id}</code>\n`;
      text += `   duo: ${duo} · ${r.banned_at}\n\n`;
    }
  }

  // кнопки пагинации + разбан для каждого
  const kb = [];
  for (const r of rows) {
    const name = r.tg_username || r.tg_user_id || r.duolingo_username || r.duolingo_user_id;
    kb.push([{ text: "✅ Разбанить " + name, callback_data: r.tg_user_id ? "unban_" + r.tg_user_id : "unban_duo_" + r.duolingo_user_id }]);
  }
  const nav = [];
  if (p > 1) nav.push({ text: "← Назад", callback_data: "banlist_page_" + (p - 1) });
  nav.push({ text: `${p}/${totalPages}`, callback_data: "noop" });
  if (p < totalPages) nav.push({ text: "Вперёд →", callback_data: "banlist_page_" + (p + 1) });
  if (nav.length) kb.push(nav);
  kb.push([{ text: "← В админку", callback_data: "menu_admin" }]);

  await safeEdit(ctx, text, {
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: kb },
  });
}

async function renderSusList(ctx) {
  const total = db.prepare("SELECT COUNT(*) AS n FROM script_installs WHERE suspicious = 1").get().n;
  const rows = db
    .prepare("SELECT duolingo_user_id, username, note FROM script_installs WHERE suspicious = 1 ORDER BY first_seen DESC LIMIT 10")
    .all();
  let text = `⚠️ <b>Сомнительные</b> (${total})\n\n`;
  const kb = [];
  if (!rows.length) text += "Список пуст.";
  for (const r of rows) {
    text += `👤 <b>${r.username || "—"}</b> · <code>${r.duolingo_user_id}</code>`;
    if (r.note) text += `\n📝 ${r.note}`;
    text += "\n\n";
    kb.push([{ text: "✅ Убрать " + (r.username || r.duolingo_user_id), callback_data: "admin_unsus_" + r.duolingo_user_id }]);
  }
  kb.push([{ text: "← В админку", callback_data: "menu_admin" }]);
  await safeEdit(ctx, text, { parse_mode: "HTML", reply_markup: { inline_keyboard: kb } });
}

function adminMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "📊 Статистика бота", callback_data: "admin_stats" },
        { text: "👥 Пользователи с тг", callback_data: "admin_users" },
      ],
      [
        { text: "📦 Установки", callback_data: "admin_installs" },
        { text: "🚫 Бан-лист", callback_data: "admin_banlist" },
      ],
      [
        { text: "🐛 Багрепорты", callback_data: "admin_bugs" },
        { text: "🗑 Очистка данных", callback_data: "admin_cleanup" },
      ],
      [
        { text: "📋 Логи", callback_data: "admin_logs" },
        { text: "💰 Баланс кошельков", callback_data: "admin_balance" },
      ],
      [
        { text: "🌐 Веб-админка", callback_data: "admin_web" },
        { text: "🔒 Выйти со всех сессий", callback_data: "admin_web_revoke" },
      ],
      [{ text: "⚠️ Сомнительные", callback_data: "admin_sus_list" }],
      [{ text: "← Назад", callback_data: "menu_main" }],
    ],
  };
}

// формирование текста главного меню
function mainMenuText(tgId) {
  const user = db.prepare("SELECT duolingo_user_id, duolingo_username FROM users WHERE tg_user_id = ?").get(tgId);
  let text = "";
  const L = langOf(tgId);
  if (user) {
    const uname = user.duolingo_username || user.duolingo_user_id;
    text += t(L, "menu.brand") + `👤 <b>${uname}</b> · <code>${user.duolingo_user_id}</code>\n\n`;
  } else {
    text += t(L, "menu.brand") + t(L, "menu.notLinked");
  }
  text += t(L, "menu.choose");
  return text;
}

function showMainMenu(ctx) {
  const isAdmin = ctx.from.id === config.adminTgId;
  ctx.reply(mainMenuText(ctx.from.id), {
    parse_mode: "HTML",
    reply_markup: mainMenuKeyboard(isAdmin, langOf(ctx.from.id)),
  });
}

// Duolingo может держать игрока в одной из двух лиг (обычная недельная
// 7d9f5dd1… / турнирная Quarterfinals 4b668ba6…) — опрашиваем обе.
const LB_IDS = [
  "7d9f5dd1-8423-491a-91f2-2532052038ce",
  "4b668ba6-288d-4b78-81a3-7b213175ae2c",
];
const LB_HOST = "https://duolingo-leaderboards-prod.duolingo.com/leaderboards";

/**
 * Запрашивает лидерборды Duolingo по всем известным UUID и возвращает
 * первый ответ, где есть живой рейтинг (active.cohort.rankings).
 * Возвращает { status, data } или { status: 0, data: null }.
 */
async function fetchLeagueData(jwt, userId) {
  const headers = { accept: "application/json", cookie: `jwt_token=${jwt}`, authorization: `Bearer ${jwt}` };
  for (const lbId of LB_IDS) {
    try {
      const res = await fetch(
        `${LB_HOST}/${lbId}/users/${userId}?client_unlocked=true&get_reactions=true&_=${Date.now()}`,
        { headers }
      );
      if (res.status !== 200) continue;
      const d = await res.json();
      if (d && d.active && d.active.cohort && d.active.cohort.rankings) {
        return { status: res.status, data: d };
      }
    } catch {}
  }
  // ни одна лига не вернула рейтинг — возвращаем последний ответ для логов
  try {
    const res = await fetch(
      `${LB_HOST}/${LB_IDS[0]}/users/${userId}?client_unlocked=true&get_reactions=true&_=${Date.now()}`,
      { headers }
    );
    return { status: res.status, data: await res.json() };
  } catch {
    return { status: 0, data: null };
  }
}

// сборка текста статистики (используется в экране статистики и после накрутки XP)
async function buildStatsText(user) {
  const L = userLang(user);
  const jwt = decryptJWT(user.jwt_encrypted);
  const res = await fetch(
    `https://www.duolingo.com/2017-06-30/users/${user.duolingo_user_id}?fields=totalXp,streak,name,username,streakData`,
    { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
  );
  const d = await res.json();
  const totalXp = d.totalXp ?? 0;
  const streak = d.streak ?? 0;
  const name = d.name || user.duolingo_username || user.duolingo_user_id;

  // XP в лиге (текущий скор в таблице лиги)
  let leagueXp = null;
  try {
    const { data: ld } = await fetchLeagueData(jwt, user.duolingo_user_id);
    const rankings = (ld && ld.active && ld.active.cohort && ld.active.cohort.rankings) || [];
    const myId = String(user.duolingo_user_id);
    const myIdx = rankings.findIndex((r) => String(r.user_id) === myId);
    if (myIdx >= 0) leagueXp = rankings[myIdx].score;
  } catch {}

  // определяем, занимался ли сегодня
  let todayStatus = t(L, "stats.todayNone");
  try {
    const lastExtended = d.streakData?.currentStreak?.lastExtendedDate;
    if (lastExtended) {
      const today = localDateStr();
      if (lastExtended >= today) todayStatus = t(L, "stats.todayDone");
    }
  } catch {}

  // дневной/недельный XP — из разницы итогов total_xp: концы дней фиксирует
  // ежедневный снапшот (snapshotEndOfDay), разница соседних итогов = точный XP за день.
  const today = localDateStr();
  const weekStart = localDateStr(new Date(Date.now() - 7 * 86400000));
  const anchor = (before) =>
    db.prepare("SELECT total_xp FROM user_stats WHERE duolingo_user_id = ? AND date < ? AND total_xp IS NOT NULL ORDER BY date DESC LIMIT 1")
      .get(user.duolingo_user_id, before);
  const todayBase = anchor(today);
  const weekBase = anchor(weekStart);
  const dayXp = todayBase ? totalXp - Number(todayBase.total_xp) : null;
  db.prepare(`
    INSERT INTO user_stats (duolingo_user_id, date, xp, streak, total_xp)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(duolingo_user_id, date) DO UPDATE SET
      xp = COALESCE(excluded.xp, user_stats.xp),
      streak = COALESCE(excluded.streak, user_stats.streak),
      total_xp = COALESCE(excluded.total_xp, user_stats.total_xp)
  `).run(user.duolingo_user_id, today, dayXp, streak, totalXp);

  let todayXp = dayXp != null ? dayXp : 0;
  if (dayXp == null) {
    const tRow = db.prepare("SELECT xp FROM user_stats WHERE duolingo_user_id = ? AND date = ?").get(user.duolingo_user_id, today);
    todayXp = Number(tRow && tRow.xp) || 0;
  }
  let weekXp;
  if (weekBase) weekXp = totalXp - Number(weekBase.total_xp);
  else {
    const wRow = db.prepare("SELECT SUM(xp) as total FROM user_stats WHERE duolingo_user_id = ? AND date >= ?").get(user.duolingo_user_id, weekStart);
    weekXp = wRow && wRow.total ? wRow.total : 0;
  }

  // график за 7 дней (значения — разницы total_xp; +1 строка вниз как база)
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => t(L, "days." + i));
  const statsRows = db.prepare("SELECT date, xp, total_xp FROM user_stats WHERE duolingo_user_id = ? ORDER BY date DESC LIMIT 8").all(user.duolingo_user_id);
  let chart = "";
  if (statsRows.length > 0) {
    const valOf = (r, nxt) =>
      r.total_xp != null && nxt && nxt.total_xp != null
        ? Number(r.total_xp) - Number(nxt.total_xp)
        : Number(r.xp) || 0;
    const revRows = statsRows
      .slice(0, 7)
      .map((r, i) => ({ date: r.date, xp: valOf(r, statsRows[i + 1]) }))
      .reverse();
    const maxXp = Math.max(1, ...revRows.map((r) => r.xp));
    chart = t(L, "stats.chart");
    for (const r of revRows) {
      const d = new Date(r.date + "T12:00:00");
      const dayLabel = days[d.getDay()];
      const barLen = Math.max(0, Math.min(12, Math.round((r.xp / maxXp) * 12)));
      const bar = "█".repeat(barLen) + "░".repeat(12 - barLen);
      chart += `${dayLabel} ${bar} ${fmtNum(r.xp, L)}\n`;
    }
    chart += "</pre>";
  }

  return (
    t(L, "stats.head") +
    `👤 <b>${name}</b> · <code>${user.duolingo_user_id}</code>\n\n` +
    t(L, "stats.xp", { n: fmtNum(totalXp, L) }) + "\n" +
    t(L, "stats.leagueXp", { n: leagueXp == null ? "—" : fmtNum(leagueXp, L) }) + "\n" +
    t(L, "stats.streakDays", { n: streak }) + "\n" +
    t(L, "stats.todayStatus", { s: todayStatus }) + "\n" +
    t(L, "stats.todayXp", { n: fmtSigned(todayXp, L) }) + "\n" +
    t(L, "stats.weekXp", { n: fmtSigned(weekXp, L) }) + chart
  );
}

function statsKeyboard(L) {
  return {
    inline_keyboard: [
      [{ text: t(L, "stats.getXp"), callback_data: "xp_get" }],
      [{ text: t(L, "stats.streakBtn"), callback_data: "streak_get" }],
      [{ text: t(L, "menu.donate"), callback_data: "donate_menu" }],
      [{ text: t(L, "common.back"), callback_data: "menu_main" }],
    ],
  };
}

// накрутка XP через stories (логика из farmXp("stories") скрипта)
const STORY_SLUG = "fr-en-le-passeport";

async function runXpFarm(user, target) {
  const jwt = decryptJWT(user.jwt_encrypted);
  // язык интерфейса — для fromLanguage в теле запроса
  let fromLanguage = "en";
  try {
    const r = await fetch(
      `https://www.duolingo.com/2017-06-30/users/${user.duolingo_user_id}?fields=fromLanguage,learningLanguage`,
      { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
    );
    const u = await r.json();
    fromLanguage = u.fromLanguage || "en";
  } catch {}

  let earned = 0;
  let fails = 0;
  while (earned < target) {
    let got = 0;
    try {
      const res = await fetch(`https://stories.duolingo.com/api2/stories/${STORY_SLUG}/complete`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          accept: "application/json",
          authorization: "Bearer " + jwt,
        },
        body: JSON.stringify({
          awardXp: true,
          completedBonusChallenge: true,
          fromLanguage: fromLanguage === "en" ? "fr" : fromLanguage,
          learningLanguage: "en",
          hasXpBoost: true,
          illustrationFormat: "svg",
          isFeaturedStoryInPracticeHub: true,
          isLegendaryMode: true,
          isV2Redo: false,
        }),
      });
      if (res.status === 200) {
        const body = await res.json();
        got = Number((body && (body.awardedXp || body.xpGain)) || 499);
      }
    } catch {}
    if (got > 0) {
      earned += got;
      fails = 0;
    } else {
      fails++;
      if (fails >= 5) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (earned < target) {
      await new Promise((r) => setTimeout(r, 350 + Math.floor(Math.random() * 350)));
    }
  }
  return earned;
}

// накрутка серии дней (логика из runStreakFarm скрипта):
// сессии GLOBAL_PRACTICE с endTime в прошлые дни — серия растёт назад
const CHALLENGE_TYPES = [
  "assist","characterIntro","characterMatch","characterPuzzle","characterSelect",
  "characterTrace","characterWrite","completeReverseTranslation","definition",
  "dialogue","extendedMatch","extendedListenMatch","form","freeResponse","gapFill",
  "judge","listen","listenComplete","listenMatch","match","name","listenComprehension",
  "listenIsolation","listenSpeak","listenTap","orderTapComplete","partialListen",
  "partialReverseTranslate","patternTapComplete","radioBinary","radioImageSelect",
  "radioListenMatch","radioListenRecognize","radioSelect","readComprehension",
  "reverseAssist","sameDifferent","select","selectPronunciation","selectTranscription",
  "svgPuzzle","syllableTap","syllableListenTap","speak","tapCloze","tapClozeTable",
  "tapComplete","tapCompleteTable","tapDescribe","translate","transliterate",
  "transliterationAssist","typeCloze","typeClozeTable","typeComplete","typeCompleteTable",
  "writeComprehension",
];

function tzParts(timeZone, date) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out = {};
  dtf.formatToParts(date).forEach((p) => {
    if (p.type !== "literal") out[p.type] = p.value;
  });
  return out;
}

// YYYY-MM-DD в часовом поясе tz
function dateStrInTz(tz, date) {
  const p = tzParts(tz, date);
  return `${p.year}-${p.month}-${p.day}`;
}

// день недели даты YYYY-MM-DD (0 = вс … 6 = сб)
function weekdayOfDateStr(dateStr) {
  return new Date(dateStr + "T12:00:00").getDay();
}

// понедельник недели, содержащей dateStr (YYYY-MM-DD)
function mondayStrOf(dateStr) {
  const d = new Date(dateStr + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// «22–28 окт» / «28 сен – 4 окт»
function fmtRange(startStr, endStr, L) {
  const months = L === "en"
    ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    : ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  const a = new Date(startStr + "T12:00:00");
  const b = new Date(endStr + "T12:00:00");
  const am = months[a.getMonth()];
  const bm = months[b.getMonth()];
  return am === bm
    ? `${a.getDate()}–${b.getDate()} ${bm}`
    : `${a.getDate()} ${am} – ${b.getDate()} ${bm}`;
}

function wallClockToSeconds(timeZone, year, month, day, hour, minute, second) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const parts = tzParts(timeZone, new Date(guess));
  const localAsUtc = Date.UTC(
    +parts.year,
    +parts.month - 1,
    +parts.day,
    +parts.hour,
    +parts.minute,
    +parts.second,
  );
  return Math.floor((guess - (localAsUtc - guess)) / 1000);
}

async function sessionRequest(jwt, method, url, payload) {
  try {
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        accept: "application/json",
        authorization: "Bearer " + jwt,
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    let body = null;
    try { body = await res.json(); } catch {}
    return { status: res.status, body };
  } catch {
    return { status: 0, body: null };
  }
}

async function runStreakFarm(user, target, onProgress) {
  const jwt = decryptJWT(user.jwt_encrypted);
  const u = await (await fetch(
    `https://www.duolingo.com/2017-06-30/users/${user.duolingo_user_id}?fields=timezone,streakData,fromLanguage,learningLanguage`,
    { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
  )).json();
  const tz = u.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const startDate = u.streakData && u.streakData.currentStreak ? u.streakData.currentStreak.startDate : null;
  const fromLanguage = u.fromLanguage || "en";
  const learningLanguage = u.learningLanguage || "en";

  let base;
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    const [y, m, d] = startDate.split("-").map(Number);
    base = { year: y, month: m, day: d };
  } else {
    const p = tzParts(tz, new Date());
    base = { year: +p.year, month: +p.month, day: +p.day };
  }

  let saved = 0;
  let fails = 0;
  for (let i = 0; i < target; i++) {
    const sr = await sessionRequest(jwt, "POST", "https://www.duolingo.com/2017-06-30/sessions", {
      challengeTypes: CHALLENGE_TYPES,
      fromLanguage,
      isFinalLevel: false,
      isV2: true,
      juicy: true,
      learningLanguage,
      smartTipsVersion: 2,
      type: "GLOBAL_PRACTICE",
    });
    if (sr.status !== 200 || !sr.body || !sr.body.id) {
      fails++;
      if (onProgress) onProgress(i, saved, true);
      if (fails >= 5) break;
      await new Promise((r) => setTimeout(r, 2500));
      continue;
    }
    const endSecs = wallClockToSeconds(tz, base.year, base.month, base.day - 1 - i, 12, 0, 0);
    const pr = await sessionRequest(jwt, "PUT", `https://www.duolingo.com/2017-06-30/sessions/${sr.body.id}`, {
      ...sr.body,
      heartsLeft: 5,
      startTime: endSecs - 1,
      endTime: endSecs,
      enableBonusPoints: false,
      failed: false,
      maxInLessonStreak: 9,
      shouldLearnThings: true,
    });
    if (pr.status === 200) {
      saved++;
      fails = 0;
    } else {
      fails++;
      if (fails >= 5) break;
    }
    if (onProgress) onProgress(i, saved, false);
    await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 400)));
  }
  return saved;
}

// === ДРУЗЬЯ: API (логика из скрипта) ===
const FRIENDS_API = "https://www.duolingo.com/2017-06-30/friends";

async function fetchUserList(jwt, userId, kind) {
  const users = [];
  let cursor = null;
  for (let page = 0; page < 30; page++) {
    let url = `${FRIENDS_API}/users/${userId}/${kind}?viewerId=${userId}&limit=100`;
    if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;
    const res = await fetch(url, {
      headers: { accept: "application/json", cookie: `jwt_token=${jwt}` },
    }).catch(() => null);
    if (!res || !res.ok) break;
    const data = await res.json().catch(() => ({}));
    const bucket = data[kind] || data;
    const pageUsers = bucket.users || bucket || [];
    if (Array.isArray(pageUsers)) users.push(...pageUsers);
    cursor = bucket.nextCursor || bucket.cursor || data.nextCursor || data.cursor || null;
    const hasMore = bucket.hasMore ?? data.hasMore ?? (cursor !== null && pageUsers.length > 0);
    if (!hasMore || !cursor || pageUsers.length === 0) break;
  }
  return users.map((u) => ({
    userId: String(u.userId ?? u.id ?? ""),
    username: u.username || "",
    name: u.displayName || u.name || u.username || "",
  }));
}

async function unfollowUser(jwt, myId, targetId) {
  try {
    const res = await fetch(`${FRIENDS_API}/users/${myId}/follow/${targetId}`, {
      method: "DELETE",
      headers: { accept: "application/json", authorization: "Bearer " + jwt },
    });
    return res.status === 200 || res.status === 201 || res.status === 204;
  } catch { return false; }
}

async function blockUser(jwt, myId, targetId) {
  try {
    const res = await fetch(`${FRIENDS_API}/users/${myId}/block/${targetId}`, {
      method: "POST",
      headers: { accept: "application/json", authorization: "Bearer " + jwt },
    });
    return res.status === 200 || res.status === 201;
  } catch { return false; }
}

function getExclusions(user) {
  try {
    return new Set(JSON.parse(user.exclude_list || "[]").map(String));
  } catch { return new Set(); }
}

// запись в action_log → уйдёт в историю скрипта (undo там)
function logBotAction(duoId, type, ids, name) {
  try {
    db.prepare("INSERT INTO action_log (duolingo_user_id, type, ids, name, ts) VALUES (?, ?, ?, ?, ?)")
      .run(String(duoId), type, JSON.stringify(ids.map(String)), name, Date.now());
  } catch {}
}

function loadFriendScan(duoId) {
  const row = db.prepare("SELECT data FROM friend_scan WHERE duolingo_user_id = ?").get(String(duoId));
  if (!row) return null;
  try { return JSON.parse(row.data); } catch { return null; }
}

// скан активности (логика из scanFriendsActivity скрипта)
async function runFriendsScan(user, targets, daysLimit, onProgress, shouldStop) {
  const jwt = decryptJWT(user.jwt_encrypted);
  const results = [];
  for (let i = 0; i < targets.length; i++) {
    if (shouldStop && shouldStop()) break;
    const r = targets[i];
    let inactive = false;
    let inactiveDays = 999;
    try {
      const res = await fetch(
        `https://www.duolingo.com/2017-06-30/users/${r.userId}?fields=totalXp,streak,streakData`,
        { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
      );
      const data = await res.json();
      const streakData = data && data.streakData;
      const cur = streakData && streakData.currentStreak;
      let activityTs = NaN;
      if (cur) {
        const lastExt = cur.lastExtendedDate ? Date.parse(cur.lastExtendedDate) : NaN;
        const start = cur.startDate ? Date.parse(cur.startDate) : NaN;
        activityTs = Number.isFinite(lastExt) ? lastExt : start;
      }
      if (!Number.isFinite(activityTs) && streakData && streakData.previousStreak && streakData.previousStreak.endDate) {
        activityTs = Date.parse(streakData.previousStreak.endDate);
      }
      if (Number.isFinite(activityTs)) {
        inactiveDays = Math.floor((Date.now() - activityTs) / 86400000);
        inactive = inactiveDays >= daysLimit;
      } else {
        inactive = !cur || !cur.startDate;
        inactiveDays = inactive ? 999 : 0;
      }
    } catch {}
    results.push({ userId: r.userId, name: r.name, iFollow: !!r.iFollow, inactive, inactiveDays });
    if (onProgress) onProgress(i + 1, targets.length);
    await new Promise((rr) => setTimeout(rr, 300 + Math.floor(Math.random() * 250)));
  }
  return results;
}

// запуск скана: правит сообщение (chatId, messageId), порог — параметр (только этот скан)
async function startFriendsScan(user, daysLimit, chatId, messageId, tgId) {
  const L = userLang(user);
  const edit = (text, replyMarkup) =>
    bot.api.editMessageText(chatId, messageId, text, { parse_mode: "HTML", reply_markup: replyMarkup }).catch(() => {});
  const cache = friendsCache.get(tgId);
  // подписки ∪ подписчики (как фильтр «Неактивные» в скрипте)
  const byId = new Map();
  for (const u of (cache ? cache.following : [])) byId.set(String(u.userId), { userId: String(u.userId), name: u.name, iFollow: true });
  for (const f of (cache ? cache.followers : [])) {
    const id = String(f.userId);
    if (!byId.has(id)) byId.set(id, { userId: id, name: f.name, iFollow: false });
  }
  const targets = [...byId.values()];
  if (!targets.length) {
    await edit(t(L, "scan.needFriends"), {
      inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]],
    });
    return;
  }
  if (friendsRunning.has(tgId)) {
    await edit(t(L, "scan.busy"), {
      inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]],
    });
    return;
  }
  friendsRunning.add(tgId);
  friendsScanStop.delete(tgId);
  const stopKb = { inline_keyboard: [[{ text: t(L, "scan.stop"), callback_data: "friends_scan_stop" }]] };
  await edit(t(L, "scan.progress", { done: 0, total: targets.length }), stopKb);
  let lastEdit = 0;
  try {
    const items = await runFriendsScan(user, targets, daysLimit, (done, total) => {
      const now = Date.now();
      if (now - lastEdit < 2000) return;
      lastEdit = now;
      edit(t(L, "scan.progress", { done, total }), stopKb);
    }, () => friendsScanStop.has(tgId));
    const stopped = friendsScanStop.has(tgId);
    try {
      db.prepare(`
        INSERT INTO friend_scan (duolingo_user_id, data, scanned_at)
        VALUES (?, ?, ?)
        ON CONFLICT(duolingo_user_id) DO UPDATE SET data = excluded.data, scanned_at = excluded.scanned_at
      `).run(String(user.duolingo_user_id), JSON.stringify({ items, daysLimit }), Date.now());
    } catch {}
    const inactive = items.filter((r) => r.inactive);
    const tail = t(L, "scan.tail", { n: inactive.length, d: daysLimit });
    await edit(
      stopped
        ? t(L, "scan.stopped", { done: items.length, total: targets.length, tail })
        : t(L, "scan.checked", { n: items.length, tail }),
      {
        inline_keyboard: [
          [{ text: t(L, "scan.unfInactive"), callback_data: "friends_unf_inactive" }],
          [{ text: t(L, "scan.blockInactive"), callback_data: "friends_block_inactive" }],
          [{ text: t(L, "common.back"), callback_data: "action_friends" }],
        ],
      }
    );
  } catch {
    await edit(t(L, "scan.error"), {
      inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]],
    });
  } finally {
    friendsRunning.delete(tgId);
    friendsScanStop.delete(tgId);
  }
}

// === УВЕДОМЛЕНИЯ: настройки ===
const NOTIFY_COLS = { practice: "remind_practice", league: "league_overtake", updates: "script_updates", follows: "follow_changes", digest: "digest" };

function getNotifyPrefs(tgId) {
  const row = db.prepare("SELECT * FROM notify_prefs WHERE tg_user_id = ?").get(tgId);
  return {
    remind_practice: row ? Number(row.remind_practice) : 1,
    league_overtake: row ? Number(row.league_overtake) : 1,
    script_updates: row ? Number(row.script_updates) : 1,
    follow_changes: row ? Number(row.follow_changes) : 1,
    digest: row ? Number(row.digest) : 1,
    last_reminder_date: row ? row.last_reminder_date : null,
    last_digest_date: row ? row.last_digest_date : null,
  };
}

function upsertNotifyPrefs(tgId, p) {
  db.prepare(`
    INSERT INTO notify_prefs (tg_user_id, remind_practice, league_overtake, script_updates, follow_changes, digest, last_reminder_date, last_digest_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(tg_user_id) DO UPDATE SET
      remind_practice = excluded.remind_practice,
      league_overtake = excluded.league_overtake,
      script_updates = excluded.script_updates,
      follow_changes = excluded.follow_changes,
      digest = excluded.digest,
      last_reminder_date = excluded.last_reminder_date,
      last_digest_date = excluded.last_digest_date
  `).run(tgId, p.remind_practice, p.league_overtake, p.script_updates, p.follow_changes, p.digest, p.last_reminder_date ?? null, p.last_digest_date ?? null);
}

function toggleNotify(tgId, key) {
  const col = NOTIFY_COLS[key];
  if (!col) return;
  const p = getNotifyPrefs(tgId);
  p[col] = p[col] ? 0 : 1;
  upsertNotifyPrefs(tgId, p);
}

function markReminder(tgId, date) {
  const p = getNotifyPrefs(tgId);
  p.last_reminder_date = date;
  upsertNotifyPrefs(tgId, p);
}

function notifyKeyboard(prefs, L) {
  const flag = (v) => (v ? "✅" : "🔕");
  return {
    inline_keyboard: [
      [{ text: t(L, "notify.practice", { flag: flag(prefs.remind_practice) }), callback_data: "notify_toggle_practice" }],
      [{ text: t(L, "notify.league", { flag: flag(prefs.league_overtake) }), callback_data: "notify_toggle_league" }],
      [{ text: t(L, "notify.follows", { flag: flag(prefs.follow_changes) }), callback_data: "notify_toggle_follows" }],
      [{ text: t(L, "notify.digest", { flag: flag(prefs.digest) }), callback_data: "notify_toggle_digest" }],
      [{ text: t(L, "notify.updates", { flag: flag(prefs.script_updates) }), callback_data: "notify_toggle_updates" }],
      [{ text: t(L, "common.back"), callback_data: "menu_settings" }],
    ],
  };
}

function cmpVersion(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

// sub (числовой id) из JWT — для проверки, что запрос от владельца аккаунта
function jwtSub(jwt) {
  try {
    const b64 = String(jwt).split(".")[1] || "";
    const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
    const p = JSON.parse(Buffer.from(norm, "base64").toString("utf8"));
    return p && p.sub != null ? String(p.sub) : null;
  } catch {
    return null;
  }
}

// бан по duolingo-профилю (действует и без тг-привязки)
function isDuoBanned(duoId) {
  if (!duoId) return false;
  try {
    return !!db.prepare("SELECT 1 AS ok FROM banned_duo WHERE duolingo_user_id = ?").get(String(duoId));
  } catch {
    return false;
  }
}

function banDuoUser(duoId, reason) {
  if (!duoId) return;
  try {
    db.prepare("INSERT OR REPLACE INTO banned_duo (duolingo_user_id, reason, banned_at) VALUES (?, ?, datetime('now'))")
      .run(String(duoId), reason || "");
  } catch {}
}

function unbanDuoUser(duoId) {
  if (!duoId) return;
  try {
    db.prepare("DELETE FROM banned_duo WHERE duolingo_user_id = ?").run(String(duoId));
  } catch {}
}

// облачный бэкап доступен только после привязки TG (строка в users)
function isTgLinked(duoId) {
  return !!db.prepare("SELECT 1 AS ok FROM users WHERE duolingo_user_id = ?").get(String(duoId));
}

// полная очистка данных пользователя при отвязке
function wipeUserData(tgId, duoId) {
  try {
    if (duoId) {
      const id = String(duoId);
      db.prepare("DELETE FROM backups WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM user_stats WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM action_log WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM friend_scan WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM league_snapshot WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM friends_snapshot WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM pending_changes WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM xp_farm_log WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM link_codes WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM script_installs WHERE duolingo_user_id = ?").run(id);
      db.prepare("DELETE FROM users WHERE duolingo_user_id = ?").run(id);
    }
    if (tgId) {
      db.prepare("DELETE FROM users WHERE tg_user_id = ?").run(tgId);
      db.prepare("DELETE FROM notify_prefs WHERE tg_user_id = ?").run(tgId);
    }
  } catch {}
}

// === ДОНАТЫ: кошельки и балансы (логика из yaroytdownload) ===
const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

// TRON base58check-адрес → hex-параметр для balanceOf(address)
function tronAddressToParam(addr) {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const c of String(addr)) {
    const i = A.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const hex = n.toString(16).padStart(50, "0"); // 25 байт: 41 + адрес + checksum
  return hex.slice(2, 42).padStart(64, "0");
}

async function getKaspaBalance(address) {
  const res = await fetch(`${config.kaspaApiUrl}/addresses/${address}/balance`);
  const d = await res.json();
  const b = parseInt(d.balance, 10);
  return Number.isFinite(b) ? b / 100000000 : null;
}

async function getTonBalance(address) {
  const res = await fetch(`${config.tonApiUrl}/getAddressBalance?address=${encodeURIComponent(address)}`);
  const d = await res.json();
  const b = parseInt(d.result, 10);
  return Number.isFinite(b) ? b / 1000000000 : null;
}

async function getUsdtBalance(address) {
  const param = tronAddressToParam(address);
  if (!param) return null;
  const headers = { "Content-Type": "application/json" };
  if (config.tronApiKey) headers["TRON-PRO-API-KEY"] = config.tronApiKey;
  const res = await fetch(`${config.tronApiUrl}/wallet/triggerconstantcontract`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      // visible: true — адреса в base58, иначе TronGrid читает их как hex и падает с TRC-20 error
      visible: true,
      owner_address: address,
      contract_address: USDT_TRC20_CONTRACT,
      function_selector: "balanceOf(address)",
      parameter: param,
    }),
  });
  const d = await res.json();
  const hex = d && d.constant_result && d.constant_result[0];
  if (!hex) return null;
  return parseInt(hex, 16) / 1000000;
}

async function getAllBalances() {
  // все кошельки из БД (порядок и состав — как в админке)
  return fetchAllBalances();
}

function fmtBalance(balance, currency) {
  if (balance == null) return `❌ Ошибка получения ${currency}`;
  if (balance === 0) return `0.00 ${currency}`;
  return balance.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + ` ${currency}`;
}

function buildBalanceMessage(balances) {
  let msg = "💰 <b>Баланс кошельков:</b>\n\n";
  const list = Array.isArray(balances) ? balances : [];
  if (!list.length) {
    return msg + "ℹ️ Кошельки не настроены";
  }
  for (const b of list) {
    msg += `${walletIcon(b.currency)} <b>${b.label || currencyDisplay(b.currency)}:</b> ${fmtBalance(b.balance, currencyDisplay(b.currency))}\n`;
  }
  return msg;
}

function donateMenuText(L) {
  return t(L, "donate.text");
}

// иконка по валюте; незнакомая валюта — без иконки
function walletIcon(currency) {
  const c = String(currency || "").toUpperCase();
  if (c === "KAS") return "💎";
  if (c === "TON" || c === "GRAM") return "💠";
  if (c === "USDT" || c === "TRX") return "💵";
  if (c === "BTC") return "₿";
  if (c === "ETH") return "⟠";
  return "💰";
}

function donateMenuKeyboard(L) {
  // только кошельки с галочкой «показывать в тг», в порядке из админки
  const rows = [];
  const crypto = listWallets("tg").map((w) => ({
    text: walletIcon(w.currency) + " " + (w.label || currencyDisplay(w.currency)),
    callback_data: "donate_w_" + w.id,
  }));
  for (let i = 0; i < crypto.length; i += 2) rows.push(crypto.slice(i, i + 2));
  if (!crypto.length) rows.push([{ text: t(L, "donate.noWallets"), callback_data: "noop" }]);
  rows.push([{ text: t(L, "common.back"), callback_data: "menu_main" }]);
  return { inline_keyboard: rows };
}

function donateAddressView(walletId, L) {
  const w = listWallets().find((x) => Number(x.id) === Number(walletId) && Number(x.showTg));
  if (!w) {
    return {
      text: t(L, "donate.walletMissing", { label: String(walletId) }),
      kb: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "donate_menu" }]] },
    };
  }
  const cur = String(w.currency || "").toUpperCase();
  const info =
    cur === "USDT"
      ? t(L, "donate.usdtInfo")
      : cur === "KAS"
        ? t(L, "donate.kaspaInfo")
        : cur === "TON" || cur === "GRAM"
          ? t(L, "donate.tonInfo")
          : "";
  const title = walletIcon(cur) + " <b>" + escHtml(cur) + (w.label ? " · " + escHtml(w.label) : "") + "</b>";
  return {
    text: title + "\n\n" + t(L, "donate.addr", { addr: w.address, info }),
    kb: { inline_keyboard: [[{ text: t(L, "common.backToDoante"), callback_data: "donate_menu" }]] },
  };
}

function escHtml(s) {
  const AMP = "&" + "amp;";
  const LT = "&" + "lt;";
  const GT = "&" + "gt;";
  const QU = "&" + "quot;";
  return String(s == null ? "" : s)
    .split("&").join(AMP)
    .split("<").join(LT)
    .split(">").join(GT)
    .split('"').join(QU);
}

// обработка инлайн-кнопок
bot.on("callback_query", async (ctx) => {
  const data = ctx.callbackQuery.data;
  const isAdmin = ctx.from.id === config.adminTgId;
  const L = langOf(ctx.from.id);

  // навигация по меню
  if (data === "menu_main") {
    await ctx.editMessageText(mainMenuText(ctx.from.id), {
      parse_mode: "HTML",
      reply_markup: mainMenuKeyboard(isAdmin, langOf(ctx.from.id)),
    });
    return;
  }
  if (data === "menu_settings") {
    const L = langOf(ctx.from.id);
    await ctx.editMessageText(t(L, "settings.title"), {
      reply_markup: settingsMenuKeyboard(L, ctx.from.id),
    });
    return;
  }
  if (data === "menu_admin") {
    if (!isAdmin) {
      await ctx.answerCallbackQuery("⛔ Нет доступа");
      return;
    }
    await ctx.editMessageText("🔧 Админ-панель\n\nВыберите раздел:", {
      reply_markup: adminMenuKeyboard(),
    });
    return;
  }

  // вход в веб-админку: одноразовый код в ссылке
  if (data === "admin_web") {
    if (ctx.from.id !== config.adminTgId) {
      await ctx.answerCallbackQuery("⛔ Нет доступа");
      return;
    }
    const code = createLoginCode();
    const link = config.adminWebUrl + "#code=" + code;
    await safeEdit(
      ctx,
      "🌐 <b>Веб-админка</b>\n\nСсылка для входа (одноразовая, действует 5 минут):\n<a href=\"" + link + "\">" + link + "</a>\n\nСессия запомнится на 30 дней; завершить — кнопка «Выйти со всех сессий».",
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "← В админку", callback_data: "menu_admin" }]] },
      },
    );
    return;
  }

  if (data === "admin_web_revoke") {
    if (ctx.from.id !== config.adminTgId) {
      await ctx.answerCallbackQuery("⛔ Нет доступа");
      return;
    }
    revokeAllSessions();
    await safeEdit(ctx, "🔒 Все веб-сессии завершены.", {
      reply_markup: { inline_keyboard: [[{ text: "← В админку", callback_data: "menu_admin" }]] },
    });
    return;
  }

  // реальная статистика
  if (data === "action_stats") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.editMessageText(t(L, "stats.notLinked"), {
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
      });
      return;
    }
    await ctx.editMessageText(t(langOf(ctx.from.id), "stats.loading"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(langOf(ctx.from.id), "common.back"), callback_data: "menu_main" }]] },
    });
    try {
      const msg = await buildStatsText(user);
      await ctx.editMessageText(msg, {
        parse_mode: "HTML",
        reply_markup: statsKeyboard(userLang(user)),
      });
    } catch (e) {
      await ctx.editMessageText(t(langOf(ctx.from.id), "stats.error"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(langOf(ctx.from.id), "common.back"), callback_data: "menu_main" }]] },
      });
    }
    return;
  }

  // === ЛИГА ===
  if (data === "action_league" || data === "league_refresh") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.editMessageText(t(L, "league.notLinked"), {
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
      });
      return;
    }
    await ctx.editMessageText(t(L, "league.loading"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
    });
    try {
      const jwt = decryptJWT(user.jwt_encrypted);
      const { status: resStatus, data: d } = await fetchLeagueData(jwt, user.duolingo_user_id);
      console.log("[league] API status=" + resStatus + " keys=" + Object.keys(d || {}).join(",") + " rankings=" + ((d && d.active && d.active.cohort && d.active.cohort.rankings) ? d.active.cohort.rankings.length : 0));
      const rankings = (d && d.active && d.active.cohort && d.active.cohort.rankings) || [];
      const myId = String(user.duolingo_user_id);
      const myIdx = rankings.findIndex((r) => String(r.user_id) === myId);
      const myScore = myIdx >= 0 ? rankings[myIdx].score : 0;

      const medals = ["🥇", "🥈", "🥉"];
      let table = t(L, "league.title");
      for (let i = 0; i < Math.min(rankings.length, 15); i++) {
        const r = rankings[i];
        const isMe = String(r.user_id) === myId;
        const gap = r.score - myScore;
        const medal = medals[i] || (i + 1) + ".";
        const dot = isMe ? "●" : gap > 0 ? "🟢" : gap < 0 ? "🔴" : "●";
        const gapStr = isMe
          ? t(L, "league.you")
          : gap > 0
            ? "+" + fmtNum(gap, L)
            : gap < 0
              ? "−" + fmtNum(Math.abs(gap), L)
              : "0";
        table += `${medal} <b>${r.display_name || r.user_id}</b>\n`;
        table += `${dot} <code>${fmtNum(r.score, L)}</code>  ${gapStr}\n\n`;
      }
      table += t(L, "league.myPlace", { n: myIdx >= 0 ? myIdx + 1 : "—" });

      await ctx.editMessageText(table, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: t(L, "league.farmTo"), callback_data: "farm_menu" }],
            [{ text: t(L, "league.refresh"), callback_data: "league_refresh" }, { text: t(L, "common.back"), callback_data: "menu_main" }],
          ],
        },
      });
    } catch (e) {
      await ctx.editMessageText(t(L, "league.error"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
      });
    }
    return;
  }

  // меню выбора места для фарма
  if (data === "farm_menu") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) return;
    try {
      const jwt = decryptJWT(user.jwt_encrypted);
      const { data: d } = await fetchLeagueData(jwt, user.duolingo_user_id);
      const rankings = (d && d.active && d.active.cohort && d.active.cohort.rankings) || [];
      const myId = String(user.duolingo_user_id);
      const myIdx = rankings.findIndex((r) => String(r.user_id) === myId);
      const myRank = myIdx >= 0 ? myIdx + 1 : 0;

      // кнопки только мест выше текущего
      const medals = ["🥇", "🥈", "🥉"];
      const rows = [];
      const btns = [];
      for (let i = 1; i < myRank; i++) {
        const label = i <= 3 ? medals[i - 1] + " " + i : String(i);
        btns.push({ text: label, callback_data: "farm_target_" + i });
        if (btns.length === 5) { rows.push(btns.splice(0)); }
      }
      if (btns.length) rows.push(btns);
      rows.push([{ text: t(L, "common.back"), callback_data: "action_league" }]);

      await ctx.editMessageText(t(L, "leagueFarm.intro", { rank: myRank }), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: rows },
      });
    } catch {
      await ctx.answerCallbackQuery(t(L, "common.error"));
    }
    return;
  }

  // фарм до места
  if (data.startsWith("farm_target_")) {
    const targetRank = parseInt(data.replace("farm_target_", ""), 10);
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) return;
    const jwt = decryptJWT(user.jwt_encrypted);
    const myId = String(user.duolingo_user_id);

    await ctx.editMessageText(t(L, "leagueFarm.start", { n: targetRank }), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [] },
    });

    const headers = { accept: "application/json", cookie: `jwt_token=${jwt}`, authorization: `Bearer ${jwt}` };

    async function getRankings() {
      const { data: d } = await fetchLeagueData(jwt, myId);
      return (d && d.active && d.active.cohort && d.active.cohort.rankings) || [];
    }

    async function addXp(amount) {
      // XP через stories (полный формат из скрипта)
      const res = await fetch("https://stories.duolingo.com/api2/stories/fr-en-le-passeport/complete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          accept: "application/json",
          authorization: "Bearer " + (jwt || ""),
          cookie: `jwt_token=${jwt}`,
        },
        body: JSON.stringify({
          awardXp: true,
          completedBonusChallenge: true,
          fromLanguage: "fr",
          learningLanguage: "en",
          hasXpBoost: true,
          illustrationFormat: "svg",
          isFeaturedStoryInPracticeHub: true,
          isLegendaryMode: true,
          isV2Redo: false,
        }),
      });
      return res.ok;
    }

    let iterations = 0;
    const maxIterations = 200; // страховка
    while (iterations < maxIterations) {
      iterations++;
      const rankings = await getRankings();
      const myIdx = rankings.findIndex((r) => String(r.user_id) === myId);
      const myRank = myIdx >= 0 ? myIdx + 1 : 0;

      if (myRank > 0 && myRank <= targetRank) {
        // цель достигнута
        const medals = ["🥇", "🥈", "🥉"];
        let table = t(L, "leagueFarm.done", { n: myRank });
        for (let i = 0; i < Math.min(rankings.length, 15); i++) {
          const r = rankings[i];
          const isMe = String(r.user_id) === myId;
          const gap = r.score - (myIdx >= 0 ? rankings[myIdx].score : 0);
          const medal = medals[i] || (i + 1) + ".";
          const dot = isMe ? "●" : gap > 0 ? "🟢" : gap < 0 ? "🔴" : "●";
          const gapStr = isMe
            ? t(L, "league.you")
            : gap > 0
              ? "+" + fmtNum(gap, L)
              : gap < 0
                ? "−" + fmtNum(Math.abs(gap), L)
                : "0";
          table += `${medal} <b>${r.display_name || r.user_id}</b>\n`;
          table += `${dot} <code>${fmtNum(r.score, L)}</code>  ${gapStr}\n\n`;
        }
        await ctx.editMessageText(table, {
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_league" }]] },
        });
        return;
      }

      // добавляем XP
      await addXp(50);
      await new Promise((r) => setTimeout(r, 1500));

      // обновляем прогресс
      const newRankings = await getRankings();
      const newIdx = newRankings.findIndex((r) => String(r.user_id) === myId);
      const newRank = newIdx >= 0 ? newIdx + 1 : 0;
      const myNewScore = newIdx >= 0 ? newRankings[newIdx].score : 0;

      await ctx.editMessageText(
        t(L, "leagueFarm.progress", { n: targetRank, r: newRank, x: fmtNum(myNewScore, L), i: iterations }),
        { parse_mode: "HTML", reply_markup: { inline_keyboard: [] } }
      ).catch(() => {});
    }

    await ctx.editMessageText(t(L, "leagueFarm.limit"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_league" }]] },
    });
    return;
  }

  // === БАН ПО ПРОФИЛЮ (кнопка в оповещении о новом пользователе) ===
  if (data.startsWith("admin_duoban_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const banId = String(data.replace("admin_duoban_", ""));
    const linkedBan = db.prepare("SELECT * FROM users WHERE duolingo_user_id = ?").get(banId);
    banDuoUser(banId);
    if (linkedBan && linkedBan.tg_user_id) {
      db.prepare(`INSERT OR IGNORE INTO banned_users (tg_user_id, tg_username, duolingo_user_id, duolingo_username, reason)
        VALUES (?, ?, ?, ?, '')`).run(linkedBan.tg_user_id, linkedBan.tg_username || "", banId, linkedBan.duolingo_username || "");
    }
    await ctx.answerCallbackQuery("🚫 Забанен (тг + профиль)");
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[{ text: "🚫 Забанен", callback_data: "noop" }]],
    }).catch(() => {});
    return;
  }

  // === ДОНАТЫ / ОПЛАТА ОТКЛЮЧЕНИЯ РЕКЛАМЫ ===
  if (data.startsWith("don_ok_") || data.startsWith("don_ad_") || data.startsWith("don_rej_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const action = data.startsWith("don_ok_") ? "ok" : data.startsWith("don_ad_") ? "ad" : "rej";
    const did = Number(data.replace(/^don_(ok|ad|rej)_/, ""));
    const d = getDonation(did);
    if (!d) { await ctx.answerCallbackQuery("Донат не найден"); return; }
    if (d.status !== "pending") { await ctx.answerCallbackQuery("Уже обработан"); return; }
    if (action === "rej") {
      rejectDonation(did);
      await ctx.answerCallbackQuery("✖ Отклонён");
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [[{ text: "✖ Отклонён", callback_data: "noop" }]],
      }).catch(() => {});
      return;
    }
    if (action === "ad") {
      // подтверждаем донат как оплату отключения рекламы
      db.prepare("UPDATE donations SET kind = 'ad-removal' WHERE id = ?").run(did);
      // кому гасить рекламу: из доната или из ближайшей заявки
      let uid = d.duolingoUserId || "";
      if (!uid) {
        try {
          const req = db.prepare(
            "SELECT duolingo_user_id FROM ad_removal_requests WHERE status = 'pending' AND currency = ? ORDER BY id DESC LIMIT 1"
          ).get(String(d.currency || "").toUpperCase());
          uid = req ? String(req.duolingo_user_id || "") : "";
        } catch {}
      }
      if (uid) {
        try { db.prepare("UPDATE donations SET duolingo_user_id = ? WHERE id = ?").run(uid, did); } catch {}
      }
      confirmDonation(did);
      if (uid) removeAdsFor(uid);
      confirmAdRemovalRequestFor(uid, d.currency);
      await ctx.answerCallbackQuery("✅ Реклама отключена");
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [[{ text: "✅ Реклама отключена", callback_data: "noop" }]],
      }).catch(() => {});
      return;
    }
    confirmDonation(did);
    await ctx.answerCallbackQuery("✅ Подтверждён");
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[{ text: "✅ Подтверждён", callback_data: "noop" }]],
    }).catch(() => {});
    return;
  }

  // === СОМНИТЕЛЬНЫЕ ===
  if (data === "admin_sus_list") {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    await renderSusList(ctx);
    return;
  }
  if (data.startsWith("admin_unsus_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const unsId = String(data.replace("admin_unsus_", ""));
    db.prepare("UPDATE script_installs SET suspicious = 0 WHERE duolingo_user_id = ?").run(unsId);
    await ctx.answerCallbackQuery("✅ Убран из сомнительных");
    await renderSusList(ctx);
    return;
  }
  if (data.startsWith("admin_sus_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const susId = String(data.replace("admin_sus_", ""));
    if (susId && susId !== "list") {
      db.prepare("UPDATE script_installs SET suspicious = 1 WHERE duolingo_user_id = ?").run(susId);
      await ctx.answerCallbackQuery("⚠️ Добавлен в сомнительные");
      await ctx.editMessageReplyMarkup({
        inline_keyboard: [[{ text: "⚠️ В списке сомнительных", callback_data: "noop" }]],
      }).catch(() => {});
    }
    return;
  }

  // === БАН ===
  if (data.startsWith("ban_user_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const targetTgId = parseInt(data.replace("ban_user_", ""), 10);
    if (isNaN(targetTgId)) { await ctx.answerCallbackQuery("❌ Неверный ID"); return; }
    if (targetTgId === config.adminTgId) {
      await ctx.answerCallbackQuery("⛔ Нельзя забанить самого себя");
      return;
    }
    const targetUser = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(targetTgId);
    if (targetUser) {
      db.prepare(`INSERT OR IGNORE INTO banned_users (tg_user_id, tg_username, duolingo_user_id, duolingo_username, reason)
        VALUES (?, ?, ?, ?, ?)`).run(
        targetTgId, targetUser.tg_username || "", targetUser.duolingo_user_id || "", targetUser.duolingo_username || "", ""
      );
    } else {
      db.prepare(`INSERT OR IGNORE INTO banned_users (tg_user_id) VALUES (?)`).run(targetTgId);
    }
    if (targetUser) banDuoUser(targetUser.duolingo_user_id);
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[{ text: "🚫 Забанен", callback_data: "noop" }]],
    }).catch(() => {});
    await ctx.answerCallbackQuery("🚫 Пользователь забанен");
    return;
  }

  if (data.startsWith("unban_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const targetTgId = parseInt(data.replace("unban_", ""), 10);
    const banRow = db.prepare("SELECT duolingo_user_id FROM banned_users WHERE tg_user_id = ?").get(targetTgId);
    if (banRow && banRow.duolingo_user_id) unbanDuoUser(banRow.duolingo_user_id);
    db.prepare("DELETE FROM banned_users WHERE tg_user_id = ?").run(targetTgId);
    await ctx.answerCallbackQuery("✅ Разбанен");
    // обновляем бан-лист
    const page = 1;
    await renderBanList(ctx, page);
    return;
  }

  if (data.startsWith("unban_duo_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const duoUid = String(data.replace("unban_duo_", ""));
    unbanDuoUser(duoUid);
    const duoUser = db.prepare("SELECT tg_user_id FROM users WHERE duolingo_user_id = ?").get(duoUid);
    if (duoUser && duoUser.tg_user_id) db.prepare("DELETE FROM banned_users WHERE tg_user_id = ?").run(duoUser.tg_user_id);
    await ctx.answerCallbackQuery("✅ Разбанен");
    await renderBanList(ctx, 1);
    return;
  }

  // бан-лист
  if (data === "admin_banlist" || data.startsWith("banlist_page_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const page = data.startsWith("banlist_page_") ? parseInt(data.replace("banlist_page_", ""), 10) : 1;
    await renderBanList(ctx, page);
    return;
  }

  // === АДМИН: СТАТИСТИКА ===
  if (data === "admin_stats") {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const userCount = db.prepare("SELECT COUNT(*) as n FROM users").get().n;
    const backupCount = db.prepare("SELECT COUNT(*) as n FROM backups").get().n;
    const codeCount = db.prepare("SELECT COUNT(*) as n FROM link_codes WHERE used = 0 AND expires_at > ?").get(Date.now()).n;
    const installCount = db.prepare("SELECT COUNT(*) as n FROM script_installs").get().n;
    const banCount = db.prepare("SELECT COUNT(*) as n FROM banned_users").get().n;
    // версии скрипта: сколько человек на каждой (по последнему sync-stats)
    const verRows = db.prepare("SELECT version, build, COUNT(*) as n FROM script_installs GROUP BY version, build").all();
    let verLine = "";
    if (verRows.length) {
      const known = verRows.filter((r) => r.version).sort((a, b) => cmpVersion(b.version, a.version));
      const unknown = verRows.filter((r) => !r.version);
      // агрегируем по версии, внутри — разбивка по источнику сборки (github / public)
      const byVer = new Map();
      for (const r of known) {
        if (!byVer.has(r.version)) byVer.set(r.version, { n: 0, builds: new Map() });
        const e = byVer.get(r.version);
        e.n += r.n;
        const b = r.build || "?";
        e.builds.set(b, (e.builds.get(b) || 0) + r.n);
      }
      const parts = [...byVer.entries()].map(([v, e]) => {
        const bl = [...e.builds.entries()].map(([b, n]) => `${b}: ${n}`).join(", ");
        return `${v} — ${e.n} (${bl})`;
      });
      const unknownN = unknown.reduce((s, r) => s + r.n, 0);
      if (unknownN) parts.push(`без версии — ${unknownN}`);
      verLine = `\n   📈 ${parts.join(" · ")}`;
    }
    await ctx.editMessageText(
      `📊 <b>Статистика бота</b>\n\n` +
      `🔗 Привязок Telegram: <b>${userCount}</b>\n` +
      `📦 Установок скрипта: <b>${installCount}</b>${verLine}\n` +
      `💾 Бэкапов: <b>${backupCount}</b>\n` +
      `🔑 Активных кодов: <b>${codeCount}</b>\n` +
      `🚫 Забанено: <b>${banCount}</b>`,
      {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "← Назад", callback_data: "menu_admin" }]] },
      }
    );
    return;
  }

  // === АДМИН: ПОЛЬЗОВАТЕЛИ ===
  if (data === "admin_users" || data.startsWith("users_page_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const page = data.startsWith("users_page_") ? parseInt(data.replace("users_page_", ""), 10) : 1;
    const perPage = 5;
    const total = db.prepare("SELECT COUNT(*) as n FROM users").get().n;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const p = Math.max(1, Math.min(page, totalPages));
    const rows = db.prepare("SELECT * FROM users ORDER BY linked_at DESC LIMIT " + perPage + " OFFSET " + ((p - 1) * perPage)).all();

    let text = `👥 <b>Пользователи с тг</b> (${total})\n\n`;
    if (!rows.length) {
      text += "Нет привязанных аккаунтов.";
    }
    const kb = [];
    for (const r of rows) {
      const duoName = r.duolingo_username || r.duolingo_user_id || "—";
      const duoNameHtml = profileLink({ name: duoName, username: r.duolingo_username, id: r.duolingo_user_id });
      const tgName = r.tg_username || r.tg_user_id;
      const hasJwt = r.jwt_encrypted ? "✓" : "✗";
      text += `👤 <b>${duoNameHtml}</b>\n`;
      text += `   🆔 <code>${r.duolingo_user_id || "—"}</code>\n`;
      text += `   📱 @${tgName} · <code>${r.tg_user_id}</code>\n`;
      text += `   🔑 JWT: ${hasJwt} · 📅 ${r.linked_at}\n\n`;
      kb.push([
        { text: "🚫 Забанить " + duoName, callback_data: "ban_user_" + r.tg_user_id },
      ]);
    }
    const nav = [];
    if (p > 1) nav.push({ text: "← Назад", callback_data: "users_page_" + (p - 1) });
    nav.push({ text: `${p}/${totalPages}`, callback_data: "noop" });
    if (p < totalPages) nav.push({ text: "Вперёд →", callback_data: "users_page_" + (p + 1) });
    if (nav.length) kb.push(nav);
    kb.push([{ text: "← В админку", callback_data: "menu_admin" }]);

    await safeEdit(ctx, text, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: kb },
    });
    return;
  }

  // === АДМИН: УСТАНОВКИ ===
  if (data === "admin_installs" || data.startsWith("installs_page_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const page = data.startsWith("installs_page_") ? parseInt(data.replace("installs_page_", ""), 10) : 1;
    const perPage = 10;
    const total = db.prepare("SELECT COUNT(*) as n FROM script_installs").get().n;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const p = Math.max(1, Math.min(page, totalPages));
    const rows = db.prepare("SELECT * FROM script_installs ORDER BY first_seen DESC LIMIT " + perPage + " OFFSET " + ((p - 1) * perPage)).all();

    let text = `📦 <b>Установки скрипта</b> (${total})\n\n`;
    if (!rows.length) {
      text += "Нет данных.";
    }
    for (const r of rows) {
      const name = r.username || r.duolingo_user_id;
      const nameHtml = profileLink({ name, username: r.username, id: r.duolingo_user_id });
      text += `📦 <b>${nameHtml}</b> · <code>${r.duolingo_user_id}</code>\n`;
      text += `   📅 ${r.first_seen}${r.version ? " · v" + r.version : ""}${r.build ? " · " + r.build : ""}\n\n`;
    }
    const kb = [];
    const nav = [];
    if (p > 1) nav.push({ text: "← Назад", callback_data: "installs_page_" + (p - 1) });
    nav.push({ text: `${p}/${totalPages}`, callback_data: "noop" });
    if (p < totalPages) nav.push({ text: "Вперёд →", callback_data: "installs_page_" + (p + 1) });
    if (nav.length) kb.push(nav);
    kb.push([{ text: "← В админку", callback_data: "menu_admin" }]);

    await safeEdit(ctx, text, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: kb },
    });
    return;
  }

  // === ДРУЗЬЯ ===
  if (data === "action_friends") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.editMessageText(t(L, "friends.notLinked"), {
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
      }).catch(() => {});
      return;
    }
    await ctx.editMessageText(t(L, "friends.loading"), { parse_mode: "HTML" }).catch(() => {});
    try {
      const jwt = decryptJWT(user.jwt_encrypted);
      const myId = user.duolingo_user_id;
      const [following, followers] = await Promise.all([
        fetchUserList(jwt, myId, "following"),
        fetchUserList(jwt, myId, "followers"),
      ]);
      const followersSet = new Set(followers.map((f) => String(f.userId)));
      const nonFollowers = following.filter((u) => !followersSet.has(String(u.userId)));
      friendsCache.set(ctx.from.id, { myId, following, followers, nonFollowers });
      await ctx.editMessageText(
        t(L, "friends.summary", { a: following.length, b: followers.length, c: nonFollowers.length }),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [
              [{ text: t(L, "friends.unfNonf"), callback_data: "friends_unfollow_nonf" }],
              [{ text: t(L, "friends.activity"), callback_data: "friends_scan" }],
              [{ text: t(L, "common.back"), callback_data: "menu_main" }],
            ],
          },
        }
      ).catch(() => {});
    } catch {
      await ctx.editMessageText(t(L, "friends.error"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_main" }]] },
      }).catch(() => {});
    }
    return;
  }

  if (data === "friends_unfollow_nonf") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    const cache = friendsCache.get(ctx.from.id);
    const excl = getExclusions(user || {});
    const targets = cache ? cache.nonFollowers.filter((u) => !excl.has(String(u.userId))) : [];
    if (!targets.length) {
      await safeEdit(ctx, t(L, "unf.noTargets"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    await safeEdit(ctx, t(L, "unf.confirm", { n: targets.length }), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: t(L, "unf.yes", { n: targets.length }), callback_data: "friends_unfollow_nonf_go" }],
          [{ text: t(L, "common.back"), callback_data: "action_friends" }],
        ],
      },
    });
    return;
  }

  if (data === "friends_unfollow_nonf_go" || data === "friends_unf_inactive_go" || data === "friends_block_inactive_go") {
    await ctx.answerCallbackQuery();
    const isBlock = data === "friends_block_inactive_go";
    const isNonf = data === "friends_unfollow_nonf_go";
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await safeEdit(ctx, t(L, "unf.notLinked"), {
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    const excl = getExclusions(user);
    let targets = [];
    let title = "";
    if (isNonf) {
      const cache = friendsCache.get(ctx.from.id);
      targets = cache ? cache.nonFollowers.filter((u) => !excl.has(String(u.userId))) : [];
      title = t(L, "unf.title");
    } else {
      const scan = loadFriendScan(user.duolingo_user_id);
      const items = scan ? (scan.items || []) : [];
      targets = items.filter((r) => r.inactive && !excl.has(String(r.userId)) && (isBlock || r.iFollow));
      title = isBlock ? t(L, "act.titleBlock") : t(L, "act.titleUnf");
    }
    const opLabel = isBlock ? t(L, "act.progressBlock") : t(L, "act.progressUnf");
    if (!targets.length) {
      await safeEdit(ctx, title + t(L, "act.noTargets"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    if (friendsRunning.has(ctx.from.id)) {
      await safeEdit(ctx, title + t(L, "act.busy"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    friendsRunning.add(ctx.from.id);
    const jwt = decryptJWT(user.jwt_encrypted);
    const myId = user.duolingo_user_id;
    let ok = 0;
    const ids = [];
    let lastEdit = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const success = isBlock ? await blockUser(jwt, myId, t.userId) : await unfollowUser(jwt, myId, t.userId);
        if (success) { ok++; ids.push(String(t.userId)); }
        const now = Date.now();
        if (now - lastEdit >= 2000 || i === targets.length - 1) {
          lastEdit = now;
          await ctx.editMessageText(`${title}\n\n${opLabel} ${i + 1}/${targets.length}… (+${ok})`, {
            parse_mode: "HTML",
          }).catch(() => {});
        }
        await new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 250)));
      }
      const name = isNonf
        ? t(L, "act.logNonf", { n: ok })
        : isBlock
          ? t(L, "act.logBlock", { n: ok })
          : t(L, "act.logUnf", { n: ok });
      logBotAction(user.duolingo_user_id, isBlock ? "block_mass" : "unfollow_mass", ids, name);
      await ctx.editMessageText(
        title + t(L, "act.done", { ok, n: targets.length }),
        {
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
        }
      ).catch(() => {});
    } catch {
      await ctx.editMessageText(title + t(L, "act.error", { ok, n: targets.length }), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      }).catch(() => {});
    } finally {
      friendsRunning.delete(ctx.from.id);
    }
    return;
  }

  if (data === "friends_scan_stop") {
    friendsScanStop.add(ctx.from.id);
    await ctx.answerCallbackQuery(t(L, "scan.stopping")).catch(() => {});
    return;
  }

  if (data === "friends_scan") {
    await ctx.answerCallbackQuery();
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await safeEdit(ctx, t(L, "scan.title") + "\n\n" + t(L, "unf.notLinked"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    // выбор порога — применяется только к этому скану
    await safeEdit(ctx, t(L, "scan.thresholdAsk"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: t(L, "scan.d7"), callback_data: "friends_scan_d_7" }, { text: t(L, "scan.d14"), callback_data: "friends_scan_d_14" }, { text: t(L, "scan.d30"), callback_data: "friends_scan_d_30" }],
          [{ text: t(L, "scan.custom"), callback_data: "friends_scan_custom" }],
          [{ text: t(L, "common.back"), callback_data: "action_friends" }],
        ],
      },
    });
    return;
  }

  if (/^friends_scan_d_\d+$/.test(data)) {
    await ctx.answerCallbackQuery();
    const daysLimit = parseInt(data.replace("friends_scan_d_", ""), 10);
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await safeEdit(ctx, t(L, "scan.title") + "\n\n" + t(L, "unf.notLinked"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    const msg = ctx.callbackQuery.message;
    await startFriendsScan(user, daysLimit, msg.chat.id, msg.message_id, ctx.from.id);
    return;
  }

  if (data === "friends_scan_custom") {
    const msg = ctx.callbackQuery.message;
    scanDaysState.set(ctx.from.id, { chatId: msg.chat.id, messageId: msg.message_id });
    await safeEdit(ctx, t(L, "scan.customAsk"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "friends_scan" }]] },
    });
    return;
  }

  if (data === "friends_unf_inactive" || data === "friends_block_inactive") {
    await ctx.answerCallbackQuery();
    const isBlock = data === "friends_block_inactive";
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    const excl = getExclusions(user || {});
    const scan = user ? loadFriendScan(user.duolingo_user_id) : null;
    const items = scan ? (scan.items || []) : [];
    const targets = items.filter((r) => r.inactive && !excl.has(String(r.userId)) && (isBlock || r.iFollow));
    const title = isBlock ? t(L, "act.titleBlock") : t(L, "act.titleUnf");
    const verb = isBlock ? t(L, "act.verbBlock") : t(L, "act.verbUnf");
    const verbShort = isBlock ? t(L, "act.verbBlock") : t(L, "act.progressUnf");
    if (!targets.length) {
      await safeEdit(ctx, title + t(L, "act.noTargetsScan"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "action_friends" }]] },
      });
      return;
    }
    await safeEdit(ctx, title + "\n\n" + t(L, "act.confirm", { verb, n: targets.length }), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: t(L, "act.yes", { verb: verbShort, n: targets.length }), callback_data: isBlock ? "friends_block_inactive_go" : "friends_unf_inactive_go" }],
          [{ text: t(L, "common.back"), callback_data: "action_friends" }],
        ],
      },
    });
    return;
  }

  // === XP БУСТ ===
  if (data === "xp_get") {
    streakAmountState.delete(ctx.from.id);
    xpAmountState.set(ctx.from.id, "waiting");
    await safeEdit(ctx, t(L, "xp.ask"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "xp_cancel" }]] },
    });
    return;
  }

  if (data === "xp_cancel") {
    xpAmountState.delete(ctx.from.id);
    await safeEdit(ctx, t(L, "xp.cancelled"), {
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.backToStats"), callback_data: "action_stats" }]] },
    });
    return;
  }

  // === СЕРИЯ ДНЕЙ ===
  if (data === "streak_get") {
    xpAmountState.delete(ctx.from.id);
    streakAmountState.set(ctx.from.id, "waiting");
    await safeEdit(ctx, t(L, "streak.ask"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "streak_cancel" }]] },
    });
    return;
  }

  if (data === "streak_cancel") {
    streakAmountState.delete(ctx.from.id);
    await safeEdit(ctx, t(L, "xp.cancelled"), {
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.backToStats"), callback_data: "action_stats" }]] },
    });
    return;
  }

  // === БАГРЕПОРТЫ ===
  if (data === "bug_report_start") {
    bugReportState.set(ctx.from.id, "waiting");
    await safeEdit(ctx, t(L, "bug.prompt"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "bug_cancel" }]] },
    });
    return;
  }

  if (data === "bug_cancel") {
    bugReportState.delete(ctx.from.id);
    bugReplyState.delete(ctx.from.id);
    await safeEdit(ctx, t(L, "bug.cancelled"), {
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.backToMenu"), callback_data: "menu_main" }]] },
    });
    return;
  }

  if (data.startsWith("bug_accept_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const bugId = parseInt(data.replace("bug_accept_", ""), 10);
    const bug = db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId);
    if (!bug) { await ctx.answerCallbackQuery("Багрепорт не найден"); return; }
    if (bug.status !== "received") { await ctx.answerCallbackQuery("Уже обработан"); return; }
    db.prepare("UPDATE bug_reports SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(bugId);
    await ctx.answerCallbackQuery("✅ Принято в работу");
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[
        { text: "🔄 В работе", callback_data: "noop" },
        { text: "💬 Ответить", callback_data: "bug_reply_" + bugId },
      ]],
    }).catch(() => {});
    // уведомление пользователю
    bot.api.sendMessage(Number(bug.tg_user_id),
      t(langOf(Number(bug.tg_user_id)), "bug.accepted"),
    ).catch(() => {});
    return;
  }

  if (data.startsWith("bug_reject_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const bugId = parseInt(data.replace("bug_reject_", ""), 10);
    const bugR = db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId);
    if (!bugR) { await ctx.answerCallbackQuery("Багрепорт не найден"); return; }
    if (bugR.status !== "received") { await ctx.answerCallbackQuery("Уже обработан"); return; }
    db.prepare("UPDATE bug_reports SET status = 'rejected', updated_at = datetime('now') WHERE id = ?").run(bugId);
    await ctx.answerCallbackQuery("❌ Отклонено");
    await ctx.editMessageReplyMarkup({
      inline_keyboard: [[{ text: "❌ Отклонён", callback_data: "noop" }]],
    }).catch(() => {});
    // пользователю НЕ отправляем уведомление об отклонении
    return;
  }

  if (data.startsWith("bug_complete_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const bugId = parseInt(data.replace("bug_complete_", ""), 10);
    const bug = db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId);
    if (!bug) { await ctx.answerCallbackQuery("Багрепорт не найден"); return; }
    if (bug.status !== "in_progress") { await ctx.answerCallbackQuery("Нельзя выполнить — не в работе"); return; }
    db.prepare("UPDATE bug_reports SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(bugId);
    await ctx.answerCallbackQuery("✅ Выполнено");
    if (bug) {
      bot.api.sendMessage(Number(bug.tg_user_id), t(langOf(Number(bug.tg_user_id)), "bug.doneMsg")).catch(() => {});
    }
    return;
  }

  if (data.startsWith("bug_reply_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    const bugId = parseInt(data.replace("bug_reply_", ""), 10);
    // запрашиваем текст ответа
    bugReplyState.set(ctx.from.id, bugId);
    await ctx.answerCallbackQuery().catch(() => {});
    await ctx.reply("💬 Введите текст ответа пользователю:");
    return;
  }

  // список багрепортов по статусам
  if (data === "admin_bugs" || data.startsWith("bugs_")) {
    if (ctx.from.id !== config.adminTgId) { await ctx.answerCallbackQuery("⛔ Нет доступа"); return; }
    let status = "received";
    let page = 1;
    if (data.startsWith("bugs_")) {
      const m = data.match(/^bugs_(.+)_(\d+)$/);
      if (m) {
        status = m[1];
        page = parseInt(m[2], 10) || 1;
      }
    }
    const statusLabels = {
      received: "📥 Полученные",
      in_progress: "🔄 В работе",
      completed: "✅ Выполненные",
      rejected: "❌ Отклонённые",
    };
    const perPage = 5;
    const total = db.prepare("SELECT COUNT(*) as n FROM bug_reports WHERE status = ?").get(status).n;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const p = Math.max(1, Math.min(page, totalPages));
    const rows = db.prepare("SELECT * FROM bug_reports WHERE status = ? ORDER BY updated_at DESC LIMIT " + perPage + " OFFSET " + ((p - 1) * perPage)).all(status);

    // собираем текст и кнопки
    const SEP = "━━━━━━━━━━━━━━━━━━";
    let text = "🐛 <b>" + (statusLabels[status] || status) + "</b> (" + total + ")\n\n";
    const kb = [];
    if (!rows.length) {
      text += "Нет записей.";
    }
    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const name = r.tg_username || r.tg_user_id;
      text += SEP + "\n";
      text += "<b>" + (idx + 1) + ".</b> " + (r.message || "").substring(0, 120) + ((r.message || "").length > 120 ? "…" : "") + "\n";
      text += "@" + name + " · " + r.created_at + "\n";
      if (r.admin_reply) text += "💬 " + r.admin_reply.substring(0, 80) + "\n";
      if (status === "received") {
        kb.push([
          { text: "✅ Принять " + (idx + 1), callback_data: "bug_accept_" + r.id },
          { text: "❌ Отклонить " + (idx + 1), callback_data: "bug_reject_" + r.id },
        ]);
      } else if (status === "in_progress") {
        kb.push([
          { text: "✅ Выполнено " + (idx + 1), callback_data: "bug_complete_" + r.id },
          { text: "💬 Ответить " + (idx + 1), callback_data: "bug_reply_" + r.id },
        ]);
      }
    }
    if (rows.length) text += SEP;

    // фильтры
    kb.push([
      { text: "📥", callback_data: "bugs_received_1" },
      { text: "🔄", callback_data: "bugs_in_progress_1" },
      { text: "✅", callback_data: "bugs_completed_1" },
      { text: "❌", callback_data: "bugs_rejected_1" },
    ]);
    // пагинация
    const nav = [];
    if (p > 1) nav.push({ text: "← Назад", callback_data: "bugs_" + status + "_" + (p - 1) });
    nav.push({ text: p + "/" + totalPages, callback_data: "noop" });
    if (p < totalPages) nav.push({ text: "Вперёд →", callback_data: "bugs_" + status + "_" + (p + 1) });
    if (nav.length) kb.push(nav);
    kb.push([{ text: "← В админку", callback_data: "menu_admin" }]);

    await safeEdit(ctx, text, {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: kb },
    });
    return;
  }

  // === НЕ ТЕРЯТЬ СТРИК ===
  if (data === "settings_toggle_streaksaver") {
    try {
      const su = db.prepare("SELECT streak_saver FROM users WHERE tg_user_id = ?").get(ctx.from.id);
      const on = su ? Number(su.streak_saver) || 0 : 0;
      db.prepare("UPDATE users SET streak_saver = ? WHERE tg_user_id = ?").run(on ? 0 : 1, ctx.from.id);
    } catch {}
    await safeEdit(ctx, t(L, "settings.title"), {
      reply_markup: settingsMenuKeyboard(L, ctx.from.id),
    });
    return;
  }

  // === АВТО DAILY КВЕСТ ===
  if (data === "settings_toggle_autodaily") {
    try {
      const su = db.prepare("SELECT auto_daily_quest FROM users WHERE tg_user_id = ?").get(ctx.from.id);
      const on = su ? Number(su.auto_daily_quest) || 0 : 0;
      db.prepare("UPDATE users SET auto_daily_quest = ? WHERE tg_user_id = ?").run(on ? 0 : 1, ctx.from.id);
    } catch {}
    await safeEdit(ctx, t(L, "settings.title"), {
      reply_markup: settingsMenuKeyboard(L, ctx.from.id),
    });
    return;
  }

  // === УВЕДОМЛЕНИЯ ===
  if (data === "settings_notify" || data.startsWith("notify_toggle_")) {
    if (data.startsWith("notify_toggle_")) {
      toggleNotify(ctx.from.id, data.replace("notify_toggle_", ""));
    }
    await safeEdit(ctx, t(L, "notify.title"), {
      parse_mode: "HTML",
      reply_markup: notifyKeyboard(getNotifyPrefs(ctx.from.id), L),
    });
    return;
  }

  // === ЛИНКОВКА ===
  if (data === "settings_link") {
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user) {
      await safeEdit(ctx, t(L, "link.notLinked"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_settings" }]] },
      });
      return;
    }
    const tgName = user.tg_username || ctx.from.username || String(user.tg_user_id);
    await safeEdit(ctx, t(L, "link.linked", {
      duo: user.duolingo_username || user.duolingo_user_id,
      duoId: user.duolingo_user_id,
      tg: tgName,
      tgId: user.tg_user_id,
      date: user.linked_at,
    }), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: t(L, "link.unlinkBtn"), callback_data: "settings_unlink" }],
          [{ text: t(L, "common.back"), callback_data: "menu_settings" }],
        ],
      },
    });
    return;
  }

  if (data === "settings_unlink") {
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user) {
      await safeEdit(ctx, t(L, "link.notLinkedShort"), {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(L, "common.back"), callback_data: "menu_settings" }]] },
      });
      return;
    }
    await safeEdit(ctx, t(L, "link.unlinkConfirm"), {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: t(L, "link.unlinkYes"), callback_data: "settings_unlink_go" }],
          [{ text: t(L, "common.back"), callback_data: "settings_link" }],
        ],
      },
    });
    return;
  }

  if (data === "settings_unlink_go") {
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (user) wipeUserData(user.tg_user_id, user.duolingo_user_id);
    await safeEdit(ctx, t(L, "link.unlinked"), {
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: t(L, "common.backToMenu"), callback_data: "menu_main" }]] },
    });
    return;
  }

  // === ДОНАТЫ ===
  if (data === "donate_menu") {
    await ctx.answerCallbackQuery(t(L, "donate.answer")).catch(() => {});
    // отдельным сообщением, чтобы не затирать исходное (дайджест/статистика)
    await ctx.reply(donateMenuText(L), {
      parse_mode: "HTML",
      reply_markup: donateMenuKeyboard(L),
    }).catch(() => {});
    bot.api.sendMessage(config.adminTgId,
      `💝 <b>Донат меню</b>\n👤 @${ctx.from.username || ctx.from.id} (ID: <code>${ctx.from.id}</code>) открыл меню донатов`,
      { parse_mode: "HTML" }
    ).catch(() => {});
    return;
  }

  if (data.startsWith("donate_w_")) {
    const walletId = Number(data.replace("donate_w_", ""));
    const view = donateAddressView(walletId, L);
    await safeEdit(ctx, view.text, {
      parse_mode: "HTML",
      reply_markup: view.kb,
    });
    try {
      const w = listWallets().find((x) => Number(x.id) === walletId);
      if (w) {
        bot.api.sendMessage(config.adminTgId,
          `${walletIcon(w.currency)} <b>Донат: ${escHtml(w.currency)}</b>\n👤 @${ctx.from.username || ctx.from.id} (ID: <code>${ctx.from.id}</code>) открыл адрес`,
          { parse_mode: "HTML" }
        ).catch(() => {});
      }
    } catch {}
    return;
  }

  if (data === "admin_balance") {
    if (ctx.from.id !== config.adminTgId) {
      await ctx.answerCallbackQuery("⛔ Нет доступа");
      return;
    }
    await safeEdit(ctx, "💰 <b>Баланс кошельков</b>\n\n⏳ Получаю балансы...", { parse_mode: "HTML" });
    try {
      const balances = await getAllBalances();
      await safeEdit(ctx, buildBalanceMessage(balances), {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🔄 Обновить", callback_data: "admin_balance" }, { text: "← В админку", callback_data: "menu_admin" }],
          ],
        },
      });
    } catch {
      await safeEdit(ctx, "❌ Ошибка получения балансов. Попробуйте позже.", {
        reply_markup: {
          inline_keyboard: [
            [{ text: "🔄 Обновить", callback_data: "admin_balance" }, { text: "← В админку", callback_data: "menu_admin" }],
          ],
        },
      });
    }
    return;
  }

  // заглушки — «в разработке»
  const stubs = {
    admin_cleanup: "🗑 Очистка данных",
    admin_logs: "📋 Логи",
  };
  if (data === "noop") {
    await ctx.answerCallbackQuery();
    return;
  }
  if (stubs[data]) {
    await safeEdit(ctx, stubs[data] + "\n\n⏳ В разработке…", {
      reply_markup: { inline_keyboard: [[{ text: "← Назад", callback_data: "menu_main" }]] },
    });
    return;
  }

  await ctx.answerCallbackQuery();
});

// /help
bot.command("help", (ctx) => {
  const L = langOf(ctx.from.id);
  ctx.reply(
    "📋 Duolingo Helper Bot\n\n" + t(L, "start.noLink"),
    { reply_markup: mainMenuKeyboard(ctx.from.id === config.adminTgId, L) }
  );
});

// /status
bot.command("status", (ctx) => {
  const tgId = ctx.from.id;
  const L = langOf(tgId);
  const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(tgId);
  if (!user) {
    ctx.reply(t(L, "status.notLinked"));
    return;
  }
  ctx.reply(t(L, "status.linked", {
    name: user.duolingo_username || user.duolingo_user_id,
    id: user.duolingo_user_id,
    date: user.linked_at,
  }));
});

// /unlink
bot.command("unlink", async (ctx) => {
  const tgId = ctx.from.id;
  const L = langOf(tgId);
  const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(tgId);
  if (!user) {
    ctx.reply(t(L, "unlink.notLinked"));
    return;
  }
  wipeUserData(tgId, user.duolingo_user_id);
  ctx.reply(t(L, "unlink.done"));
});

// /bugreport — отправка бага
const bugReportState = new Map(); // tg_id -> "waiting"
const bugReplyState = new Map(); // tg_id -> bugId
const xpAmountState = new Map(); // tg_id -> "waiting" (ждём количество XP)
const xpRunning = new Set(); // tg_id — накрутка уже идёт
const streakAmountState = new Map(); // tg_id -> "waiting" (ждём количество дней серии)
const streakRunning = new Set(); // tg_id — накрутка серии уже идёт
const friendsCache = new Map(); // tg_id -> { myId, following, followers, nonFollowers }
const friendsRunning = new Set(); // tg_id — действие с друзьями уже идёт
const friendsScanStop = new Set(); // tg_id — флаг остановки скана активности
const scanDaysState = new Map(); // tg_id -> { chatId, messageId } — ждём порог неактивности
bot.command("bugreport", (ctx) => {
  bugReportState.set(ctx.from.id, "waiting");
  const L = langOf(ctx.from.id);
  ctx.reply(t(L, "bug.prompt"), {
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: t(L, "common.cancel"), callback_data: "bug_cancel" }]] },
  });
});

// приём текста бага и количества XP
bot.on("message:text", async (ctx) => {
  const L = langOf(ctx.from.id);
  // если ждём количество XP — запускаем накрутку
  if (xpAmountState.get(ctx.from.id) === "waiting") {
    const raw = ctx.message.text.trim();
    if (raw.startsWith("/")) {
      return; // команда — не мешаем
    }
    xpAmountState.delete(ctx.from.id);
    const amount = parseInt(raw, 10);
    if (!Number.isFinite(amount) || amount < 50) {
      await ctx.reply(t(L, "xp.min50"));
      xpAmountState.set(ctx.from.id, "waiting");
      return;
    }
    const target = Math.min(99999, amount);
    if (xpRunning.has(ctx.from.id)) {
      await ctx.reply(t(L, "xp.running"));
      return;
    }
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.reply(t(L, "xp.noJwt"));
      return;
    }
    const statusMsg = await ctx.reply(t(L, "xp.progress"), { parse_mode: "HTML" });
    xpRunning.add(ctx.from.id);
    try {
      const earned = await runXpFarm(user, target);
      // лог накруток — для дайджеста
      if (earned > 0) {
        try {
          db.prepare("INSERT INTO xp_farm_log (duolingo_user_id, amount, ts) VALUES (?, ?, ?)")
            .run(String(user.duolingo_user_id), earned, Date.now());
        } catch {}
      }
      const statsText = await buildStatsText(user);
      await ctx.api.editMessageText(
        statusMsg.chat.id,
        statusMsg.message_id,
        (earned ? t(L, "xp.done", { n: fmtNum(earned, L) }) : t(L, "xp.none")) + statsText,
        {
          parse_mode: "HTML",
          reply_markup: statsKeyboard(L),
        }
      ).catch(() => {});
    } catch (e) {
      await ctx.api.editMessageText(
        statusMsg.chat.id,
        statusMsg.message_id,
        t(L, "xp.error"),
        { reply_markup: statsKeyboard(L) }
      ).catch(() => {});
    } finally {
      xpRunning.delete(ctx.from.id);
    }
    return;
  }

  // если ждём количество дней серии — запускаем накрутку
  if (streakAmountState.get(ctx.from.id) === "waiting") {
    const raw = ctx.message.text.trim();
    if (raw.startsWith("/")) {
      return; // команда — не мешаем
    }
    streakAmountState.delete(ctx.from.id);
    const amount = parseInt(raw, 10);
    if (!Number.isFinite(amount) || amount < 1) {
      await ctx.reply(t(L, "streak.min1"));
      streakAmountState.set(ctx.from.id, "waiting");
      return;
    }
    const target = Math.min(365, amount);
    if (streakRunning.has(ctx.from.id)) {
      await ctx.reply(t(L, "streak.running"));
      return;
    }
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.reply(t(L, "xp.noJwt"));
      return;
    }
    const statusMsg = await ctx.reply(
      t(L, "streak.progress", { d: 0, t: target, ok: 0, warn: "" }) + t(L, "streak.tail"),
      { parse_mode: "HTML" }
    );
    streakRunning.add(ctx.from.id);
    try {
      let lastEdit = 0;
      const saved = await runStreakFarm(user, target, (i, ok, isFail) => {
        // обновляем прогресс не чаще раза в 2 секунды
        const now = Date.now();
        if (now - lastEdit < 2000) return;
        lastEdit = now;
        const day = Math.min(i + 1, target);
        ctx.api.editMessageText(
          statusMsg.chat.id,
          statusMsg.message_id,
          t(L, "streak.progress", { d: day, t: target, ok, warn: isFail ? " ⚠️" : "" }) + t(L, "streak.tail"),
          { parse_mode: "HTML" }
        ).catch(() => {});
      });
      const statsText = await buildStatsText(user);
      await ctx.api.editMessageText(
        statusMsg.chat.id,
        statusMsg.message_id,
        (saved ? t(L, "streak.done", { n: saved }) : t(L, "streak.none")) + statsText,
        {
          parse_mode: "HTML",
          reply_markup: statsKeyboard(L),
        }
      ).catch(() => {});
    } catch (e) {
      await ctx.api.editMessageText(
        statusMsg.chat.id,
        statusMsg.message_id,
        t(L, "streak.error"),
        { reply_markup: statsKeyboard(L) }
      ).catch(() => {});
    } finally {
      streakRunning.delete(ctx.from.id);
    }
    return;
  }

  // если ждём порог неактивности для скана
  if (scanDaysState.has(ctx.from.id)) {
    const raw = ctx.message.text.trim();
    if (raw.startsWith("/")) {
      return; // команда — не мешаем
    }
    const st = scanDaysState.get(ctx.from.id);
    scanDaysState.delete(ctx.from.id);
    const days = parseInt(raw, 10);
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      await ctx.reply(t(L, "scan.customAsk"));
      scanDaysState.set(ctx.from.id, st);
      return;
    }
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user || !user.jwt_encrypted) {
      await ctx.reply(t(L, "unf.notLinked"));
      return;
    }
    await startFriendsScan(user, days, st.chatId, st.messageId, ctx.from.id);
    return;
  }

  // если ждём багрепорт — сохраняем
  if (bugReportState.get(ctx.from.id) === "waiting") {
    bugReportState.delete(ctx.from.id);
    const text = ctx.message.text;
    if (text.startsWith("/")) {
      // это команда, не баг — пропускаем
      bugReportState.set(ctx.from.id, "waiting");
      return;
    }
    if (!text || text.length < 5) {
      ctx.reply(t(L, "bug.tooShort"));
      return;
    }
    // проверка привязки TG
    const user = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
    if (!user) {
      bugReportState.delete(ctx.from.id);
      ctx.reply(t(L, "bug.needLink"));
      return;
    }
    // rate limit: 1 баг в 5 минут
    const recentBug = db.prepare("SELECT created_at FROM bug_reports WHERE tg_user_id = ? ORDER BY created_at DESC LIMIT 1").get(ctx.from.id);
    if (recentBug) {
      const elapsed = Date.now() - new Date(recentBug.created_at).getTime();
      if (elapsed < 5 * 60 * 1000) {
        bugReportState.delete(ctx.from.id);
        const mins = Math.ceil((5 * 60 * 1000 - elapsed) / 60000);
        ctx.reply(t(L, "bug.tooOften", { n: mins }));
        return;
      }
    }
    // rate limit: максимум 10 в день
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayCount = db.prepare("SELECT COUNT(*) as n FROM bug_reports WHERE tg_user_id = ? AND created_at >= ?").get(ctx.from.id, todayStart.toISOString()).n;
    if (todayCount >= 10) {
      bugReportState.delete(ctx.from.id);
      ctx.reply(t(L, "bug.limit"));
      return;
    }
    const bugId = db.prepare(`
      INSERT INTO bug_reports (tg_user_id, tg_username, duolingo_user_id, duolingo_username, message)
      VALUES (?, ?, ?, ?, ?)
    `).run(ctx.from.id, ctx.from.username || "", user ? user.duolingo_user_id || "" : "", user ? user.duolingo_username || "" : "", text).lastInsertRowid;

    // подтверждение пользователю
    ctx.reply(t(L, "bug.sent"), { parse_mode: "HTML" });

    // уведомление админу
    const duoName = (user && user.duolingo_username) || (user && user.duolingo_user_id) || "—";
    bot.api.sendMessage(config.adminTgId,
      `🐛 <b>Новый багрепорт</b>\n\n` +
      `От: @${ctx.from.username || ctx.from.id} (tg)\n` +
      `👤 ${duoName} (duo)\n` +
      `📝 "${text.substring(0, 200)}${text.length > 200 ? "…" : ""}"\n` +
      `📅 ${new Date().toLocaleString("ru")}`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "✅ Принять", callback_data: "bug_accept_" + bugId },
            { text: "❌ Отклонить", callback_data: "bug_reject_" + bugId },
          ]],
        },
      }
    ).catch(() => {});
    return;
  }
  // если ждём ответ на багрепорт
  if (bugReplyState.has(ctx.from.id)) {
    const bugId = bugReplyState.get(ctx.from.id);
    bugReplyState.delete(ctx.from.id);
    const replyText = ctx.message.text;
    const bug = db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId);
    if (bug) {
      db.prepare("UPDATE bug_reports SET admin_reply = ?, status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(replyText, bugId);
      // отправляем ответ пользователю
      bot.api.sendMessage(Number(bug.tg_user_id), t(langOf(Number(bug.tg_user_id)), "bug.reply", { text: replyText })).catch(() => {});
      ctx.reply("✅ Ответ отправлен пользователю.");
    }
    return;
  }
  // если не ждём баг — игнорируем (команды обрабатываются отдельно)
});

// /admin — только для ADMIN_TG_ID
bot.command("admin", (ctx) => {
  if (ctx.from.id !== config.adminTgId) {
    ctx.reply("⛔ Нет доступа.");
    return;
  }
  ctx.reply("🔧 Админ-панель\n\nВыберите раздел:", {
    reply_markup: adminMenuKeyboard(),
  });
});

// обработка кода линковки из deep link
function handleLinkCode(ctx, code) {
  const L = langOf(ctx.from.id);
  const row = db.prepare("SELECT * FROM link_codes WHERE code = ?").get(code);
  if (!row) {
    ctx.reply(t(L, "code.notFound"));
    return;
  }
  if (row.used) {
    ctx.reply(t(L, "code.used"));
    return;
  }
  if (Date.now() > row.expires_at) {
    ctx.reply(t(L, "code.expired"));
    return;
  }
  if (row.attempts >= 5) {
    ctx.reply(t(L, "code.tooMany"));
    return;
  }

  db.prepare("UPDATE link_codes SET used = 1 WHERE code = ?").run(code);

  const existing = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(ctx.from.id);
  if (existing && existing.duolingo_user_id !== row.duolingo_user_id) {
    ctx.reply(t(L, "code.otherAccount"));
    return;
  }

  db.prepare(`
    INSERT INTO users (duolingo_user_id, duolingo_username, tg_user_id, tg_username, jwt_encrypted)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tg_user_id) DO UPDATE SET
      duolingo_user_id = excluded.duolingo_user_id,
      duolingo_username = COALESCE(excluded.duolingo_username, users.duolingo_username),
      tg_username = excluded.tg_username,
      jwt_encrypted = COALESCE(excluded.jwt_encrypted, users.jwt_encrypted),
      linked_at = datetime('now')
  `).run(row.duolingo_user_id, row.duolingo_username || null, ctx.from.id, ctx.from.username || "", row.jwt_encrypted || null);

  ctx.reply(t(L, "code.success", { id: row.duolingo_user_id }));

  // уведомление админу о линковке
  try {
    const duoName = row.duolingo_username || row.duolingo_user_id;
    const tgName = ctx.from.username || ctx.from.id;
    bot.api.sendMessage(config.adminTgId,
      `🔗 <b>Линковка Telegram</b>\n\n` +
      `👤 <b>${duoName}</b> (duo)\n` +
      `🔗 <a href="https://www.duolingo.com/profile/${encodeURIComponent(duoName)}">Профиль</a>\n` +
      `🆔 <code>${row.duolingo_user_id}</code>\n` +
      `📱 @${tgName} (tg) · <code>${ctx.from.id}</code>\n` +
      `📅 ${new Date().toLocaleString("ru")}`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "🚫 Забанить", callback_data: "ban_user_" + ctx.from.id },
          ]],
        },
      }
    ).catch(() => {});
  } catch {}
}

// rate limiting
const rateLimitMap = new Map();

// HTTP API для скрипта (генерация кодов линковки)
const httpServer = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  // веб-админка: статика + API с серверной проверкой сессии
  if (req.url.startsWith("/admin")) {
    handleAdmin(req, res);
    return;
  }

  if (req.method === "POST" && req.url === "/api/link-code") {
    // rate limiting: 5 запросов в минуту с одного IP
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    if (!rateLimitMap.has(ip)) rateLimitMap.set(ip, []);
    const requests = rateLimitMap.get(ip).filter((t) => now - t < 60000);
    if (requests.length >= 5) {
      res.writeHead(429, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "rate limit" }));
      return;
    }
    requests.push(now);
    rateLimitMap.set(ip, requests);

    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { duolingoUserId, duolingoUsername, jwt } = JSON.parse(body || "{}");
        console.log("[link-code] duolingoUserId=" + duolingoUserId + " jwt=" + (jwt ? "YES len=" + jwt.length : "NULL/UNDEFINED"));
        if (!duolingoUserId) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId required" }));
          return;
        }
        if (isDuoBanned(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "banned" }));
          return;
        }

        // шифруем JWT
        const jwtEncrypted = jwt ? encryptJWT(jwt) : null;

        // генерируем код
        const code = randomBytes(8).toString("hex");
        const expiresAt = Date.now() + 10 * 60 * 1000; // 10 минут

        // сохраняем в БД
        db.prepare(`
          INSERT INTO link_codes (code, duolingo_user_id, duolingo_username, jwt_encrypted, expires_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(code, String(duolingoUserId), duolingoUsername || null, jwtEncrypted, expiresAt);

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          code,
          deepLink: `https://t.me/Duolingo_Helperbot?start=${code}`,
          expiresAt,
        }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (req.method === "GET" && req.url === "/api/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/api/link-status")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const duoId = url.searchParams.get("duolingoUserId");
    if (!duoId) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "duolingoUserId required" }));
      return;
    }
    if (isDuoBanned(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "banned" }));
      return;
    }
    const user = db.prepare("SELECT tg_username, tg_user_id, linked_at FROM users WHERE duolingo_user_id = ?").get(String(duoId));
    if (user) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ linked: true, tgUsername: user.tg_username, tgUserId: user.tg_user_id, hasJwt: !!user.jwt_encrypted, linkedAt: user.linked_at }));
    } else {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ linked: false }));
    }
    return;
  }

  // === ОБЛАЧНЫЙ БЭКАП (управление из скрипта, один бэкап на пользователя) ===
  if (req.method === "POST" && req.url === "/api/backup") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { duolingoUserId, jwt, data } = JSON.parse(body || "{}");
        if (!duolingoUserId || !jwt || !data) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId, jwt and data required" }));
          return;
        }
        if (jwtSub(jwt) !== String(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "jwt mismatch" }));
          return;
        }
        if (!isTgLinked(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "not linked" }));
          return;
        }
        if (isDuoBanned(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "banned" }));
          return;
        }
        // облачные сохранения — после поддержки проекта (тот же донат, что гасит рекламу)
        if (!isAdRemoved(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "need_support" }));
          return;
        }
        // один бэкап на пользователя: старый перезаписывается
        const enc = encryptJWT(JSON.stringify(data));
        db.prepare("DELETE FROM backups WHERE duolingo_user_id = ?").run(String(duolingoUserId));
        db.prepare("INSERT INTO backups (duolingo_user_id, data) VALUES (?, ?)").run(String(duolingoUserId), enc);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, savedAt: Date.now() }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (req.method === "DELETE" && req.url.startsWith("/api/backup")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const duoId = url.searchParams.get("duolingoUserId");
    const auth = String(req.headers.authorization || "");
    const jwt = auth.replace(/^Bearer\s+/i, "");
    if (!duoId || !jwt) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "duolingoUserId and jwt required" }));
      return;
    }
    if (jwtSub(jwt) !== String(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "jwt mismatch" }));
      return;
    }
    if (!isTgLinked(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not linked" }));
      return;
    }
    if (isDuoBanned(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "banned" }));
      return;
    }
    if (!isAdRemoved(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "need_support" }));
      return;
    }
    const info = db.prepare("DELETE FROM backups WHERE duolingo_user_id = ?").run(String(duoId));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, deleted: info.changes > 0 }));
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/api/backup")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const duoId = url.searchParams.get("duolingoUserId");
    const metaOnly = url.searchParams.get("meta") === "1";
    const auth = String(req.headers.authorization || "");
    const jwt = auth.replace(/^Bearer\s+/i, "");
    if (!duoId || !jwt) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "duolingoUserId and jwt required" }));
      return;
    }
    if (jwtSub(jwt) !== String(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "jwt mismatch" }));
      return;
    }
    if (!isTgLinked(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not linked" }));
      return;
    }
    if (isDuoBanned(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "banned" }));
      return;
    }
    if (!isAdRemoved(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "need_support" }));
      return;
    }
    const row = db.prepare("SELECT data, created_at FROM backups WHERE duolingo_user_id = ?").get(String(duoId));
    if (!row) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, hasBackup: false }));
      return;
    }
    if (metaOnly) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, hasBackup: true, savedAt: row.created_at }));
      return;
    }
    const json = decryptJWT(row.data);
    let data = null;
    try { data = json ? JSON.parse(json) : null; } catch {}
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, hasBackup: true, savedAt: row.created_at, data }));
    return;
  }

  if (req.method === "POST" && req.url === "/api/unlink") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { duolingoUserId } = JSON.parse(body || "{}");
        if (!duolingoUserId) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId required" }));
          return;
        }
        // полная очистка — как при отвязке в боте
        const linked = db.prepare("SELECT tg_user_id FROM users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
        wipeUserData(linked ? linked.tg_user_id : null, String(duolingoUserId));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // синхронизация статистики из скрипта
  if (req.method === "POST" && req.url === "/api/sync-stats") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", async () => {
      try {
        const { duolingoUserId, duolingoUsername, xpLog, totalXp, streak, excludeList, scriptVersion, lang, build, farmXp, farmDays, streakSaver, autoDailyQuest, settings } = JSON.parse(body || "{}");
        if (!duolingoUserId) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId required" }));
          return;
        }
        if (isDuoBanned(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "banned" }));
          return;
        }
        // сохраняем исключения 🛡 из скрипта (порог неактивности выбирается в боте)
        try {
          if (Array.isArray(excludeList)) {
            db.prepare("UPDATE users SET exclude_list = ? WHERE duolingo_user_id = ?")
              .run(JSON.stringify(excludeList.map((x) => String(x && x.userId != null ? x.userId : x))), String(duolingoUserId));
          }
        } catch {}
        // проверяем: новый ли это пользователь (установка скрипта)
        try {
          const existing = db.prepare("SELECT duolingo_user_id FROM script_installs WHERE duolingo_user_id = ?").get(String(duolingoUserId));
          if (!existing) {
            db.prepare("INSERT OR IGNORE INTO script_installs (duolingo_user_id, username, version, build) VALUES (?, ?, ?, ?)").run(String(duolingoUserId), duolingoUsername || null, scriptVersion || null, build || null);
            // уведомление админу
            const uname = duolingoUsername || duolingoUserId;
            // ссылка на профиль — только по настоящему нику (по числовому id профиль 404)
            const profLine = duolingoUsername
              ? `🔗 <a href="https://www.duolingo.com/profile/${encodeURIComponent(duolingoUsername)}">Профиль</a>\n`
              : "";
            bot.api.sendMessage(config.adminTgId,
              `🆕 <b>Новый пользователь скрипта</b>\n\n` +
              `👤 <b>${uname}</b>\n` +
              profLine +
              `🆔 <code>${duolingoUserId}</code>\n` +
              `📅 ${new Date().toLocaleString("ru")}`,
              {
                parse_mode: "HTML",
                reply_markup: {
                  inline_keyboard: [
                    [
                      { text: "⚠️ Сомнительные", callback_data: "admin_sus_" + String(duolingoUserId) },
                      { text: "🚫 Забанить", callback_data: "admin_duoban_" + String(duolingoUserId) },
                    ],
                    [{ text: "🌐 Веб-админка", url: config.adminWebUrl }],
                  ],
                },
              }
            ).catch(() => {});
          } else {
            if (duolingoUsername) {
              db.prepare("UPDATE script_installs SET username = ? WHERE duolingo_user_id = ?").run(duolingoUsername, String(duolingoUserId));
            }
            if (scriptVersion) {
              db.prepare("UPDATE script_installs SET version = ? WHERE duolingo_user_id = ?").run(String(scriptVersion), String(duolingoUserId));
            }
            if (build) {
              db.prepare("UPDATE script_installs SET build = ? WHERE duolingo_user_id = ?").run(String(build), String(duolingoUserId));
            }
          }
          // аналитика: снимок настроек + время последней активности
          db.prepare("UPDATE script_installs SET last_seen = datetime('now') WHERE duolingo_user_id = ?").run(String(duolingoUserId));
          if (settings && typeof settings === "object") {
            try {
              db.prepare("UPDATE script_installs SET settings_json = ? WHERE duolingo_user_id = ?")
                .run(JSON.stringify(settings), String(duolingoUserId));
            } catch {}
          }
        } catch {}
        // журнал накруток из скрипта (XP и дни серии) — для дайджеста
        try {
          if (Array.isArray(farmXp) && farmXp.length) {
            const ins = db.prepare("INSERT INTO xp_farm_log (duolingo_user_id, amount, ts) VALUES (?, ?, ?)");
            for (const e of farmXp) {
              const amt = Number(e && e.amount);
              if (amt > 0) ins.run(String(duolingoUserId), amt, Number(e && e.ts) || Date.now());
            }
          }
          if (Array.isArray(farmDays) && farmDays.length) {
            const ins2 = db.prepare("INSERT INTO streak_farm_log (duolingo_user_id, days, ts) VALUES (?, ?, ?)");
            for (const e of farmDays) {
              const d = Number(e && e.days);
              if (d > 0) ins2.run(String(duolingoUserId), d, Number(e && e.ts) || Date.now());
            }
          }
        } catch {}
        // обновляем имя в users + уведомление при смене
        try {
          if (duolingoUsername) {
            const prevUser = db.prepare("SELECT duolingo_username FROM users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
            const oldName = prevUser ? prevUser.duolingo_username : null;
            let newName = duolingoUsername;
            if (oldName && oldName !== duolingoUsername) {
              // подозрение на смену имени — сверяем ник с API (защита от мусорных пар id+имя)
              let checked = false;
              try {
                const urow = db.prepare("SELECT jwt_encrypted FROM users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
                const jwt = urow ? decryptJWT(urow.jwt_encrypted) : null;
                if (jwt) {
                  const rr = await fetch(`https://www.duolingo.com/2017-06-30/users/${duolingoUserId}?fields=username`, { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } });
                  const dd = await rr.json();
                  if (dd && dd.username) { newName = String(dd.username); checked = true; }
                }
              } catch {}
              if (!checked || newName !== oldName) {
                // имя сменилось — уведомление админу
                bot.api.sendMessage(config.adminTgId,
                  `✏️ <b>Смена имени Duolingo</b>\n\n` +
                  `Было: <b>${oldName}</b>\n` +
                  `Стало: <b>${newName}</b>\n` +
                  `🆔 <code>${duolingoUserId}</code>\n` +
                  `📅 ${new Date().toLocaleString("ru")}`,
                  {
                    parse_mode: "HTML",
                    reply_markup: {
                      inline_keyboard: (prevUser && prevUser.tg_user_id) ? [[
                        { text: "🚫 Забанить", callback_data: "ban_user_" + prevUser.tg_user_id },
                      ]] : [],
                    },
                  }
                ).catch(() => {});
              }
            }
            db.prepare("UPDATE users SET duolingo_username = ? WHERE duolingo_user_id = ?").run(newName, String(duolingoUserId));
          }
        } catch {}
        // язык интерфейса из скрипта — для рендера сообщений бота
        try {
          if (lang) db.prepare("UPDATE users SET lang = ? WHERE duolingo_user_id = ?").run(String(lang), String(duolingoUserId));
        } catch {}
        // тумблер «Не терять стрик» из скрипта (приходит только при смене)
        try {
          if (typeof streakSaver === "boolean") {
            db.prepare("UPDATE users SET streak_saver = ? WHERE duolingo_user_id = ?").run(streakSaver ? 1 : 0, String(duolingoUserId));
          }
        } catch {}
        // тумблер «Авто Daily квест» из скрипта
        try {
          if (typeof autoDailyQuest === "boolean") {
            db.prepare("UPDATE users SET auto_daily_quest = ? WHERE duolingo_user_id = ?").run(autoDailyQuest ? 1 : 0, String(duolingoUserId));
          }
        } catch {}

        // сохраняем записи xpLog в user_stats.
        // total_xp пишем только для последней даты (реальный итог Duolingo);
        // исторические строки не пересчитываем — старый расчёт «итог минус поздние xp»
        // сдвигал базу дня и раздувал дневной XP. Неделя/день считаются из разниц total_xp.
        if (Array.isArray(xpLog)) {
          const entries = xpLog.filter((e) => e && e.date).sort((a, b) => (a.date < b.date ? -1 : 1));
          const total = totalXp != null ? Number(totalXp) : null;
          for (let i = entries.length - 1; i >= 0; i--) {
            const entry = entries[i];
            const entryXp = Number(entry.xp) || 0;
            const isLatest = i === entries.length - 1;
            db.prepare(`
              INSERT INTO user_stats (duolingo_user_id, date, xp, streak, total_xp)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(duolingo_user_id, date) DO UPDATE SET
                xp = excluded.xp,
                streak = COALESCE(excluded.streak, user_stats.streak),
                total_xp = COALESCE(excluded.total_xp, user_stats.total_xp)
            `).run(String(duolingoUserId), entry.date, entryXp, isLatest ? (streak ?? null) : null, isLatest ? total : null);
          }
        }
        // незакрытые действия бота → в историю скрипта (undo там)
        let pendingActions = [];
        try {
          pendingActions = db.prepare(
            "SELECT type, ids, name, ts FROM action_log WHERE duolingo_user_id = ? AND delivered = 0 ORDER BY id ASC LIMIT 50"
          ).all(String(duolingoUserId)).map((r) => ({
            type: r.type,
            ids: JSON.parse(r.ids || "[]"),
            name: r.name || "",
            ts: r.ts,
          }));
          if (pendingActions.length) {
            db.prepare("UPDATE action_log SET delivered = 1 WHERE duolingo_user_id = ? AND delivered = 0").run(String(duolingoUserId));
          }
        } catch {}
        // события подписок → в «Изменения» скрипта
        let pendingChanges = [];
        try {
          pendingChanges = db.prepare(
            "SELECT kind, user_id AS userId, username, name, ts FROM pending_changes WHERE duolingo_user_id = ? AND delivered = 0 ORDER BY id ASC LIMIT 50"
          ).all(String(duolingoUserId));
          if (pendingChanges.length) {
            db.prepare("UPDATE pending_changes SET delivered = 1 WHERE duolingo_user_id = ? AND delivered = 0").run(String(duolingoUserId));
          }
        } catch {}
        let streakSaverVal = 0;
        try {
          const ssRow = db.prepare("SELECT streak_saver FROM users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
          streakSaverVal = ssRow ? Number(ssRow.streak_saver) || 0 : 0;
        } catch {}
        let autoDailyVal = 0;
        try {
          const adRow = db.prepare("SELECT auto_daily_quest FROM users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
          autoDailyVal = adRow ? Number(adRow.auto_daily_quest) || 0 : 0;
        } catch {}
        // точные дни (разницы итогов конца дня) — скрипт показывает те же цифры
        let daysOut = [];
        try {
          const dRows = db.prepare("SELECT date, total_xp FROM user_stats WHERE duolingo_user_id = ? AND total_xp IS NOT NULL ORDER BY date DESC LIMIT 9").all(String(duolingoUserId));
          for (let i = 0; i < dRows.length - 1; i++) {
            daysOut.push({ date: dRows[i].date, xp: Number(dRows[i].total_xp) - Number(dRows[i + 1].total_xp) });
          }
        } catch {}
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, synced: Array.isArray(xpLog) ? xpLog.length : 0, pendingActions, pendingChanges, streakSaver: !!streakSaverVal, autoDailyQuest: !!autoDailyVal, days: daysOut }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  // === КОШЕЛЬКИ (список для скрипта: «Поддержать проект») ===
  if (req.method === "GET" && req.url.startsWith("/api/wallets")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const where = url.searchParams.get("where") || "script";
    const list = listWallets(where === "tg" || where === "ad_removal" ? where : "script");
    // note — только для админа, наружу не отдаём
    Promise.all(list.map(async ({ note, ...w }) => ({ ...w, qr: await walletQr(w.address) })))
      .then((withQr) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, wallets: withQr }));
      })
      .catch(() => {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "wallets_failed" }));
      });
    return;
  }

  // === РЕКЛАМА ===
  // клик по рекламе: +1 счётчик и редирект на ссылку креатива
  // (ДО общего /api/ads — иначе тот перехватит /api/ads/go)
  if (req.method === "GET" && req.url.startsWith("/api/ads/go")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const id = Number(url.searchParams.get("id"));
    const c = id ? getCreative(id) : null;
    if (!c || !c.link) {
      res.writeHead(302, { Location: "https://www.duolingo.com/" });
      res.end();
      return;
    }
    countClick(id);
    res.writeHead(302, { Location: c.link });
    res.end();
    return;
  }

  // выдача креатива скрипту, цены
  if (req.method === "GET" && req.url.startsWith("/api/ads")) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    // цены на отключение — без пользователя
    if (url.pathname === "/api/ads/prices") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, prices: listPrices() }));
      return;
    }
    const duoId = url.searchParams.get("duolingoUserId");
    if (!duoId) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "duolingoUserId required" }));
      return;
    }
    if (isDuoBanned(duoId)) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "banned" }));
      return;
    }
    const lang = url.searchParams.get("lang") === "en" ? "en" : "ru";
    const ads = getAdsForUser(duoId, lang);
    const rot = getAdRotateSettings();
    if (ads.length && rot.rotate) {
      // ротация: показ каждого креатива скрипт отметит через /api/ads/impression
    } else if (ads.length) {
      countImpression(ads[0].id);
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, ads, rotate: rot.rotate, rotateSec: rot.rotateSec }));
    return;
  }

  // +1 показ при ротации (вызов скрипта при смене креатива)
  if (req.method === "POST" && req.url === "/api/ads/impression") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { id } = JSON.parse(body || "{}");
        if (id) countImpression(id);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      }
    });
    return;
  }

  if (req.method === "POST" && req.url === "/api/ads/snooze") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { duolingoUserId } = JSON.parse(body || "{}");
        if (!duolingoUserId) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId required" }));
          return;
        }
        if (isDuoBanned(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "banned" }));
          return;
        }
        const ok = snoozeAds(duolingoUserId, getSnoozeHours());
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  if (req.method === "POST" && req.url === "/api/ads/removal-request") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      try {
        const { duolingoUserId, currency, amount, note } = JSON.parse(body || "{}");
        if (!duolingoUserId || !currency) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "duolingoUserId and currency required" }));
          return;
        }
        if (isDuoBanned(duolingoUserId)) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "banned" }));
          return;
        }
        const id = requestAdRemoval({ duolingoUserId, currency, amount, note: note || "" });
        if (!id) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "failed" }));
          return;
        }
        try {
          notifyAdRemovalRequest({ duolingoUserId, currency, amount, note: note || "" });
        } catch {}
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, id }));
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "not found" }));
});

const HTTP_PORT = config.httpPort;

// автоочистка старых кодов линковки (раз в 30 дней)
function cleanupOldLinkCodes() {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const result = db.prepare("DELETE FROM link_codes WHERE expires_at < ?").run(cutoff);
  if (result.changes > 0) {
    console.log(`[bot] Cleaned ${result.changes} old link codes`);
  }
}
cleanupOldLinkCodes();
// проверяем раз в день (30 дней не влезает в 32-битный setInterval)
setInterval(cleanupOldLinkCodes, 24 * 60 * 60 * 1000);

// === Фоновые уведомления ===
// 1) «Пора позаниматься» — в 23:00 по таймзоне аккаунта, если серия сегодня не продлена
async function checkPracticeReminders() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.timezone, u.lang
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  const now = new Date();
  for (const u of rows) {
    try {
      const prefs = getNotifyPrefs(u.tg_user_id);
      if (!prefs.remind_practice) continue;
      let tz = u.timezone;
      // ранняя отсечка по кешированной таймзоне
      if (tz && Number(tzParts(tz, now).hour) < 21) continue;
      if (tz && prefs.last_reminder_date === dateStrInTz(tz, now)) continue;
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      const res = await fetch(
        `https://www.duolingo.com/2017-06-30/users/${u.duolingo_user_id}?fields=timezone,streakData`,
        { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
      );
      const d = await res.json();
      if (!tz) {
        tz = d.timezone || "Europe/Moscow";
        db.prepare("UPDATE users SET timezone = ? WHERE tg_user_id = ?").run(tz, u.tg_user_id);
      }
      const todayUser = dateStrInTz(tz, now);
      if (Number(tzParts(tz, now).hour) < 21) continue;
      if (prefs.last_reminder_date === todayUser) continue;
      const lastExt = d.streakData && d.streakData.currentStreak && d.streakData.currentStreak.lastExtendedDate;
      if (lastExt && lastExt >= todayUser) {
        // уже занимался — больше не проверяем сегодня
        markReminder(u.tg_user_id, todayUser);
        continue;
      }
      await bot.api.sendMessage(u.tg_user_id,
        t(userLang(u), "n.practice"),
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[
              { text: t(userLang(u), "stats.getXp"), callback_data: "xp_get" },
              { text: t(userLang(u), "menu.openSite"), url: "https://www.duolingo.com" },
            ]],
          },
        }
      ).catch(() => {});
      markReminder(u.tg_user_id, todayUser);
    } catch {}
  }
}

// 1.5) «Не терять стрик» — в 19:00 по таймзоне аккаунта, если серия сегодня
// не продлена, накручиваем минимум XP, чтобы её сохранить.
async function checkStreakSaver() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.timezone, u.lang
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.streak_saver = 1
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  const now = new Date();
  for (const u of rows) {
    try {
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      let tz = u.timezone;
      // ранняя отсечка по кешированной таймзоне
      if (tz && Number(tzParts(tz, now).hour) < 19) continue;
      const res = await fetch(
        `https://www.duolingo.com/2017-06-30/users/${u.duolingo_user_id}?fields=timezone,streakData`,
        { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
      );
      const d = await res.json();
      if (!tz) {
        tz = d.timezone || "Europe/Moscow";
        db.prepare("UPDATE users SET timezone = ? WHERE tg_user_id = ?").run(tz, u.tg_user_id);
      }
      const todayUser = dateStrInTz(tz, now);
      if (Number(tzParts(tz, now).hour) < 19) continue;
      const lastExt = d.streakData && d.streakData.currentStreak && d.streakData.currentStreak.lastExtendedDate;
      if (lastExt && lastExt >= todayUser) continue;
      if (streakSaverLastDate(u.tg_user_id) === todayUser) continue;
      if (xpRunning.has(u.tg_user_id)) continue;
      markStreakSaver(u.tg_user_id, todayUser);
      let earned = 0;
      xpRunning.add(u.tg_user_id);
      try {
        earned = await runXpFarm(u, 50);
      } finally {
        xpRunning.delete(u.tg_user_id);
      }
      if (earned > 0) {
        try {
          db.prepare("INSERT INTO xp_farm_log (duolingo_user_id, amount, ts) VALUES (?, ?, ?)")
            .run(String(u.duolingo_user_id), earned, Date.now());
        } catch {}
        await bot.api.sendMessage(u.tg_user_id, t(userLang(u), "n.streakSaved"), { parse_mode: "HTML" }).catch(() => {});
      } else {
        await bot.api.sendMessage(u.tg_user_id, t(userLang(u), "n.streakSaveFail"), { parse_mode: "HTML" }).catch(() => {});
      }
    } catch {}
  }
}

function streakSaverLastDate(tgId) {
  try {
    const r = db.prepare("SELECT value FROM bot_kv WHERE key = ?").get("streak_saver_last:" + tgId);
    return r ? r.value : null;
  } catch { return null; }
}

function markStreakSaver(tgId, date) {
  try {
    db.prepare("INSERT OR REPLACE INTO bot_kv (key, value) VALUES (?, ?)").run("streak_saver_last:" + tgId, date);
  } catch {}
}

// 1.5b) «Авто Daily квест» — в 19:00 вместе с «Не терять стрик»: инъекция
// метрик незакрытых daily-целей через goals-api (тот же механизм, что кнопка
// Daily в скрипте). Уведомление — только если квест реально закрыли.
const GOALS_API = "https://goals-api.duolingo.com";

function goalHeaders(jwt, myId) {
  return {
    "Content-Type": "application/json",
    accept: "application/json; charset=UTF-8",
    "x-requested-with": "XMLHttpRequest",
    Authorization: "Bearer " + (jwt || ""),
    cookie: "jwt_token=" + (jwt || ""),
    origin: "https://www.duolingo.com",
    "x-amzn-trace-id": "User=" + myId,
  };
}

async function autoDailyQuestLastDate(tgId) {
  try {
    const r = db.prepare("SELECT value FROM bot_kv WHERE key = ?").get("auto_daily_quest_last:" + tgId);
    return r ? r.value : null;
  } catch {
    return null;
  }
}

function markAutoDailyQuest(tgId, date) {
  try {
    db.prepare("INSERT OR REPLACE INTO bot_kv (key, value) VALUES (?, ?)").run("auto_daily_quest_last:" + tgId, date);
  } catch {}
}

/** Инъекция незакрытых daily-квестов; возвращает число закрытых целей. */
async function injectDailyQuest(jwt, myId, tz) {
  const h = goalHeaders(jwt, myId);
  const [schemaR, progR] = await Promise.all([
    fetch(`${GOALS_API}/schema?ui_language=en&_=${Date.now()}`, { headers: h }),
    fetch(`${GOALS_API}/users/${myId}/progress?timezone=${encodeURIComponent(tz)}&ui_language=en`, { headers: h }),
  ]);
  if (schemaR.status !== 200 || progR.status !== 200) return -1;
  const schema = await schemaR.json();
  const progressRes = await progR.json();
  const earned = new Set((progressRes.badges && progressRes.badges.earned) || []);
  const progressMap = (progressRes.goals && progressRes.goals.progress) || progressRes.progress || {};
  const goals = (Array.isArray(schema.goals) ? schema.goals : []).filter((g) => {
    const id = String(g.goalId || "").toLowerCase();
    if (/^\d{4}_\d{2}_/.test(id) || id.includes("monthly")) return false;
    if (id.includes("challenge") && !id.includes("weekly_challenge")) return false;
    return (
      id.includes("daily_quest") &&
      !id.includes("weekly") &&
      !id.includes("friends_quest") &&
      !id.includes("family_quest")
    );
  });
  const updates = [];
  const seenMetric = new Set();
  const seenGoal = new Set();
  for (const g of goals) {
    const gid = String(g.goalId || "");
    if (!gid || seenGoal.has(gid)) continue;
    seenGoal.add(gid);
    const metric = g.metric || "QUESTS";
    let cur = 0;
    const p = progressMap[gid];
    if (typeof p === "number") cur = p;
    else if (p && typeof p === "object") cur = Number(p.progress || 0);
    const tgt = Math.max(1, Number(g.threshold || 1));
    const done = earned.has(g.badgeId) || earned.has(g.goalId) || cur >= tgt;
    if (done) continue;
    if (seenMetric.has(metric)) continue;
    seenMetric.add(metric);
    updates.push({ metric, quantity: 2000 });
  }
  if (!updates.length) return 0;
  updates.push({ metric: "QUESTS", quantity: 1 });
  const ts = new Date().toISOString();
  const body = { metric_updates: updates, timezone: tz, timestamp: ts };
  for (let i = 0; i < 2; i++) {
    await fetch(`${GOALS_API}/users/${myId}/progress/batch`, {
      method: "POST",
      headers: h,
      body: JSON.stringify(body),
    }).catch(() => {});
    await new Promise((r) => setTimeout(r, 800));
  }
  return updates.length - 1;
}

async function checkAutoDailyQuest() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.timezone, u.lang
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.auto_daily_quest = 1
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  const now = new Date();
  for (const u of rows) {
    try {
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      let tz = u.timezone;
      if (tz && Number(tzParts(tz, now).hour) < 19) continue;
      if (!tz) {
        const res = await fetch(
          `https://www.duolingo.com/2017-06-30/users/${u.duolingo_user_id}?fields=timezone`,
          { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } },
        );
        const d = await res.json();
        tz = d.timezone || "Europe/Moscow";
        db.prepare("UPDATE users SET timezone = ? WHERE tg_user_id = ?").run(tz, u.tg_user_id);
      }
      if (Number(tzParts(tz, now).hour) < 19) continue;
      const todayUser = dateStrInTz(tz, now);
      if ((await autoDailyQuestLastDate(u.tg_user_id)) === todayUser) continue;
      markAutoDailyQuest(u.tg_user_id, todayUser);
      const closed = await injectDailyQuest(jwt, u.duolingo_user_id, tz);
      // уведомляем только если реально закрыли (а не «и так готово»)
      if (closed > 0) {
        await bot.api
          .sendMessage(u.tg_user_id, t(userLang(u), "n.dailyQuestAuto", { n: closed }), { parse_mode: "HTML" })
          .catch(() => {});
      }
    } catch {}
  }
}

// 1.6) «Итог дня» — снимок totalXp в конце дня по таймзоне аккаунта:
// разница итогов соседних дней = точный XP за день (телефон, скрипт, накрутки)
async function snapshotEndOfDay() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.timezone
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  const now = new Date();
  for (const u of rows) {
    try {
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      let tz = u.timezone;
      if (tz && Number(tzParts(tz, now).hour) < 23) continue;
      const res = await fetch(
        `https://www.duolingo.com/2017-06-30/users/${u.duolingo_user_id}?fields=timezone,totalXp,streak`,
        { headers: { accept: "application/json", cookie: `jwt_token=${jwt}` } }
      );
      const d = await res.json();
      if (!tz) {
        tz = d.timezone || "Europe/Moscow";
        db.prepare("UPDATE users SET timezone = ? WHERE tg_user_id = ?").run(tz, u.tg_user_id);
      }
      const todayUser = dateStrInTz(tz, now);
      if (Number(tzParts(tz, now).hour) < 23) continue;
      db.prepare(`
        INSERT INTO user_stats (duolingo_user_id, date, xp, streak, total_xp)
        VALUES (?, ?, NULL, ?, ?)
        ON CONFLICT(duolingo_user_id, date) DO UPDATE SET
          streak = COALESCE(excluded.streak, user_stats.streak),
          total_xp = COALESCE(excluded.total_xp, user_stats.total_xp)
      `).run(String(u.duolingo_user_id), todayUser, Number(d.streak) || 0, Number(d.totalXp) || 0);
    } catch {}
  }
}

// 2) «Обход в лиге» — по снапшоту таблицы, уведомляем только на пересечении
async function checkLeagueOvertakes() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.lang
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  for (const u of rows) {
    try {
      const prefs = getNotifyPrefs(u.tg_user_id);
      if (!prefs.league_overtake) continue;
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      const { data: d } = await fetchLeagueData(jwt, u.duolingo_user_id);
      const rankings = (d && d.active && d.active.cohort && d.active.cohort.rankings) || [];
      const myId = String(u.duolingo_user_id);
      const myIdx = rankings.findIndex((r) => String(r.user_id) === myId);
      if (myIdx < 0) continue;
      const myScore = Number(rankings[myIdx].score);
      let prev = null;
      try {
        const snap = db.prepare("SELECT data FROM league_snapshot WHERE duolingo_user_id = ?").get(myId);
        prev = snap ? JSON.parse(snap.data || "null") : null;
      } catch {}
      if (prev && typeof prev === "object") {
        const prevMy = Number(prev.__my != null ? prev.__my : myScore);
        const overtakers = [];
        for (let i = 0; i < myIdx; i++) {
          const r = rankings[i];
          const prevScore = prev[String(r.user_id)] != null ? Number(prev[String(r.user_id)]) : null;
          // был наравне или ниже меня, теперь выше
          if (prevScore != null && prevScore <= prevMy && Number(r.score) > myScore) {
            const gap = Number(r.score) - myScore;
            overtakers.push({ name: r.display_name || String(r.user_id), gap });
          }
        }
        if (overtakers.length) {
          const place = myIdx + 1;
          const NL = userLang(u);
          const text = (overtakers.length === 1
            ? t(NL, "n.overtakeOne", { name: escapeHtml(overtakers[0].name), n: fmtNum(overtakers[0].gap, NL) })
            : t(NL, "n.overtakeMany") + overtakers.map((ot) => t(NL, "n.overtakeRow", { name: escapeHtml(ot.name), n: fmtNum(ot.gap, NL) })).join("\n")) +
            t(NL, "n.overtakePlace", { p: place });
          await bot.api.sendMessage(u.tg_user_id, text, {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: t(NL, "league.farmTo"), callback_data: "farm_menu" }]] },
          }).catch(() => {});
        }
      }
      // сохраняем снапшот (первый прогон — просто базовая линия)
      const snapObj = { __my: myScore };
      for (const r of rankings) snapObj[String(r.user_id)] = Number(r.score);
      db.prepare(`
        INSERT INTO league_snapshot (duolingo_user_id, data, scanned_at)
        VALUES (?, ?, ?)
        ON CONFLICT(duolingo_user_id) DO UPDATE SET data = excluded.data, scanned_at = excluded.scanned_at
      `).run(myId, JSON.stringify(snapObj), Date.now());
    } catch {}
  }
}

// 3) «Кто подписался / отписался» — дифф подписчиков со снапшотом
function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function profileLink(f) {
  const label = escapeHtml(f.name || f.username || f.id);
  return f.username
    ? `<a href="https://www.duolingo.com/profile/${encodeURIComponent(f.username)}">${label}</a>`
    : label;
}

function insertPendingChange(duoId, kind, f, ts) {
  try {
    db.prepare("INSERT INTO pending_changes (duolingo_user_id, kind, user_id, username, name, ts) VALUES (?, ?, ?, ?, ?, ?)")
      .run(String(duoId), kind, String(f.id), f.username || "", f.name || "", ts);
  } catch {}
}

async function checkFollowChanges() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.lang
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  for (const u of rows) {
    try {
      const prefs = getNotifyPrefs(u.tg_user_id);
      if (!prefs.follow_changes) continue;
      const jwt = decryptJWT(u.jwt_encrypted);
      if (!jwt) continue;
      const followers = await fetchUserList(jwt, u.duolingo_user_id, "followers");
      const cur = new Map(followers.map((f) => [String(f.userId), f]));
      const myId = String(u.duolingo_user_id);
      let prev = null;
      try {
        const snap = db.prepare("SELECT data FROM friends_snapshot WHERE duolingo_user_id = ?").get(myId);
        prev = snap ? JSON.parse(snap.data || "null") : null;
      } catch {}
      const snapObj = {};
      for (const [id, f] of cur) snapObj[id] = { username: f.username || "", name: f.name || "" };
      db.prepare(`
        INSERT INTO friends_snapshot (duolingo_user_id, data, scanned_at)
        VALUES (?, ?, ?)
        ON CONFLICT(duolingo_user_id) DO UPDATE SET data = excluded.data, scanned_at = excluded.scanned_at
      `).run(myId, JSON.stringify(snapObj), Date.now());
      if (!prev || typeof prev !== "object") continue; // первый прогон — базовая линия
      const prevIds = new Set(Object.keys(prev));
      const followed = [];
      const unfollowed = [];
      for (const [id, f] of cur) {
        if (!prevIds.has(id)) followed.push({ id, username: f.username || "", name: f.name || f.username || id });
      }
      for (const id of prevIds) {
        if (!cur.has(id)) {
          const p = prev[id] || {};
          unfollowed.push({ id, username: p.username || "", name: p.name || p.username || id });
        }
      }
      if (!followed.length && !unfollowed.length) continue;
      // одним сообщением, со ссылками на профили
      const CL = userLang(u);
      const all = [
        ...followed.map((f) => ({ f, line: t(CL, "n.followed", { link: profileLink(f) }) })),
        ...unfollowed.map((f) => ({ f, line: t(CL, "n.unfollowed", { link: profileLink(f) }) })),
      ];
      const shown = all.slice(0, 20);
      const hidden = all.length - shown.length;
      const text = t(CL, "n.changesTitle") + shown.map((s) => s.line).join("\n") + (hidden > 0 ? t(CL, "n.changesMore", { n: hidden }) : "");
      await bot.api.sendMessage(u.tg_user_id, text, { parse_mode: "HTML" }).catch(() => {});
      // события → в «Изменения» скрипта (с дедупом на его стороне)
      const now = Date.now();
      for (const f of followed) insertPendingChange(myId, "followed_me", f, now);
      for (const f of unfollowed) insertPendingChange(myId, "unfollowed_me", f, now);
    } catch {}
  }
}

// 4) «Дайджест» — воскресенье 20:00 по таймзоне аккаунта
async function checkWeeklyDigest() {
  const rows = db.prepare(`
    SELECT u.tg_user_id, u.duolingo_user_id, u.jwt_encrypted, u.timezone, u.lang, u.linked_at
    FROM users u
    WHERE u.tg_user_id IS NOT NULL
      AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
  `).all();
  const now = new Date();
  for (const u of rows) {
    try {
      const prefs = getNotifyPrefs(u.tg_user_id);
      if (!prefs.digest) continue;
      let tz = u.timezone;
      if (!tz) {
        const jwt0 = decryptJWT(u.jwt_encrypted);
        if (!jwt0) continue;
        const r0 = await fetch(
          `https://www.duolingo.com/2017-06-30/users/${u.duolingo_user_id}?fields=timezone`,
          { headers: { accept: "application/json", cookie: `jwt_token=${jwt0}` } }
        );
        const d0 = await r0.json();
        tz = d0.timezone || "Europe/Moscow";
        db.prepare("UPDATE users SET timezone = ? WHERE tg_user_id = ?").run(tz, u.tg_user_id);
      }
      const todayUser = dateStrInTz(tz, now);
      if (weekdayOfDateStr(todayUser) !== 0) continue; // только воскресенье
      if (Number(tzParts(tz, now).hour) < 20) continue;
      if (prefs.last_digest_date === todayUser) continue;

      // период: с max(понедельник недели, дата привязки)
      const monday = mondayStrOf(todayUser);
      const linked = String(u.linked_at || "").slice(0, 10);
      const start = linked && linked > monday ? linked : monday;
      const startMs = new Date(start + "T00:00:00").getTime();

      // подписчики — из снапшота проверки подписок
      let followers = null;
      try {
        const snap = db.prepare("SELECT data FROM friends_snapshot WHERE duolingo_user_id = ?").get(String(u.duolingo_user_id));
        const obj = snap ? JSON.parse(snap.data || "null") : null;
        if (obj && typeof obj === "object") followers = Object.keys(obj).length;
      } catch {}

      // подписки/отписки за период
      let followed = 0;
      let unfollowed = 0;
      try {
        const rc = db.prepare(
          "SELECT kind, COUNT(*) AS n FROM pending_changes WHERE duolingo_user_id = ? AND ts >= ? GROUP BY kind"
        ).all(String(u.duolingo_user_id), startMs);
        for (const r of rc) {
          if (r.kind === "followed_me") followed = Number(r.n) || 0;
          if (r.kind === "unfollowed_me") unfollowed = Number(r.n) || 0;
        }
      } catch {}

      // XP за неделю — из разниц итогов total_xp (fallback — SUM(xp)), и накручено
      let weekXp = 0;
      try {
        const inWin = db.prepare("SELECT total_xp FROM user_stats WHERE duolingo_user_id = ? AND date >= ? AND total_xp IS NOT NULL ORDER BY date DESC LIMIT 1")
          .get(String(u.duolingo_user_id), start);
        const base = db.prepare("SELECT total_xp FROM user_stats WHERE duolingo_user_id = ? AND date < ? AND total_xp IS NOT NULL ORDER BY date DESC LIMIT 1")
          .get(String(u.duolingo_user_id), start);
        if (inWin && base) {
          weekXp = Number(inWin.total_xp) - Number(base.total_xp);
        } else {
          const r = db.prepare("SELECT SUM(xp) AS s FROM user_stats WHERE duolingo_user_id = ? AND date >= ?")
            .get(String(u.duolingo_user_id), start);
          weekXp = Number(r && r.s) || 0;
        }
      } catch {}

      // активность по последнему скану
      const DL = userLang(u);
      let actBlock = t(DL, "n.digestActEmpty");
      try {
        const scan = loadFriendScan(u.duolingo_user_id);
        const items = scan ? (scan.items || []) : [];
        if (items.length) {
          const scanRow = db.prepare("SELECT scanned_at FROM friend_scan WHERE duolingo_user_id = ?").get(String(u.duolingo_user_id));
          const scanned = scanRow ? new Date(scanRow.scanned_at) : null;
          const active = items.filter((i) => Number(i.inactiveDays) < 7).length;
          const inactive = items.length - active;
          const scanDate = scanned
            ? `${scanned.getDate()}.${String(scanned.getMonth() + 1).padStart(2, "0")}`
            : "?";
          actBlock = t(DL, "n.digestAct", { d: scanDate, a: active, b: inactive });
        }
      } catch {}

      const net = followed - unfollowed;
      const netStr = net > 0 ? ` (+${net})` : net < 0 ? ` (−${Math.abs(net)})` : "";
      const text =
        t(DL, "n.digestTitle", { range: fmtRange(start, todayUser, DL) }) +
        t(DL, "n.digestFollowers", { n: followers == null ? "—" : followers, net: netStr }) +
        t(DL, "n.digestFollow", { a: followed, b: unfollowed }) +
        t(DL, "n.digestXp", { n: fmtSigned(weekXp, DL) }) +
        actBlock;

      await bot.api.sendMessage(u.tg_user_id, text, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: t(DL, "menu.donate"), callback_data: "donate_menu" }]] },
      }).catch(() => {});
      prefs.last_digest_date = todayUser;
      upsertNotifyPrefs(u.tg_user_id, prefs);
    } catch {}
  }
}

// 5) «Обновления скрипта» — версия с GitHub
async function checkScriptUpdates() {
  try {
    const res = await fetch("https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/master/duo-helper.user.js");
    const text = await res.text();
    const m = text.match(/\/\/\s*@version\s+([0-9]+\.[0-9]+\.[0-9]+)/);
    if (!m) return;
    const version = m[1];
    const row = db.prepare("SELECT value FROM bot_kv WHERE key = ?").get("notified_version");
    const last = row ? row.value : null;
    if (last === version) return;
    if (last && cmpVersion(version, last) <= 0) {
      db.prepare("INSERT OR REPLACE INTO bot_kv (key, value) VALUES (?, ?)").run("notified_version", version);
      return;
    }
    if (last) {
      const users = db.prepare(`
        SELECT u.tg_user_id FROM users u
        WHERE u.tg_user_id IS NOT NULL
          AND u.tg_user_id NOT IN (SELECT tg_user_id FROM banned_users)
      `).all();
      for (const u of users) {
        const prefs = getNotifyPrefs(u.tg_user_id);
        if (!prefs.script_updates) continue;
        const UL = langOf(u.tg_user_id);
        await bot.api.sendMessage(u.tg_user_id,
          t(UL, "n.update", { v: version }),
          {
            parse_mode: "HTML",
            reply_markup: { inline_keyboard: [[{ text: t(UL, "n.updateBtn"), url: "https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/master/duo-helper.user.js" }]] },
          }
        ).catch(() => {});
      }
    }
    // первый прогон — фиксируем текущую версию без оповещений
    db.prepare("INSERT OR REPLACE INTO bot_kv (key, value) VALUES (?, ?)").run("notified_version", version);
  } catch {}
}

checkPracticeReminders();
setInterval(checkPracticeReminders, 15 * 60 * 1000);
checkStreakSaver();
setInterval(checkStreakSaver, 15 * 60 * 1000);
checkAutoDailyQuest();
setInterval(checkAutoDailyQuest, 15 * 60 * 1000);
snapshotEndOfDay();
setInterval(snapshotEndOfDay, 15 * 60 * 1000);
checkLeagueOvertakes();
setInterval(checkLeagueOvertakes, 30 * 60 * 1000);
checkFollowChanges();
setInterval(checkFollowChanges, 30 * 60 * 1000);
checkWeeklyDigest();
setInterval(checkWeeklyDigest, 30 * 60 * 1000);
checkScriptUpdates();
setInterval(checkScriptUpdates, 6 * 60 * 60 * 1000);

// детект входящих платежей по кошелькам (донат / отключение рекламы)
async function runPaymentDetect() {
  try {
    await detectIncoming();
  } catch {}
}
runPaymentDetect();
setInterval(runPaymentDetect, 10 * 60 * 1000);

// бэкфилл: существующие пользователи → script_installs
try {
  db.prepare(`
    INSERT OR IGNORE INTO script_installs (duolingo_user_id, username)
    SELECT duolingo_user_id, duolingo_username FROM users WHERE duolingo_user_id IS NOT NULL
  `).run();
  console.log("[bot] script_installs backfilled");
} catch {}

// обработка ошибок — чтобы бот не падал
bot.catch = (err) => {
  console.error("[bot] Error:", err.message || err);
};

// запуск
bot.start({
  onStart: async (me) => {
    console.log(`[bot] Started as @${me.username}`);
    console.log(`[bot] Admin: ${config.adminTgId}`);
    // меню команд (кнопка рядом с полем ввода) — ru и en
    await bot.api.setMyCommands([
      { command: "start", description: "Главное меню" },
      { command: "help", description: "Справка" },
      { command: "status", description: "Статус привязки" },
      { command: "bugreport", description: "Сообщить об ошибке" },
      { command: "unlink", description: "Отвязать аккаунт" },
    ], { language_code: "ru" }).catch(() => {});
    await bot.api.setMyCommands([
      { command: "start", description: "Main menu" },
      { command: "help", description: "Help" },
      { command: "status", description: "Link status" },
      { command: "bugreport", description: "Report a bug" },
      { command: "unlink", description: "Unlink account" },
    ]).catch(() => {});
    // уведомление админу о старте
    try {
      await bot.api.sendMessage(config.adminTgId, "🟢 Бот запущен и готов к работе.");
    } catch {}
    httpServer.listen(HTTP_PORT, () => {
      console.log(`[bot] HTTP API on port ${HTTP_PORT}`);
    });
  },
});

// уведомление админу об остановке
async function notifyStop() {
  try {
    await bot.api.sendMessage(config.adminTgId, "🔴 Бот остановлен.");
  } catch {}
}
process.on("SIGINT", async () => {
  await notifyStop();
  process.exit(0);
});
process.on("SIGTERM", async () => {
  await notifyStop();
  process.exit(0);
});
