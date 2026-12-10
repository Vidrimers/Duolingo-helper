// Веб-админка на :3777/admin — вход по одноразовому коду из Telegram,
// серверные сессии в httpOnly cookie, все данные — только через API.
//
// Правила безопасности (по SECURITY-AUDIT-1xBetLineBoom):
//  - идентичность админа живёт ТОЛЬКО в серверной сессии, никаких
//    username/id из тела запроса или localStorage;
//  - каждый /admin/api/* (кроме login) проходит requireAdmin;
//  - одноразовый код — короткоживущий, используется один раз;
//  - попытки ввода кода ограничены по IP;
//  - токен сессии хранится в БД только в виде sha256.

import { createHash, randomBytes } from "crypto";
import { readFileSync, existsSync, statSync } from "fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import db from "./db.js";
import { config } from "./config.js";
import { t, userLang } from "./i18n.js";
import {
  listWallets,
  addWallet,
  updateWallet,
  deleteWallet,
  moveWallet,
  reorderWallets,
} from "./wallets.js";
import {
  listCreatives,
  addCreative,
  updateCreative,
  deleteCreative,
  getCreative,
  saveCreativeImage,
  creativeImageDataUrl,
  getTargetMode,
  setTargetMode,
  listTargets,
  addTarget,
  removeTarget,
  listPrices,
  setPrice,
  listAdRemovalRequests,
  confirmAdRemoval,
  rejectAdRemoval,
  removeAdsFor,
  restoreAdsFor,
  isAdRemoved,
  getAdRotateSettings,
  setAdRotateSettings,
  getPriceSyncSettings,
  setPriceSyncSettings,
  syncPricesFromUsdt,
} from "./ads.js";
import { listDonations, confirmDonation, rejectDonation, addDonation, getDonation } from "./donations.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const langOf = (tgId) => {
  try {
    return userLang(db.prepare("SELECT lang FROM users WHERE tg_user_id = ?").get(tgId));
  } catch {
    return "ru";
  }
};

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней
const CODE_TTL_MS = 5 * 60 * 1000; // 5 минут
const LOGIN_WINDOW_MS = 10 * 60 * 1000; // окно rate-limit
const LOGIN_MAX_ATTEMPTS = 5; // попыток на окно
const BODY_LIMIT = 3 * 1024 * 1024;
const COOKIE_NAME = "dh_admin";

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

// общий фрагмент двух строк — для подсказок «похожие ники»
function longestCommonSubstring(a, b) {
  if (!a || !b) return "";
  let best = "";
  const dp = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let prev = 0;
    for (let j = 1; j <= b.length; j++) {
      const cur = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : 0;
      if (dp[j] > best.length) best = a.slice(i - dp[j], i);
      prev = cur;
    }
  }
  return best;
}

// выбор сортировки админа живёт на сервере — общий для всех браузеров
function getSortPrefs() {
  try {
    const row = db.prepare("SELECT value FROM bot_kv WHERE key = 'admin_sort'").get();
    return row && row.value ? JSON.parse(row.value) : {};
  } catch {
    return {};
  }
}

function setSortPref(table, col, dir) {
  try {
    const prefs = getSortPrefs();
    prefs[table] = { col, dir };
    db.prepare("INSERT OR REPLACE INTO bot_kv (key, value) VALUES ('admin_sort', ?)").run(JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

// numeric — чтобы версии (2026.12.2 < 2026.12.10) сравнивались строго
function makeCmp(getKey, dir) {
  const m = dir === "asc" ? 1 : -1;
  return (a, b) => {
    const ka = getKey(a);
    const kb = getKey(b);
    if (ka == null && kb == null) return 0;
    if (ka == null) return 1;
    if (kb == null) return -1;
    return m * String(ka).localeCompare(String(kb), "ru", { numeric: true });
  };
}

function loadScan(duoId) {
  try {
    const row = db.prepare("SELECT data FROM friend_scan WHERE duolingo_user_id = ?").get(String(duoId));
    return row ? JSON.parse(row.data) : null;
  } catch {
    return null;
  }
}

let botRef = null;
let helpers = {};
export function initAdmin(bot, h = {}) {
  botRef = bot;
  helpers = h || {};
}

// ─────────────────────────── сессии ───────────────────────────

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function getSession(req) {
  const token = parseCookies(req)[COOKIE_NAME];
  if (!token) return null;
  try {
    const row = db
      .prepare("SELECT * FROM admin_sessions WHERE token_hash = ?")
      .get(sha256(token));
    if (!row) return null;
    if (Number(row.revoked)) return null;
    if (Number(row.expires_at) < Date.now()) return null;
    return row;
  } catch {
    return null;
  }
}

function createSession() {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.prepare(
    "INSERT INTO admin_sessions (token_hash, created_at, expires_at, revoked) VALUES (?, ?, ?, 0)",
  ).run(sha256(token), now, now + SESSION_TTL_MS);
  return token;
}

export function revokeAllSessions() {
  try {
    db.prepare("UPDATE admin_sessions SET revoked = 1").run();
    return true;
  } catch {
    return false;
  }
}

// ─────────────────────── одноразовые коды ───────────────────────

export function createLoginCode(purpose = "login") {
  const code = randomBytes(18).toString("base64url");
  const now = Date.now();
  // старые коды вычищаем, чтобы таблица не росла
  try {
    db.prepare("DELETE FROM admin_codes WHERE expires_at < ?").run(now);
  } catch {}
  db.prepare(
    "INSERT INTO admin_codes (code_hash, created_at, expires_at, used, purpose) VALUES (?, ?, ?, 0, ?)",
  ).run(sha256(code), now, now + CODE_TTL_MS, purpose);
  return code;
}

function consumeLoginCode(code, purpose = "login") {
  if (!code || typeof code !== "string") return false;
  try {
    const row = db.prepare("SELECT * FROM admin_codes WHERE code_hash = ?").get(sha256(code));
    if (!row) return false;
    if (Number(row.used)) return false;
    if (Number(row.expires_at) < Date.now()) return false;
    const rowPurpose = row.purpose || "login";
    if (rowPurpose !== purpose) return false;
    db.prepare("UPDATE admin_codes SET used = 1 WHERE code_hash = ?").run(row.code_hash);
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────── rate-limit ─────────────────────────

const loginAttempts = new Map(); // ip -> { count, windowStart }

function loginRateOk(ip) {
  const now = Date.now();
  const e = loginAttempts.get(ip);
  if (!e || now - e.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, windowStart: now });
    return true;
  }
  e.count += 1;
  return e.count <= LOGIN_MAX_ATTEMPTS;
}

// ────────────────────────── HTTP ──────────────────────────

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > BODY_LIMIT) {
        try {
          req.destroy();
        } catch {}
        resolve(null);
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

function serveFile(res, file, type) {
  const p = path.join(PUBLIC_DIR, file);
  if (!p.startsWith(PUBLIC_DIR) || !existsSync(p)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store, max-age=0" });
  res.end(readFileSync(p));
}

function sendTg(chatId, text) {
  if (!botRef || !chatId) return;
  botRef.api.sendMessage(chatId, text, { parse_mode: "HTML" }).catch(() => {});
}

function clientIp(req) {
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

function setSessionCookie(res, token) {
  // HttpOnly — JS не видит токен (подмена через консоль бессмысленна).
  // Secure не ставим: пока порт работает по http; с HTTPS добавить.
  res.setHeader(
    "Set-Cookie",
    COOKIE_NAME + "=" + token + "; HttpOnly; Path=/; Max-Age=" + Math.floor(SESSION_TTL_MS / 1000) + "; SameSite=Lax",
  );
}

export function requireAdmin(req, res) {
  if (getSession(req)) return true;
  json(res, 401, { error: "unauthorized" });
  return false;
}

// Точка расширения: маршруты данных добавляются в T4–T9
async function handleApi(req, res, url) {
  if (req.method === "POST" && url.pathname === "/admin/api/login") {
    const ip = clientIp(req);
    if (!loginRateOk(ip)) {
      json(res, 429, { error: "too_many_attempts" });
      return;
    }
    const body = await readBody(req);
    if (!body || !consumeLoginCode(body.code)) {
      json(res, 403, { error: "bad_code" });
      return;
    }
    setSessionCookie(res, createSession());
    json(res, 200, { ok: true });
    return;
  }

  // всё остальное — только по сессии
  if (!requireAdmin(req, res)) return;

  if (req.method === "GET" && url.pathname === "/admin/api/session") {
    json(res, 200, { ok: true, sortPrefs: getSortPrefs() });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/prefs/sort") {
    const body = await readBody(req);
    const table = body && body.table;
    const col = body && typeof body.col === "string" ? body.col : "";
    const dir = body && body.dir === "asc" ? "asc" : "desc";
    if (!["users", "bans", "bugs"].includes(table) || !col) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    setSortPref(table, col, dir);
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/logout") {
    revokeAllSessions();
    json(res, 200, { ok: true });
    return;
  }

  // ── пользователи (установки скрипта) ──
  if (req.method === "GET" && url.pathname === "/admin/api/users") {
    const tab = url.searchParams.get("tab") || "all";
    const q = (url.searchParams.get("q") || "").trim();
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = 25;
    const where = [];
    const args = [];
    if (tab === "tg") where.push("u.tg_user_id IS NOT NULL");
    if (tab === "notg") where.push("u.tg_user_id IS NULL");
    if (tab === "sus") where.push("si.suspicious = 1");
    if (tab === "banned") where.push("(b.tg_user_id IS NOT NULL OR bd.duolingo_user_id IS NOT NULL)");
    if (q) {
      where.push(
        "(si.username LIKE ? OR si.duolingo_user_id LIKE ? OR u.tg_username LIKE ? OR COALESCE(si.note,'') LIKE ?)",
      );
      const like = "%" + q + "%";
      args.push(like, like, like, like);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const base =
      " FROM script_installs si" +
      " LEFT JOIN users u ON u.duolingo_user_id = si.duolingo_user_id" +
      " LEFT JOIN banned_users b ON b.tg_user_id = u.tg_user_id" +
      " LEFT JOIN banned_duo bd ON bd.duolingo_user_id = si.duolingo_user_id";
    const total = db
      .prepare("SELECT COUNT(DISTINCT si.duolingo_user_id) AS n" + base + " " + whereSql)
      .get(...args).n;
    const allRows = db
      .prepare(
        "SELECT si.duolingo_user_id, si.username, si.version, si.build, si.first_seen, si.suspicious, si.note," +
          " u.tg_user_id, u.tg_username, u.linked_at, u.jwt_encrypted, b.banned_at, bd.banned_at AS duo_banned_at" +
          base +
          " " +
          whereSql +
          " GROUP BY si.duolingo_user_id",
      )
      .all(...args);
    const userSortKey = {
      user: (r) => r.username || String(r.duolingo_user_id),
      tg: (r) => r.tg_username || (r.tg_user_id ? String(r.tg_user_id) : ""),
      version: (r) => r.version || "",
      build: (r) => r.build || "",
      firstSeen: (r) => r.first_seen || "",
      note: (r) => r.note || "",
    };
    const sortCol = url.searchParams.get("sort") || "firstSeen";
    const sortDir = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
    const getKey = userSortKey[sortCol] || userSortKey.firstSeen;
    allRows.sort(makeCmp(getKey, sortDir));
    const rows = allRows.slice((page - 1) * limit, (page - 1) * limit + limit);
    json(res, 200, {
      rows: rows.map((r) => ({
        duolingoUserId: String(r.duolingo_user_id),
        username: r.username || "",
        version: r.version || "",
        build: r.build || "",
        firstSeen: r.first_seen || "",
        suspicious: !!Number(r.suspicious),
        note: r.note || "",
        tgUserId: r.tg_user_id ? String(r.tg_user_id) : "",
        tgUsername: r.tg_username || "",
        linkedAt: r.linked_at || "",
        hasJwt: !!r.jwt_encrypted,
        banned: !!r.banned_at || !!r.duo_banned_at,
      })),
      total,
      page,
      limit,
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/admin/api/user") {
    const id = url.searchParams.get("id") || "";
    const r = db
      .prepare(
        "SELECT si.duolingo_user_id, si.username, si.version, si.build, si.first_seen, si.suspicious, si.note," +
          " u.tg_user_id, u.tg_username, u.linked_at, u.jwt_encrypted, b.banned_at, bd.banned_at AS duo_banned_at" +
          " FROM script_installs si" +
          " LEFT JOIN users u ON u.duolingo_user_id = si.duolingo_user_id" +
          " LEFT JOIN banned_users b ON b.tg_user_id = u.tg_user_id" +
          " LEFT JOIN banned_duo bd ON bd.duolingo_user_id = si.duolingo_user_id" +
          " WHERE si.duolingo_user_id = ? LIMIT 1",
      )
      .get(String(id));
    if (!r) {
      json(res, 404, { error: "not_found" });
      return;
    }
    json(res, 200, {
      duolingoUserId: String(r.duolingo_user_id),
      username: r.username || "",
      version: r.version || "",
      build: r.build || "",
      firstSeen: r.first_seen || "",
      suspicious: !!Number(r.suspicious),
      note: r.note || "",
      tgUserId: r.tg_user_id ? String(r.tg_user_id) : "",
      tgUsername: r.tg_username || "",
      linkedAt: r.linked_at || "",
      hasJwt: !!r.jwt_encrypted,
      banned: !!r.banned_at || !!r.duo_banned_at,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/user/update") {
    const body = await readBody(req);
    const id = body && body.duolingoUserId != null ? String(body.duolingoUserId) : "";
    if (!id) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const username = body && typeof body.username === "string" ? body.username.trim() : "";
    const note = body && typeof body.note === "string" ? body.note.trim() : "";
    const sus = body && body.suspicious ? 1 : 0;
    db.prepare(
      "UPDATE script_installs SET username = ?, note = ?, suspicious = ? WHERE duolingo_user_id = ?",
    ).run(username || null, note || null, sus, id);
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/user/ban") {
    const body = await readBody(req);
    const tgId = body ? parseInt(body.tgUserId, 10) : NaN;
    const duoId = body && body.duolingoUserId != null ? String(body.duolingoUserId) : "";
    if ((!tgId || isNaN(tgId)) && !duoId) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    if (tgId === config.adminTgId) {
      json(res, 400, { error: "cannot_ban_admin" });
      return;
    }
    // бан по профилю — работает и без тг-привязки
    if (duoId) {
      db.prepare("INSERT OR REPLACE INTO banned_duo (duolingo_user_id, reason, banned_at) VALUES (?, '', datetime('now'))").run(duoId);
    }
    // бан по тг — если известен
    const targetUser = tgId && !isNaN(tgId)
      ? db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(tgId)
      : db.prepare("SELECT * FROM users WHERE duolingo_user_id = ?").get(duoId);
    const tgTarget = tgId && !isNaN(tgId) ? tgId : (targetUser ? Number(targetUser.tg_user_id) : 0);
    if (tgTarget && tgTarget !== config.adminTgId) {
      if (targetUser) {
        db.prepare(
          `INSERT OR IGNORE INTO banned_users (tg_user_id, tg_username, duolingo_user_id, duolingo_username, reason)
           VALUES (?, ?, ?, ?, ?)`,
        ).run(
          tgTarget,
          targetUser.tg_username || "",
          String(targetUser.duolingo_user_id || duoId || ""),
          targetUser.duolingo_username || "",
          "",
        );
      } else {
        db.prepare("INSERT OR IGNORE INTO banned_users (tg_user_id) VALUES (?)").run(tgTarget);
      }
    }
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/user/unban") {
    const body = await readBody(req);
    const tgId = body ? parseInt(body.tgUserId, 10) : NaN;
    const duoId = body && body.duolingoUserId != null ? String(body.duolingoUserId) : "";
    if ((!tgId || isNaN(tgId)) && !duoId) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    if (duoId) {
      db.prepare("DELETE FROM banned_duo WHERE duolingo_user_id = ?").run(duoId);
    }
    let tgTarget = tgId && !isNaN(tgId) ? tgId : 0;
    if (!tgTarget && duoId) {
      const u = db.prepare("SELECT tg_user_id FROM users WHERE duolingo_user_id = ?").get(duoId);
      if (u && u.tg_user_id) tgTarget = Number(u.tg_user_id);
    }
    if (tgTarget) {
      const bRow = db.prepare("SELECT duolingo_user_id FROM banned_users WHERE tg_user_id = ?").get(tgTarget);
      if (bRow && bRow.duolingo_user_id) db.prepare("DELETE FROM banned_duo WHERE duolingo_user_id = ?").run(String(bRow.duolingo_user_id));
      db.prepare("DELETE FROM banned_users WHERE tg_user_id = ?").run(tgTarget);
    }
    json(res, 200, { ok: true });
    return;
  }

  // ── статистика (паритет «📊 Статистика бота») ──
  if (req.method === "GET" && url.pathname === "/admin/api/stats") {
    const userCount = db.prepare("SELECT COUNT(*) as n FROM users").get().n;
    const backupCount = db.prepare("SELECT COUNT(*) as n FROM backups").get().n;
    const codeCount = db
      .prepare("SELECT COUNT(*) as n FROM link_codes WHERE used = 0 AND expires_at > ?")
      .get(Date.now()).n;
    const installCount = db.prepare("SELECT COUNT(*) as n FROM script_installs").get().n;
    const banCount = db.prepare("SELECT COUNT(*) as n FROM banned_users").get().n;
    const susCount = db.prepare("SELECT COUNT(*) as n FROM script_installs WHERE suspicious = 1").get().n;
    const verRows = db
      .prepare("SELECT version, build, COUNT(*) as n FROM script_installs GROUP BY version, build")
      .all();
    const byVer = new Map();
    let unknownN = 0;
    for (const r of verRows) {
      if (!r.version) {
        unknownN += Number(r.n);
        continue;
      }
      if (!byVer.has(r.version)) byVer.set(r.version, { n: 0, builds: {} });
      const e = byVer.get(r.version);
      e.n += Number(r.n);
      const b = r.build || "?";
      e.builds[b] = (e.builds[b] || 0) + Number(r.n);
    }
    const versions = [...byVer.entries()].map(([version, e]) => ({
      version,
      n: e.n,
      builds: e.builds,
    }));
    json(res, 200, {
      userCount,
      installCount,
      backupCount,
      codeCount,
      banCount,
      susCount,
      versions,
      unknownN,
    });
    return;
  }

  // ── бан-лист (паритет «🚫 Бан-лист») ──
  if (req.method === "GET" && url.pathname === "/admin/api/bans") {
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = 10;
    const tgBans = db.prepare("SELECT * FROM banned_users ORDER BY banned_at DESC").all();
    const duoBans = db.prepare("SELECT * FROM banned_duo ORDER BY banned_at DESC").all();
    const seen = new Set();
    const all = [];
    for (const r of tgBans) {
      const duoS = r.duolingo_user_id ? String(r.duolingo_user_id) : "";
      if (duoS) seen.add(duoS);
      all.push({
        tgUserId: String(r.tg_user_id),
        tgUsername: r.tg_username || "",
        duolingoUserId: duoS,
        duolingoUsername: r.duolingo_username || "",
        reason: r.reason || "",
        bannedAt: r.banned_at || "",
      });
    }
    for (const r of duoBans) {
      const duoS = String(r.duolingo_user_id);
      if (seen.has(duoS)) continue;
      const u = db.prepare("SELECT tg_user_id, tg_username, duolingo_username FROM users WHERE duolingo_user_id = ?").get(duoS);
      all.push({
        tgUserId: u && u.tg_user_id ? String(u.tg_user_id) : "",
        tgUsername: (u && u.tg_username) || "",
        duolingoUserId: duoS,
        duolingoUsername: (u && u.duolingo_username) || "",
        reason: r.reason || "",
        bannedAt: r.banned_at || "",
      });
    }
    const banSortKey = {
      tg: (r) => r.tgUsername || r.tgUserId || "",
      duo: (r) => r.duolingoUsername || r.duolingoUserId || "",
      bannedAt: (r) => r.bannedAt || "",
    };
    const banCol = url.searchParams.get("sort") || "bannedAt";
    const banDir = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
    all.sort(makeCmp(banSortKey[banCol] || banSortKey.bannedAt, banDir));
    const total = all.length;
    const rows = all.slice((page - 1) * limit, (page - 1) * limit + limit);
    json(res, 200, {
      rows,
      total,
      page,
      limit,
    });
    return;
  }

  // ── багрепорты (паритет «🐛 Багрепорты») ──
  if (req.method === "GET" && url.pathname === "/admin/api/bugs") {
    const status = url.searchParams.get("status") || "received";
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const limit = 5;
    const total = db.prepare("SELECT COUNT(*) as n FROM bug_reports WHERE status = ?").get(status).n;
    const bugRows = db
      .prepare("SELECT * FROM bug_reports WHERE status = ?")
      .all(status);
    const bugSortKey = {
      id: (r) => r.id,
      tg: (r) => r.tg_username || (r.tg_user_id ? String(r.tg_user_id) : ""),
      createdAt: (r) => r.created_at || "",
      updatedAt: (r) => r.updated_at || "",
    };
    const bugCol = url.searchParams.get("sort") || "updatedAt";
    const bugDir = url.searchParams.get("dir") === "asc" ? "asc" : "desc";
    bugRows.sort(makeCmp(bugSortKey[bugCol] || bugSortKey.updatedAt, bugDir));
    const rows = bugRows.slice((page - 1) * limit, (page - 1) * limit + limit);
    const bannedTg = new Set(
      db.prepare("SELECT tg_user_id FROM banned_users").all().map((x) => Number(x.tg_user_id)),
    );
    json(res, 200, {
      rows: rows.map((r) => ({
        id: r.id,
        message: r.message || "",
        tgUserId: String(r.tg_user_id || ""),
        tgUsername: r.tg_username || "",
        status: r.status,
        adminReply: r.admin_reply || "",
        createdAt: r.created_at || "",
        updatedAt: r.updated_at || "",
        banned: bannedTg.has(Number(r.tg_user_id)),
      })),
      total,
      page,
      limit,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/bug/action") {
    const body = await readBody(req);
    const bugId = body ? parseInt(body.id, 10) : NaN;
    const action = body && body.action;
    const bug = !isNaN(bugId) ? db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId) : null;
    if (!bug) {
      json(res, 404, { error: "not_found" });
      return;
    }
    const uid = Number(bug.tg_user_id);
    if (action === "accept") {
      if (bug.status !== "received") {
        json(res, 400, { error: "bad_status" });
        return;
      }
      db.prepare("UPDATE bug_reports SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?").run(bugId);
      sendTg(uid, t(langOf(uid), "bug.accepted"));
    } else if (action === "reject") {
      if (bug.status !== "received") {
        json(res, 400, { error: "bad_status" });
        return;
      }
      db.prepare("UPDATE bug_reports SET status = 'rejected', updated_at = datetime('now') WHERE id = ?").run(bugId);
    } else if (action === "complete") {
      if (bug.status !== "in_progress") {
        json(res, 400, { error: "bad_status" });
        return;
      }
      db.prepare("UPDATE bug_reports SET status = 'completed', updated_at = datetime('now') WHERE id = ?").run(bugId);
      sendTg(uid, t(langOf(uid), "bug.doneMsg"));
    } else {
      json(res, 400, { error: "bad_request" });
      return;
    }
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/bug/reply") {
    const body = await readBody(req);
    const bugId = body ? parseInt(body.id, 10) : NaN;
    const reply = body && typeof body.reply === "string" ? body.reply.trim() : "";
    const bug = !isNaN(bugId) ? db.prepare("SELECT * FROM bug_reports WHERE id = ?").get(bugId) : null;
    if (!bug || !reply) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    db.prepare(
      "UPDATE bug_reports SET admin_reply = ?, status = 'in_progress', updated_at = datetime('now') WHERE id = ?",
    ).run(reply, bugId);
    const uid = Number(bug.tg_user_id);
    sendTg(uid, t(langOf(uid), "bug.reply", { text: reply }));
    json(res, 200, { ok: true });
    return;
  }

  // ── баланс кошельков (паритет «💰 Баланс кошельков») ──
  if (req.method === "GET" && url.pathname === "/admin/api/balances") {
    try {
      const balances = helpers.getAllBalances ? await helpers.getAllBalances() : {};
      json(res, 200, { balances });
    } catch {
      json(res, 500, { error: "balances_failed" });
    }
    return;
  }

  // ── кошельки: CRUD, порядок ↑↓/drag, галочки показа ──
  if (req.method === "GET" && url.pathname === "/admin/api/wallets") {
    json(res, 200, { wallets: listWallets() });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/wallets/add") {
    const body = await readBody(req);
    if (!body || !body.currency || !body.address) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const id = addWallet({ currency: body.currency, address: body.address, label: body.label || "" });
    if (!id) {
      json(res, 500, { error: "failed" });
      return;
    }
    json(res, 200, { ok: true, id });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/wallets/update") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = updateWallet(body.id, body);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/wallets/delete") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = deleteWallet(body.id);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/wallets/move") {
    const body = await readBody(req);
    if (!body || body.id == null || !["up", "down"].includes(body.dir)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = moveWallet(body.id, body.dir);
    json(res, ok ? 200 : 400, ok ? { ok: true } : { error: "cannot_move" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/wallets/reorder") {
    const body = await readBody(req);
    if (!body || !Array.isArray(body.ids)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = reorderWallets(body.ids);
    json(res, ok ? 200 : 500, ok ? { ok: true } : { error: "failed" });
    return;
  }

  // ── реклама: креативы, таргетинг, цены, заявки на отключение ──
  // список БЕЗ base64 — иначе тяжёлый JSON роняет ответ
  if (req.method === "GET" && url.pathname === "/admin/api/ads/creatives") {
    const items = listCreatives().map((c) => ({
      ...c,
      hasImage: !!c.imageFile,
    }));
    json(res, 200, { creatives: items, count: items.length });
    return;
  }

  // настройки автосмены креативов
  if (req.method === "GET" && url.pathname === "/admin/api/ads/settings") {
    json(res, 200, { ...getAdRotateSettings(), ...getPriceSyncSettings() });
    return;
  }
  if (req.method === "POST" && url.pathname === "/admin/api/ads/settings") {
    const body = await readBody(req);
    if (!body) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    setAdRotateSettings({ rotate: body.rotate, rotateSec: body.rotateSec, snoozeHours: body.snoozeHours });
    if (body.baseUsdt != null || body.autosync != null) {
      setPriceSyncSettings({ baseUsdt: body.baseUsdt, autosync: body.autosync });
    }
    json(res, 200, { ok: true, ...getAdRotateSettings(), ...getPriceSyncSettings() });
    return;
  }

  // курсы валют (CoinGecko, без ключа)
  const CG_IDS = {
    TON: "the-open-network",
    GRAM: "the-open-network",
    KAS: "kaspa",
    BTC: "bitcoin",
    ETH: "ethereum",
    TRX: "tron",
    USDT: "tether",
  };
  let ratesCache = { at: 0, rates: null };

  async function fetchRates() {
    if (ratesCache.rates && Date.now() - ratesCache.at < 5 * 60 * 1000) return ratesCache.rates;
    const ids = [...new Set(Object.values(CG_IDS))].join(",");
    const res = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`);
    const d = await res.json();
    const rates = {};
    for (const [cur, id] of Object.entries(CG_IDS)) {
      const v = d && d[id] && d[id].usd;
      if (Number.isFinite(Number(v))) rates[cur] = Number(v);
    }
    ratesCache = { at: Date.now(), rates };
    return rates;
  }

  if (req.method === "GET" && url.pathname === "/admin/api/ads/rates") {
    try {
      const rates = await fetchRates();
      const s = getPriceSyncSettings();
      json(res, 200, { rates, baseUsdt: s.baseUsdt, autosync: s.autosync });
    } catch {
      json(res, 500, { error: "rates_failed" });
    }
    return;
  }

  // синхронизация цен от базы в USDT
  if (req.method === "POST" && url.pathname === "/admin/api/ads/prices/sync") {
    const body = await readBody(req);
    const s = getPriceSyncSettings();
    const base = body && Number.isFinite(Number(body.baseUsdt)) ? Number(body.baseUsdt) : s.baseUsdt;
    if (!base) {
      json(res, 400, { error: "no_base" });
      return;
    }
    try {
      const rates = await fetchRates();
      // только валюты с галочкой «Оплата» — для остальных цена отключения не нужна
      const curs = [...new Set(listWallets("ad_removal").map((w) => String(w.currency || "").toUpperCase()))];
      const out = syncPricesFromUsdt(base, rates, curs);
      json(res, 200, { ok: true, prices: out, rates, baseUsdt: base });
    } catch {
      json(res, 500, { error: "sync_failed" });
    }
    return;
  }

  // картинка креатива отдельным запросом (сырые байты для <img src>)
  if (req.method === "GET" && url.pathname === "/admin/api/ads/image") {
    const id = Number(url.searchParams.get("id"));
    const c = getCreative(id);
    if (!c || !c.imageFile) {
      res.writeHead(404);
      res.end();
      return;
    }
    const dataUrl = creativeImageDataUrl(c.imageFile);
    if (!dataUrl) {
      res.writeHead(404);
      res.end();
      return;
    }
    const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
    if (!m) {
      res.writeHead(404);
      res.end();
      return;
    }
    const buf = Buffer.from(m[2], "base64");
    res.writeHead(200, {
      "Content-Type": m[1],
      "Cache-Control": "private, max-age=300",
    });
    res.end(buf);
    return;
  }

  // принять data:image/...;base64,... → сохранить файл, вернуть имя
  function saveImageFromBody(id, imageDataUrl) {
    if (!imageDataUrl || typeof imageDataUrl !== "string") return null;
    const m = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,(.+)$/i.exec(imageDataUrl);
    if (!m) return null;
    const ext = m[1].toLowerCase().replace("jpeg", "jpg").replace("+xml", "");
    const buf = Buffer.from(m[2], "base64");
    return saveCreativeImage(id, buf, ext);
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/creatives") {
    const body = await readBody(req);
    if (!body || !body.title) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const id = addCreative(body);
    if (!id) {
      json(res, 500, { error: "failed" });
      return;
    }
    saveImageFromBody(id, body.imageDataUrl);
    json(res, 200, { ok: true, id });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/creatives/update") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = updateCreative(body.id, body);
    if (ok && body.imageDataUrl) saveImageFromBody(body.id, body.imageDataUrl);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/creatives/delete") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = deleteCreative(body.id);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "GET" && url.pathname === "/admin/api/ads/targets") {
    json(res, 200, { mode: getTargetMode(), targets: listTargets() });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/targets") {
    const body = await readBody(req);
    if (!body) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    if (body.mode != null) {
      const ok = setTargetMode(body.mode);
      json(res, ok ? 200 : 400, ok ? { ok: true, mode: getTargetMode() } : { error: "bad_mode" });
      return;
    }
    if (body.op === "add" && body.duolingoUserId) {
      json(res, 200, { ok: addTarget(body.duolingoUserId) });
      return;
    }
    if (body.op === "remove" && body.duolingoUserId) {
      json(res, 200, { ok: removeTarget(body.duolingoUserId) });
      return;
    }
    json(res, 400, { error: "bad_request" });
    return;
  }

  if (req.method === "GET" && url.pathname === "/admin/api/ads/prices") {
    json(res, 200, { prices: listPrices() });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/prices") {
    const body = await readBody(req);
    if (!body || !body.currency) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = setPrice(body.currency, body.amount);
    json(res, ok ? 200 : 500, ok ? { ok: true, prices: listPrices() } : { error: "failed" });
    return;
  }

  if (req.method === "GET" && url.pathname === "/admin/api/ads/requests") {
    const status = url.searchParams.get("status") || undefined;
    json(res, 200, { requests: listAdRemovalRequests(status) });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/requests/confirm") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = confirmAdRemoval(body.id);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/ads/requests/reject") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = rejectAdRemoval(body.id);
    json(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not_found" });
    return;
  }

  // ── аналитика: проценты настроек (темы, тумблеры) ──
  if (req.method === "GET" && url.pathname === "/admin/api/analytics") {
    const base = url.searchParams.get("base") === "active" ? "active" : "all";
    const where = base === "active" ? "WHERE last_seen IS NOT NULL AND last_seen >= datetime('now', '-7 days')" : "";
    const total = db.prepare("SELECT COUNT(*) AS n FROM script_installs " + where).get().n || 0;
    const rows = db
      .prepare("SELECT settings_json FROM script_installs " + where)
      .all()
      .map((r) => {
        try {
          return r.settings_json ? JSON.parse(r.settings_json) : null;
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const withSettings = rows.length;
    const dist = (key) => {
      const m = new Map();
      for (const s of rows) {
        const v = String(s[key] != null ? s[key] : "—");
        m.set(v, (m.get(v) || 0) + 1);
      }
      return [...m.entries()]
        .map(([value, count]) => ({ value, count, pct: withSettings ? Math.round((count / withSettings) * 1000) / 10 : 0 }))
        .sort((a, b) => b.count - a.count);
    };
    const toggles = (keys) =>
      keys.map((key) => {
        const on = rows.filter((s) => !!s[key]).length;
        return {
          key,
          on,
          off: withSettings - on,
          pct: withSettings ? Math.round((on / withSettings) * 1000) / 10 : 0,
        };
      });
    // «не показывать сутки»: активные и последние
    let snoozes = { active: 0, total: 0, recent: [] };
    try {
      const nowTs = Date.now();
      const all = db
        .prepare("SELECT duolingo_user_id, until_ts FROM ad_snoozes ORDER BY until_ts DESC")
        .all();
      snoozes.total = all.length;
      snoozes.active = all.filter((r) => Number(r.until_ts) > nowTs).length;
      snoozes.recent = all.slice(0, 10).map((r) => {
        let username = "";
        try {
          const u = db.prepare("SELECT username FROM script_installs WHERE duolingo_user_id = ?").get(String(r.duolingo_user_id));
          username = (u && u.username) || "";
        } catch {}
        return {
          duolingoUserId: String(r.duolingo_user_id),
          username,
          until: Number(r.until_ts) || 0,
        };
      });
    } catch {}
    json(res, 200, {
      base,
      total,
      withSettings,
      themes: dist("theme"),
      langs: dist("lang"),
      startStates: dist("startState"),
      snoozes,
      toggles: toggles([
        "protectHearts",
        "lessonShortener",
        "storiesShortener",
        "freeSuper",
        "autoSolver",
        "fakeXpBoost",
        "streakSaver",
        "autoCheck",
        "showBadge",
      ]),
    });
    return;
  }

  // ── донаты: журнал (только новые, с момента фичи) ──
  if (req.method === "GET" && url.pathname === "/admin/api/donations") {
    const kind = url.searchParams.get("kind") || undefined;
    const status = url.searchParams.get("status") || undefined;
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "50", 10) || 50));
    const offset = Math.max(0, parseInt(url.searchParams.get("offset") || "0", 10) || 0);
    const out = listDonations({ kind, status, limit, offset });
    // галочка «Оплатил» — текущий флаг ad_removed
    out.rows = out.rows.map((r) => ({
      ...r,
      adRemoved: r.duolingoUserId ? isAdRemoved(r.duolingoUserId) : false,
    }));
    json(res, 200, out);
    return;
  }

  // флаг «оплатил»: вкл/выкл (реклама + облако + премиум-темы)
  if (req.method === "POST" && url.pathname === "/admin/api/donations/adflag") {
    const body = await readBody(req);
    if (!body || !body.duolingoUserId) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const ok = body.on ? removeAdsFor(body.duolingoUserId) : restoreAdsFor(body.duolingoUserId);
    json(res, ok ? 200 : 500, ok ? { ok: true, adRemoved: !!body.on } : { error: "failed" });
    return;
  }

  // удалить запись доната + откатить «оплатил» (как будто не платил)
  if (req.method === "POST" && url.pathname === "/admin/api/donations/delete") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const d = getDonation(body.id);
    if (!d) {
      json(res, 404, { error: "not_found" });
      return;
    }
    try {
      db.prepare("DELETE FROM donations WHERE id = ?").run(Number(body.id));
    } catch {
      json(res, 500, { error: "failed" });
      return;
    }
    if (d.duolingoUserId) restoreAdsFor(d.duolingoUserId);
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/donations/confirm") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const d = confirmDonation(body.id);
    json(res, d ? 200 : 404, d ? { ok: true, donation: d } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/donations/reject") {
    const body = await readBody(req);
    if (!body || body.id == null) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const d = rejectDonation(body.id);
    json(res, d ? 200 : 404, d ? { ok: true } : { error: "not_found" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/donations/add") {
    const body = await readBody(req);
    if (!body || !body.currency) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const id = addDonation(body);
    json(res, id ? 200 : 500, id ? { ok: true, id } : { error: "failed" });
    return;
  }

  // ── очистка данных: код подтверждения приходит в тг ──
  if (req.method === "POST" && url.pathname === "/admin/api/cleanup/request") {
    const code = createLoginCode("wipe");
    sendTg(
      config.adminTgId,
      "🗑 <b>Подтверждение очистки данных</b>\n\nКод: <code>" +
        code +
        "</code>\n(одноразовый, действует 5 минут)\n\nВставьте его в веб-админке. Без кода удаление не выполнится.",
    );
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/cleanup/confirm") {
    const body = await readBody(req);
    if (!consumeLoginCode(body && body.code, "wipe")) {
      json(res, 403, { error: "bad_code" });
      return;
    }
    const mode = body && body.mode === "full" ? "full" : "data";
    let cleaned = 0;
    if (mode === "full") {
      // полная очистка: данные + аккаунты (как массовая отвязка)
      const users = db.prepare("SELECT tg_user_id, duolingo_user_id FROM users").all();
      for (const u of users) {
        try {
          helpers.wipeUserData(u.tg_user_id, u.duolingo_user_id);
          cleaned++;
        } catch {}
      }
    } else {
      // только данные: статистика, накрутки, сканы, бэкапы; аккаунты и баны остаются
      for (const tbl of [
        "user_stats",
        "xp_farm_log",
        "streak_farm_log",
        "friend_scan",
        "friends_snapshot",
        "league_snapshot",
        "pending_changes",
        "action_log",
        "backups",
      ]) {
        try {
          const r = db.prepare("DELETE FROM " + tbl).run();
          cleaned += Number(r.changes) || 0;
        } catch {}
      }
    }
    json(res, 200, { ok: true, mode, cleaned });
    return;
  }

  // ── связи: группы-метки (паритет afkBotDiscord) ──
  if (req.method === "GET" && url.pathname === "/admin/api/link-groups") {
    const uid = url.searchParams.get("duolingoUserId") || "";
    const groups = db.prepare("SELECT * FROM link_groups ORDER BY id DESC").all();
    const members = db
      .prepare(
        "SELECT m.group_id, m.duolingo_user_id, m.added_at, si.username, bd.banned_at" +
          " FROM link_group_members m" +
          " LEFT JOIN script_installs si ON si.duolingo_user_id = m.duolingo_user_id" +
          " LEFT JOIN banned_duo bd ON bd.duolingo_user_id = m.duolingo_user_id",
      )
      .all();
    const byGroup = new Map();
    for (const m of members) {
      if (!byGroup.has(m.group_id)) byGroup.set(m.group_id, []);
      byGroup.get(m.group_id).push({
        duolingoUserId: String(m.duolingo_user_id),
        username: m.username || "",
        addedAt: m.added_at || "",
        banned: !!m.banned_at,
      });
    }
    const out = groups.map((g) => ({
      id: Number(g.id),
      name: g.name,
      isPrivate: !!Number(g.is_private),
      createdBy: g.created_by || "",
      createdAt: g.created_at || "",
      renamedBy: g.renamed_by || "",
      renamedAt: g.renamed_at || "",
      members: byGroup.get(g.id) || [],
    }));
    json(res, 200, {
      groups: uid ? out.filter((g) => g.members.some((m) => m.duolingoUserId === uid)) : out,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/link-group/create") {
    const body = await readBody(req);
    const name = body && typeof body.name === "string" ? body.name.trim() : "";
    if (!name) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const r = db
      .prepare("INSERT INTO link_groups (name, is_private, created_by, created_at) VALUES (?, ?, ?, ?)")
      .run(name, body.isPrivate ? 1 : 0, String(config.adminTgId), new Date().toISOString());
    json(res, 200, { ok: true, id: Number(r.lastInsertRowid) });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/link-group/update") {
    const body = await readBody(req);
    const id = body ? parseInt(body.id, 10) : NaN;
    if (isNaN(id)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    const g = db.prepare("SELECT * FROM link_groups WHERE id = ?").get(id);
    if (!g) {
      json(res, 404, { error: "not_found" });
      return;
    }
    const name = body && typeof body.name === "string" ? body.name.trim() : g.name;
    const isPrivate =
      body && typeof body.isPrivate === "boolean" ? (body.isPrivate ? 1 : 0) : Number(g.is_private || 0);
    const renamed = name !== g.name;
    db.prepare(
      "UPDATE link_groups SET name = ?, is_private = ?, renamed_by = ?, renamed_at = ? WHERE id = ?",
    ).run(name, isPrivate, renamed ? String(config.adminTgId) : g.renamed_by, renamed ? new Date().toISOString() : g.renamed_at, id);
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/link-group/delete") {
    const body = await readBody(req);
    const id = body ? parseInt(body.id, 10) : NaN;
    if (isNaN(id)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    db.prepare("DELETE FROM link_group_members WHERE group_id = ?").run(id);
    db.prepare("DELETE FROM link_groups WHERE id = ?").run(id);
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/link-group/member") {
    const body = await readBody(req);
    const id = body ? parseInt(body.id, 10) : NaN;
    const uid = body && body.duolingoUserId != null ? String(body.duolingoUserId) : "";
    const op = body && body.op;
    if (isNaN(id) || !uid || (op !== "add" && op !== "remove")) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    if (op === "add") {
      db.prepare(
        "INSERT OR IGNORE INTO link_group_members (group_id, duolingo_user_id, added_at) VALUES (?, ?, ?)",
      ).run(id, uid, new Date().toISOString());
    } else {
      db.prepare("DELETE FROM link_group_members WHERE group_id = ? AND duolingo_user_id = ?").run(id, uid);
    }
    json(res, 200, { ok: true });
    return;
  }

  // ── подсказки связей: похожие ники, кластеры установок, взаимные связи ──
  if (req.method === "GET" && url.pathname === "/admin/api/link-suggestions") {
    const installs = db
      .prepare("SELECT duolingo_user_id, username, first_seen FROM script_installs")
      .all();
    const ignored = new Set(
      db.prepare("SELECT pair_key FROM link_suggest_ignores").all().map((r) => r.pair_key),
    );
    const pairKey = (kind, a, b) => {
      const [x, y] = [String(a), String(b)].sort();
      return kind + ":" + x + "|" + y;
    };
    const out = [];
    const norm = (s) => String(s || "").toLowerCase();
    const nameOf = new Map(installs.map((i) => [String(i.duolingo_user_id), i.username || ""]));
    // 1) похожие ники — общий фрагмент ≥ 4 символов
    for (let i = 0; i < installs.length; i++) {
      for (let j = i + 1; j < installs.length; j++) {
        const A = installs[i];
        const B = installs[j];
        const na = norm(A.username);
        const nb = norm(B.username);
        if (!na || !nb) continue;
        const common = longestCommonSubstring(na, nb);
        if (common.length >= 4) {
          const key = pairKey("names", A.duolingo_user_id, B.duolingo_user_id);
          if (!ignored.has(key)) {
            out.push({
              kind: "names",
              pairKey: key,
              label: "общее в нике: «" + common + "»",
              common,
              ids: [String(A.duolingo_user_id), String(B.duolingo_user_id)],
              labels: [A.username || String(A.duolingo_user_id), B.username || String(B.duolingo_user_id)],
            });
          }
        }
      }
    }
    // 2) кластеры установок — первый sync в пределах 3 минут
    const ts = (s) => Date.parse(String(s || "").replace(" ", "T") + "Z");
    for (let i = 0; i < installs.length; i++) {
      for (let j = i + 1; j < installs.length; j++) {
        const A = installs[i];
        const B = installs[j];
        const ta = ts(A.first_seen);
        const tb = ts(B.first_seen);
        if (!isFinite(ta) || !isFinite(tb)) continue;
        if (Math.abs(ta - tb) <= 3 * 60 * 1000) {
          const key = pairKey("installs", A.duolingo_user_id, B.duolingo_user_id);
          if (!ignored.has(key)) {
            out.push({
              kind: "installs",
              pairKey: key,
              label: "установки с интервалом меньше 3 минут",
              ids: [String(A.duolingo_user_id), String(B.duolingo_user_id)],
              labels: [A.username || String(A.duolingo_user_id), B.username || String(B.duolingo_user_id)],
            });
          }
        }
      }
    }
    // 3) взаимные связи — friend_scan и одна когорта лиги
    const scans = new Map();
    for (const inst of installs) {
      const scan = loadScan(inst.duolingo_user_id);
      const ids = (scan && scan.items ? scan.items : [])
        .map((x) => String((x && (x.userId != null ? x.userId : x.id)) || ""))
        .filter(Boolean);
      scans.set(String(inst.duolingo_user_id), ids);
    }
    for (let i = 0; i < installs.length; i++) {
      for (let j = i + 1; j < installs.length; j++) {
        const A = String(installs[i].duolingo_user_id);
        const B = String(installs[j].duolingo_user_id);
        const inA = (scans.get(A) || []).includes(B);
        const inB = (scans.get(B) || []).includes(A);
        let league = false;
        try {
          const snap = db.prepare("SELECT data FROM league_snapshot WHERE duolingo_user_id = ?").get(A);
          if (snap && String(snap.data || "").includes(B)) league = true;
        } catch {}
        if (inA || inB || league) {
          const key = pairKey("mutual", A, B);
          if (!ignored.has(key)) {
            out.push({
              kind: "mutual",
              pairKey: key,
              label: league ? "в одной лиге" : inA && inB ? "в подписках друг друга" : "в подписках",
              ids: [A, B],
              labels: [nameOf.get(A) || A, nameOf.get(B) || B],
            });
          }
        }
      }
    }
    json(res, 200, { suggestions: out });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/link-suggestion/ignore") {
    const body = await readBody(req);
    const key = body && typeof body.pairKey === "string" ? body.pairKey : "";
    if (!key) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    db.prepare("INSERT OR REPLACE INTO link_suggest_ignores (pair_key, created_at) VALUES (?, ?)").run(
      key,
      Date.now(),
    );
    json(res, 200, { ok: true });
    return;
  }

  json(res, 404, { error: "not_found" });
}

export function handleAdmin(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname.replace(/\/+$/, "") || "/";

  if (p === "/admin" && req.method === "GET") {
    // версия ?v= от mtime скриптов — иначе браузеры (Firefox) держат старый JS
    let html = readFileSync(path.join(PUBLIC_DIR, "admin.html"), "utf8");
    try {
      const v = String(statSync(path.join(PUBLIC_DIR, "admin.js")).mtimeMs);
      html = html.replace(/\?v=[^"]+/g, "?v=" + v);
    } catch {}
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
    });
    res.end(html);
    return;
  }
  if (p === "/admin/assets/admin.css" && req.method === "GET") {
    serveFile(res, "admin.css", "text/css; charset=utf-8");
    return;
  }
  if (p === "/admin/assets/admin.js" && req.method === "GET") {
    serveFile(res, "admin.js", "text/javascript; charset=utf-8");
    return;
  }
  if (p.startsWith("/admin/api")) {
    handleApi(req, res, url).catch(() => json(res, 500, { error: "internal" }));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
}
