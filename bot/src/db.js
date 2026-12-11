import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, "..", "data.db");

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

// схема
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT UNIQUE,
    duolingo_username TEXT,
    tg_user_id INTEGER UNIQUE,
    tg_username TEXT,
    jwt_encrypted TEXT,
    linked_at TEXT DEFAULT (datetime('now')),
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS link_codes (
    code TEXT PRIMARY KEY,
    duolingo_user_id TEXT NOT NULL,
    jwt_encrypted TEXT,
    expires_at INTEGER NOT NULL,
    attempts INTEGER DEFAULT 0,
    used INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS backups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS user_stats (
    duolingo_user_id TEXT NOT NULL,
    date TEXT NOT NULL,
    xp INTEGER DEFAULT 0,
    streak INTEGER DEFAULT 0,
    total_xp INTEGER DEFAULT 0,
    PRIMARY KEY (duolingo_user_id, date)
  );

  CREATE TABLE IF NOT EXISTS banned_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tg_user_id INTEGER UNIQUE,
    tg_username TEXT,
    duolingo_user_id TEXT,
    duolingo_username TEXT,
    reason TEXT,
    banned_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS script_installs (
    duolingo_user_id TEXT PRIMARY KEY,
    username TEXT,
    version TEXT,
    first_seen TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS bug_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tg_user_id INTEGER NOT NULL,
    tg_username TEXT,
    duolingo_user_id TEXT,
    duolingo_username TEXT,
    message TEXT NOT NULL,
    status TEXT DEFAULT 'received',
    admin_reply TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS action_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    ids TEXT NOT NULL,
    name TEXT,
    ts INTEGER NOT NULL,
    delivered INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS friend_scan (
    duolingo_user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    scanned_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notify_prefs (
    tg_user_id INTEGER PRIMARY KEY,
    remind_practice INTEGER DEFAULT 1,
    league_overtake INTEGER DEFAULT 1,
    script_updates INTEGER DEFAULT 1,
    follow_changes INTEGER DEFAULT 1,
    digest INTEGER DEFAULT 1,
    last_reminder_date TEXT,
    last_digest_date TEXT
  );

  CREATE TABLE IF NOT EXISTS league_snapshot (
    duolingo_user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    scanned_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS friends_snapshot (
    duolingo_user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    scanned_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    user_id TEXT NOT NULL,
    username TEXT,
    name TEXT,
    ts INTEGER NOT NULL,
    delivered INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS xp_farm_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    duolingo_user_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    ts INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bot_kv (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_link_codes_expires ON link_codes(expires_at);
  CREATE INDEX IF NOT EXISTS idx_bug_reports_status ON bug_reports(status);
  CREATE INDEX IF NOT EXISTS idx_bug_reports_tg ON bug_reports(tg_user_id);
  CREATE INDEX IF NOT EXISTS idx_users_tg ON users(tg_user_id);
  CREATE INDEX IF NOT EXISTS idx_users_duo ON users(duolingo_user_id);
  CREATE INDEX IF NOT EXISTS idx_backups_user ON backups(duolingo_user_id);
`);

// миграция: добавляем jwt_encrypted если нет
try {
  db.exec(`ALTER TABLE users ADD COLUMN jwt_encrypted TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE link_codes ADD COLUMN jwt_encrypted TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE link_codes ADD COLUMN duolingo_username TEXT`);
} catch {}
// миграция: настройки скрипта для друзей (порог неактивности, исключения)
try {
  db.exec(`ALTER TABLE users ADD COLUMN inactive_days INTEGER DEFAULT 3`);
} catch {}
try {
  db.exec(`ALTER TABLE users ADD COLUMN exclude_list TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE users ADD COLUMN timezone TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE notify_prefs ADD COLUMN follow_changes INTEGER DEFAULT 1`);
} catch {}
try {
  db.exec(`ALTER TABLE notify_prefs ADD COLUMN digest INTEGER DEFAULT 1`);
} catch {}
try {
  db.exec(`ALTER TABLE notify_prefs ADD COLUMN last_digest_date TEXT`);
} catch {}
// миграция: версия скрипта в установках (статистика для админа)
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN version TEXT`);
} catch {}
// миграция: язык интерфейса пользователя (для рендера сообщений бота)
try {
  db.exec(`ALTER TABLE users ADD COLUMN lang TEXT`);
} catch {}
// миграция: источник установки скрипта (github / public) — статистика для админа
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN build TEXT`);
} catch {}
// миграция: журнал накрутки дней серии (для дайджеста)
try {
  db.exec(`CREATE TABLE IF NOT EXISTS streak_farm_log (duolingo_user_id TEXT, days INTEGER, ts INTEGER)`);
} catch {}
// миграция: функция «Не терять стрик» (автосохранение серии)
try {
  db.exec(`ALTER TABLE users ADD COLUMN streak_saver INTEGER DEFAULT 0`);
} catch {}
// миграция: автопрохождение Daily квеста (по образцу «Не терять стрик», дефолт выкл)
try {
  db.exec(`ALTER TABLE users ADD COLUMN auto_daily_quest INTEGER DEFAULT 0`);
} catch {}
// миграция: веб-админка — пометка «сомнительный» и заметка админа по установкам
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN suspicious INTEGER DEFAULT 0`);
} catch {}
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN note TEXT`);
} catch {}
// миграция: аналитика — снимок настроек скрипта и время последней активности
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN last_seen TEXT`);
} catch {}
try {
  db.exec(`ALTER TABLE script_installs ADD COLUMN settings_json TEXT`);
} catch {}
// миграция: TON переименован в GRAM (ton.org); код валюты в БД — GRAM
try {
  db.exec(`UPDATE wallets SET currency = 'GRAM' WHERE currency = 'TON'`);
} catch {}
try {
  db.exec(`UPDATE ad_prices SET currency = 'GRAM' WHERE currency = 'TON'`);
} catch {}
try {
  db.exec(`UPDATE donations SET currency = 'GRAM' WHERE currency = 'TON'`);
} catch {}
// миграция: веб-админка — сессии входа (httpOnly cookie) и одноразовые коды
try {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    created_at INTEGER,
    expires_at INTEGER,
    revoked INTEGER DEFAULT 0
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS admin_codes (
    code_hash TEXT PRIMARY KEY,
    created_at INTEGER,
    expires_at INTEGER,
    used INTEGER DEFAULT 0
  )`);
} catch {}
try {
  db.exec(`ALTER TABLE admin_codes ADD COLUMN purpose TEXT`);
} catch {}
// миграция: «Связи» — группы-метки (участник может быть в нескольких группах)
try {
  db.exec(`CREATE TABLE IF NOT EXISTS link_groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    is_private INTEGER DEFAULT 0,
    created_by TEXT,
    created_at INTEGER,
    renamed_by TEXT,
    renamed_at INTEGER
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS link_group_members (
    group_id INTEGER NOT NULL,
    duolingo_user_id TEXT NOT NULL,
    added_at INTEGER,
    PRIMARY KEY (group_id, duolingo_user_id)
  )`);
} catch {}
// миграция: отклонённые подсказки связей
try {
  db.exec(`CREATE TABLE IF NOT EXISTS link_suggest_ignores (
    pair_key TEXT PRIMARY KEY,
    created_at INTEGER
  )`);
} catch {}
// миграция: бан по duolingo-профилю (работает и без тг-привязки)
try {
  db.exec(`CREATE TABLE IF NOT EXISTS banned_duo (
    duolingo_user_id TEXT PRIMARY KEY,
    reason TEXT,
    banned_at TEXT DEFAULT (datetime('now'))
  )`);
} catch {}

export default db;
