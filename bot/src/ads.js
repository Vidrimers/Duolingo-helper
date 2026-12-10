// ═════════════════════════════════════════════════════════════════════
// РЕКЛАМА (ads.js) — креативы, таргетинг, показ и платное отключение.
//
// Что делает:
//   • хранит рекламные креативы: квадратная картинка, название,
//     описание RU/EN, кнопка-ссылка (срок показа: старт + N дней);
//   • общий таргетинг на всю рекламу: показывать всем / только выбранным /
//     никому кроме выбранных (список ad_targets + режим target_mode);
//   • выдача рекламы конкретному пользователю с учётом: скрыл на сутки
//     (snooze), оплатил отключение (ad_removed), таргетинга;
//   • цены на платное отключение рекламы — по каждой валюте;
//   • заявки на отключение (pending → confirmed админом).
//
// Как перенести в другой проект:
//   1. скопировать файл рядом с db.js (таблицы создаются сами);
//   2. картинки складывать через saveCreativeImage(id, buffer, ext) —
//      они лежат в папке imageDir (по умолчанию ./public/ads);
//   3. отдавать рекламу: getAdForUser(duolingoUserId, lang) → объект
//      креатива с готовым data:image (imageDataUrl) — или свой URL картинки;
//   4. обработать в интерфейсе: «✕ не показывать сутки» → snoozeAds(userId),
//      «отключить рекламу» → requestAdRemoval(userId, currency, amount);
//   5. колбэки: onAdSnoozed(fn) — «пользователь скрыл рекламу».
//
// Зависимости: db.js. Язык lang — "ru" | "en".
// ═════════════════════════════════════════════════════════════════════

import db from "./db.js";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let imageDir = path.join(__dirname, "..", "public", "ads");

try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_creatives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT DEFAULT '',
    desc_ru TEXT DEFAULT '',
    desc_en TEXT DEFAULT '',
    link TEXT DEFAULT '',
    link_label TEXT DEFAULT '',
    image_file TEXT DEFAULT '',
    active INTEGER DEFAULT 1,
    start_date TEXT,
    days INTEGER DEFAULT 7,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch {}
// миграция: текст кнопки на двух языках
try {
  db.exec(`ALTER TABLE ad_creatives ADD COLUMN link_label_ru TEXT DEFAULT ''`);
} catch {}
try {
  db.exec(`ALTER TABLE ad_creatives ADD COLUMN link_label_en TEXT DEFAULT ''`);
} catch {}
// миграция: счётчики показов и кликов
try {
  db.exec(`ALTER TABLE ad_creatives ADD COLUMN impressions INTEGER DEFAULT 0`);
} catch {}
try {
  db.exec(`ALTER TABLE ad_creatives ADD COLUMN clicks INTEGER DEFAULT 0`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_targets (
    duolingo_user_id TEXT PRIMARY KEY,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_settings (key TEXT PRIMARY KEY, value TEXT)`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_prices (
    currency TEXT PRIMARY KEY,
    amount REAL
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_snoozes (
    duolingo_user_id TEXT PRIMARY KEY,
    until_ts INTEGER
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_removed_users (
    duolingo_user_id TEXT PRIMARY KEY,
    confirmed_at TEXT DEFAULT (datetime('now'))
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS ad_removal_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT,
    currency TEXT,
    amount REAL,
    note TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now')),
    confirmed_at TEXT
  )`);
} catch {}

const snoozeHandlers = [];
export function onAdSnoozed(fn) {
  snoozeHandlers.push(fn);
}

export function setImageDir(dir) {
  imageDir = dir;
}

// ─── креативы ───

function creativeDto(r) {
  return {
    id: Number(r.id),
    title: r.title || "",
    descRu: r.desc_ru || "",
    descEn: r.desc_en || "",
    link: r.link || "",
    linkLabel: r.link_label || "",
    linkLabelRu: r.link_label_ru || "",
    linkLabelEn: r.link_label_en || "",
    imageFile: r.image_file || "",
    active: !!Number(r.active),
    startDate: r.start_date || "",
    days: Number(r.days) || 0,
    impressions: Number(r.impressions) || 0,
    clicks: Number(r.clicks) || 0,
    createdAt: r.created_at || "",
  };
}

export function addCreative(data) {
  try {
    const r = db
      .prepare(
        "INSERT INTO ad_creatives (title, desc_ru, desc_en, link, link_label, link_label_ru, link_label_en, image_file, active, start_date, days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        data.title || "",
        data.descRu || "",
        data.descEn || "",
        data.link || "",
        data.linkLabel || "",
        data.linkLabelRu || "",
        data.linkLabelEn || "",
        data.imageFile || "",
        data.active === false ? 0 : 1,
        data.startDate || new Date().toISOString().slice(0, 10),
        Number(data.days) > 0 ? Number(data.days) : 7,
      );
    return Number(r.lastInsertRowid);
  } catch {
    return null;
  }
}

export function updateCreative(id, data) {
  try {
    const c = db.prepare("SELECT * FROM ad_creatives WHERE id = ?").get(Number(id));
    if (!c) return false;
    db.prepare(
      "UPDATE ad_creatives SET title = ?, desc_ru = ?, desc_en = ?, link = ?, link_label = ?, link_label_ru = ?, link_label_en = ?, image_file = ?, active = ?, start_date = ?, days = ? WHERE id = ?",
    ).run(
      data.title != null ? data.title : c.title,
      data.descRu != null ? data.descRu : c.desc_ru,
      data.descEn != null ? data.descEn : c.desc_en,
      data.link != null ? data.link : c.link,
      data.linkLabel != null ? data.linkLabel : c.link_label,
      data.linkLabelRu != null ? data.linkLabelRu : c.link_label_ru,
      data.linkLabelEn != null ? data.linkLabelEn : c.link_label_en,
      data.imageFile != null ? data.imageFile : c.image_file,
      data.active != null ? (data.active ? 1 : 0) : c.active,
      data.startDate != null ? data.startDate : c.start_date,
      data.days != null ? Number(data.days) : c.days,
      Number(id),
    );
    return true;
  } catch {
    return false;
  }
}

export function deleteCreative(id) {
  try {
    db.prepare("DELETE FROM ad_creatives WHERE id = ?").run(Number(id));
    return true;
  } catch {
    return false;
  }
}

/** +1 показ (выдача пользователю). */
export function countImpression(id) {
  try {
    db.prepare("UPDATE ad_creatives SET impressions = COALESCE(impressions, 0) + 1 WHERE id = ?").run(Number(id));
    return true;
  } catch {
    return false;
  }
}

/** +1 клик по ссылке креатива. */
export function countClick(id) {
  try {
    db.prepare("UPDATE ad_creatives SET clicks = COALESCE(clicks, 0) + 1 WHERE id = ?").run(Number(id));
    return true;
  } catch {
    return false;
  }
}

export function getCreative(id) {
  try {
    const r = db.prepare("SELECT * FROM ad_creatives WHERE id = ?").get(Number(id));
    return r ? creativeDto(r) : null;
  } catch {
    return null;
  }
}

export function listCreatives() {
  try {
    return db
      .prepare("SELECT * FROM ad_creatives ORDER BY id DESC")
      .all()
      .map((r) => {
        try {
          return creativeDto(r);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Сохранить картинку креатива на диск, вернуть имя файла. */
export function saveCreativeImage(id, buffer, ext = "png") {
  try {
    mkdirSync(imageDir, { recursive: true });
    const safeExt = String(ext).toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
    const name = "ad-" + Number(id) + "." + safeExt;
    writeFileSync(path.join(imageDir, name), buffer);
    updateCreative(id, { imageFile: name });
    return name;
  } catch {
    return null;
  }
}

/** data:image-URL картинки креатива (для отдачи скрипту без смешанного контента). */
export function creativeImageDataUrl(imageFile) {
  if (!imageFile) return null;
  try {
    const p = path.join(imageDir, imageFile);
    if (!p.startsWith(imageDir) || !existsSync(p)) return null;
    const ext = path.extname(p).slice(1).toLowerCase() || "png";
    const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "svg" ? "image/svg+xml" : "image/png";
    return "data:" + mime + ";base64," + readFileSync(p).toString("base64");
  } catch {
    return null;
  }
}

// ─── таргетинг (один общий список на всю рекламу) ───

export function getTargetMode() {
  try {
    const r = db.prepare("SELECT value FROM ad_settings WHERE key = 'target_mode'").get();
    return r && ["all", "include", "exclude"].includes(r.value) ? r.value : "all";
  } catch {
    return "all";
  }
}

export function setTargetMode(mode) {
  if (!["all", "include", "exclude"].includes(mode)) return false;
  try {
    db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('target_mode', ?)").run(mode);
    return true;
  } catch {
    return false;
  }
}

// ─── автосмена креативов в плашке ───

export function getAdRotateSettings() {
  try {
    const on = db.prepare("SELECT value FROM ad_settings WHERE key = 'rotate'").get();
    const sec = db.prepare("SELECT value FROM ad_settings WHERE key = 'rotate_sec'").get();
    const seconds = Math.max(3, Math.min(300, Number(sec && sec.value) || 10));
    return { rotate: !!(on && on.value === "1"), rotateSec: seconds, snoozeHours: getSnoozeHours() };
  } catch {
    return { rotate: false, rotateSec: 10, snoozeHours: 24 };
  }
}

export function setAdRotateSettings({ rotate, rotateSec, snoozeHours }) {
  try {
    if (rotate != null) {
      db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('rotate', ?)").run(rotate ? "1" : "0");
    }
    if (rotateSec != null && Number.isFinite(Number(rotateSec))) {
      const sec = Math.max(3, Math.min(300, Number(rotateSec)));
      db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('rotate_sec', ?)").run(String(sec));
    }
    if (snoozeHours != null && Number.isFinite(Number(snoozeHours))) {
      const h = Math.max(1, Math.min(720, Number(snoozeHours)));
      db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('snooze_hours', ?)").run(String(h));
    }
    return true;
  } catch {
    return false;
  }
}

/** Сколько часов скрывать рекламу кнопкой «Не показывать некоторое время». */
export function getSnoozeHours() {
  try {
    const r = db.prepare("SELECT value FROM ad_settings WHERE key = 'snooze_hours'").get();
    const h = Number(r && r.value);
    return Number.isFinite(h) && h > 0 ? Math.min(720, Math.round(h)) : 24;
  } catch {
    return 24;
  }
}

// ─── база цен в USDT + автосинхронизация ───

export function getPriceSyncSettings() {
  try {
    const base = db.prepare("SELECT value FROM ad_settings WHERE key = 'price_base_usdt'").get();
    const on = db.prepare("SELECT value FROM ad_settings WHERE key = 'price_autosync'").get();
    return {
      baseUsdt: Number(base && base.value) || 0,
      autosync: !!(on && on.value === "1"),
    };
  } catch {
    return { baseUsdt: 0, autosync: false };
  }
}

export function setPriceSyncSettings({ baseUsdt, autosync }) {
  try {
    if (baseUsdt != null && Number.isFinite(Number(baseUsdt))) {
      db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('price_base_usdt', ?)").run(String(Math.max(0, Number(baseUsdt))));
    }
    if (autosync != null) {
      db.prepare("INSERT OR REPLACE INTO ad_settings (key, value) VALUES ('price_autosync', ?)").run(autosync ? "1" : "0");
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Пересчитать цены по курсу: база baseUsdt (USDT) → каждая валюта.
 * rates: { CUR: priceUsd } — цена 1 единицы в USDT.
 * USDT = база точно (курс стейбла шумит); остальные округляются.
 */
export function syncPricesFromUsdt(baseUsdt, rates, currencies) {
  try {
    const base = Math.max(0, Number(baseUsdt) || 0);
    if (!base || !rates) return [];
    const out = [];
    for (const cur of currencies) {
      const c = String(cur || "").toUpperCase();
      let amount;
      if (c === "USDT") {
        amount = base;
      } else {
        const priceUsd = Number(rates[c]);
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;
        amount = base / priceUsd;
      }
      // 6 значащих цифр, без хвоста нулей
      amount = Number(amount.toPrecision(6));
      setPrice(c, amount);
      out.push({ currency: c, amount });
    }
    return out;
  } catch {
    return [];
  }
}

export function listTargets() {
  try {
    return db.prepare("SELECT duolingo_user_id, created_at FROM ad_targets ORDER BY created_at DESC").all()
      .map((r) => ({ duolingoUserId: String(r.duolingo_user_id), createdAt: r.created_at || "" }));
  } catch {
    return [];
  }
}

export function addTarget(duolingoUserId) {
  try {
    db.prepare("INSERT OR IGNORE INTO ad_targets (duolingo_user_id) VALUES (?)").run(String(duolingoUserId));
    return true;
  } catch {
    return false;
  }
}

export function removeTarget(duolingoUserId) {
  try {
    db.prepare("DELETE FROM ad_targets WHERE duolingo_user_id = ?").run(String(duolingoUserId));
    return true;
  } catch {
    return false;
  }
}

// ─── цены на отключение рекламы ───

export function listPrices() {
  try {
    return db.prepare("SELECT currency, amount FROM ad_prices ORDER BY currency").all()
      .map((r) => ({ currency: r.currency, amount: Number(r.amount) || 0 }));
  } catch {
    return [];
  }
}

export function setPrice(currency, amount) {
  try {
    db.prepare("INSERT OR REPLACE INTO ad_prices (currency, amount) VALUES (?, ?)")
      .run(String(currency).toUpperCase(), Number(amount) || 0);
    return true;
  } catch {
    return false;
  }
}

// ─── скрытие на сутки ───

export function snoozeAds(duolingoUserId, hours = 24) {
  try {
    const until = Date.now() + hours * 3600 * 1000;
    db.prepare("INSERT OR REPLACE INTO ad_snoozes (duolingo_user_id, until_ts) VALUES (?, ?)")
      .run(String(duolingoUserId), until);
    for (const fn of snoozeHandlers) {
      try {
        fn({ duolingoUserId: String(duolingoUserId), until });
      } catch {}
    }
    return true;
  } catch {
    return false;
  }
}

export function isSnoozed(duolingoUserId) {
  try {
    const r = db.prepare("SELECT until_ts FROM ad_snoozes WHERE duolingo_user_id = ?").get(String(duolingoUserId));
    return !!r && Number(r.until_ts) > Date.now();
  } catch {
    return false;
  }
}

// ─── платное отключение ───

export function isAdRemoved(duolingoUserId) {
  try {
    return !!db.prepare("SELECT 1 AS ok FROM ad_removed_users WHERE duolingo_user_id = ?").get(String(duolingoUserId));
  } catch {
    return false;
  }
}

export function removeAdsFor(duolingoUserId) {
  try {
    db.prepare("INSERT OR REPLACE INTO ad_removed_users (duolingo_user_id) VALUES (?)").run(String(duolingoUserId));
    return true;
  } catch {
    return false;
  }
}

/** Снять флаг «оплатил» — пользователь снова как будто не платил. */
export function restoreAdsFor(duolingoUserId) {
  try {
    db.prepare("DELETE FROM ad_removed_users WHERE duolingo_user_id = ?").run(String(duolingoUserId));
    return true;
  } catch {
    return false;
  }
}

export function requestAdRemoval({ duolingoUserId, currency, amount, note = "" }) {
  try {
    const r = db
      .prepare("INSERT INTO ad_removal_requests (duolingo_user_id, currency, amount, note) VALUES (?, ?, ?, ?)")
      .run(String(duolingoUserId), String(currency || "").toUpperCase(), Number(amount) || 0, note);
    return Number(r.lastInsertRowid);
  } catch {
    return null;
  }
}

export function listAdRemovalRequests(status) {
  try {
    const rows = status
      ? db.prepare("SELECT * FROM ad_removal_requests WHERE status = ? ORDER BY created_at DESC, id DESC").all(status)
      : db.prepare("SELECT * FROM ad_removal_requests ORDER BY created_at DESC, id DESC").all();
    return rows.map((r) => ({
      id: Number(r.id),
      duolingoUserId: String(r.duolingo_user_id || ""),
      currency: r.currency,
      amount: Number(r.amount) || 0,
      note: r.note || "",
      status: r.status,
      createdAt: r.created_at || "",
      confirmedAt: r.confirmed_at || "",
    }));
  } catch {
    return [];
  }
}

export function confirmAdRemoval(id) {
  try {
    const r = db.prepare("SELECT * FROM ad_removal_requests WHERE id = ?").get(Number(id));
    if (!r) return false;
    db.prepare("UPDATE ad_removal_requests SET status = 'confirmed', confirmed_at = datetime('now') WHERE id = ?").run(Number(id));
    removeAdsFor(r.duolingo_user_id);
    return true;
  } catch {
    return false;
  }
}

export function rejectAdRemoval(id) {
  try {
    db.prepare("UPDATE ad_removal_requests SET status = 'rejected' WHERE id = ?").run(Number(id));
    return true;
  } catch {
    return false;
  }
}

// ─── выдача рекламы пользователю ───

function inTargetList(duolingoUserId) {
  try {
    return !!db.prepare("SELECT 1 AS ok FROM ad_targets WHERE duolingo_user_id = ?").get(String(duolingoUserId));
  } catch {
    return false;
  }
}

function isCreativeLive(c, now = new Date()) {
  if (!Number(c.active)) return false;
  const start = String(c.start_date || "").slice(0, 10);
  const days = Number(c.days) > 0 ? Number(c.days) : 7;
  if (!start) return true;
  // сравниваем даты по календарю (без TZ-сдвигов); конец — через N дней от полудня старта
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const today = y + "-" + m + "-" + d;
  if (today < start) return false;
  const startDate = new Date(start + "T12:00:00");
  const end = new Date(startDate.getTime() + days * 24 * 3600 * 1000);
  return now < end;
}

/**
 * Все живые креативы для пользователя (для ротации).
 * lang: "ru" | "en" — выбирает описание.
 */
export function getAdsForUser(duolingoUserId, lang = "ru") {
  try {
    if (!duolingoUserId) return [];
    if (isAdRemoved(duolingoUserId)) return [];
    if (isSnoozed(duolingoUserId)) return [];
    const mode = getTargetMode();
    const listed = inTargetList(duolingoUserId);
    if (mode === "include" && !listed) return [];
    if (mode === "exclude" && listed) return [];
    const live = db.prepare("SELECT * FROM ad_creatives").all().filter((c) => isCreativeLive(c));
    return live.map((c) => {
      const dto = creativeDto(c);
      const labelByLang = (lang === "en" ? dto.linkLabelEn : dto.linkLabelRu) || dto.linkLabelRu || dto.linkLabelEn || dto.linkLabel;
      return {
        id: dto.id,
        title: dto.title,
        desc: (lang === "en" ? dto.descEn : dto.descRu) || dto.descRu || dto.descEn,
        link: dto.link,
        linkLabel: labelByLang,
        imageDataUrl: creativeImageDataUrl(dto.imageFile),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Реклама для пользователя: null — если показывать нечего.
 * lang: "ru" | "en" — выбирает описание.
 */
export function getAdForUser(duolingoUserId, lang = "ru") {
  const ads = getAdsForUser(duolingoUserId, lang);
  if (!ads.length) return null;
  return ads[Math.floor(Math.random() * ads.length)];
}
