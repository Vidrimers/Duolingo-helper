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
import { readFileSync, existsSync } from "fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import db from "./db.js";
import { config } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней
const CODE_TTL_MS = 5 * 60 * 1000; // 5 минут
const LOGIN_WINDOW_MS = 10 * 60 * 1000; // окно rate-limit
const LOGIN_MAX_ATTEMPTS = 5; // попыток на окно
const BODY_LIMIT = 1024 * 1024;
const COOKIE_NAME = "dh_admin";

const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");

let botRef = null;
export function initAdmin(bot) {
  botRef = bot;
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

export function createLoginCode() {
  const code = randomBytes(18).toString("base64url");
  const now = Date.now();
  // старые коды вычищаем, чтобы таблица не росла
  try {
    db.prepare("DELETE FROM admin_codes WHERE expires_at < ?").run(now);
  } catch {}
  db.prepare(
    "INSERT INTO admin_codes (code_hash, created_at, expires_at, used) VALUES (?, ?, ?, 0)",
  ).run(sha256(code), now, now + CODE_TTL_MS);
  return code;
}

function consumeLoginCode(code) {
  if (!code || typeof code !== "string") return false;
  try {
    const row = db.prepare("SELECT * FROM admin_codes WHERE code_hash = ?").get(sha256(code));
    if (!row) return false;
    if (Number(row.used)) return false;
    if (Number(row.expires_at) < Date.now()) return false;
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
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
  res.end(readFileSync(p));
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
    if (tab === "banned") where.push("b.tg_user_id IS NOT NULL");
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
      " LEFT JOIN banned_users b ON b.tg_user_id = u.tg_user_id";
    const total = db
      .prepare("SELECT COUNT(DISTINCT si.duolingo_user_id) AS n" + base + " " + whereSql)
      .get(...args).n;
    const rows = db
      .prepare(
        "SELECT si.duolingo_user_id, si.username, si.version, si.build, si.first_seen, si.suspicious, si.note," +
          " u.tg_user_id, u.tg_username, b.banned_at" +
          base +
          " " +
          whereSql +
          " GROUP BY si.duolingo_user_id" +
          " ORDER BY si.first_seen DESC LIMIT ? OFFSET ?",
      )
      .all(...args, limit, (page - 1) * limit);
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
        banned: !!r.banned_at,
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
          " u.tg_user_id, u.tg_username, b.banned_at" +
          " FROM script_installs si" +
          " LEFT JOIN users u ON u.duolingo_user_id = si.duolingo_user_id" +
          " LEFT JOIN banned_users b ON b.tg_user_id = u.tg_user_id" +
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
      banned: !!r.banned_at,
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
    if (!tgId || isNaN(tgId)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    if (tgId === config.adminTgId) {
      json(res, 400, { error: "cannot_ban_admin" });
      return;
    }
    const targetUser = db.prepare("SELECT * FROM users WHERE tg_user_id = ?").get(tgId);
    if (targetUser) {
      db.prepare(
        `INSERT OR IGNORE INTO banned_users (tg_user_id, tg_username, duolingo_user_id, duolingo_username, reason)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        tgId,
        targetUser.tg_username || "",
        targetUser.duolingo_user_id || "",
        targetUser.duolingo_username || "",
        "",
      );
    } else {
      db.prepare("INSERT OR IGNORE INTO banned_users (tg_user_id) VALUES (?)").run(tgId);
    }
    json(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/admin/api/user/unban") {
    const body = await readBody(req);
    const tgId = body ? parseInt(body.tgUserId, 10) : NaN;
    if (!tgId || isNaN(tgId)) {
      json(res, 400, { error: "bad_request" });
      return;
    }
    db.prepare("DELETE FROM banned_users WHERE tg_user_id = ?").run(tgId);
    json(res, 200, { ok: true });
    return;
  }

  json(res, 404, { error: "not_found" });
}

export function handleAdmin(req, res) {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname.replace(/\/+$/, "") || "/";

  if (p === "/admin" && req.method === "GET") {
    serveFile(res, "admin.html", "text/html; charset=utf-8");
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
