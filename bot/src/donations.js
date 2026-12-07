// ═════════════════════════════════════════════════════════════════════
// ДОНАТЫ (donations.js) — журнал пожертвований и детект входящих платежей.
//
// Что делает:
//   • хранит донаты в таблице donations (кто, сколько, валюта, тип, статус);
//   • тип: 'donate' — обычный донат, 'ad-removal' — оплата отключения рекламы;
//   • статус: 'pending' → 'confirmed' | 'rejected' (подтверждает админ);
//   • детект входящих платежей: сравнивает балансы кошельков со снапшотами,
//     рост баланса = «пришёл платёж» → запись pending + колбэк админу в тг;
//   • колбэк onDonationConfirmed — внешний код применяет следствия
//     (например, отключает рекламу пользователю).
//
// Как перенести в другой проект:
//   1. скопировать файл рядом с wallets.js (нужны его listWallets/fetchBalance);
//   2. подключить свой db.js (таблица создаётся сама);
//   3. звать detectIncoming() по таймеру — например, раз в 10 минут;
//   4. подписаться на события:
//        onPaymentDetected((d) => ...)      — «похоже, пришёл платёж»;
//        onDonationConfirmed((d) => ...)    — «админ подтвердил».
//
// Зависимости: wallets.js (балансы и список кошельков), db.js.
// ═════════════════════════════════════════════════════════════════════

import db from "./db.js";
import { listWallets, fetchBalance } from "./wallets.js";

// таблицы заводятся сами — модуль переносимый
try {
  db.exec(`CREATE TABLE IF NOT EXISTS donations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT DEFAULT 'manual',
    kind TEXT DEFAULT 'donate',
    currency TEXT,
    amount REAL,
    wallet_address TEXT,
    tx_ref TEXT,
    duolingo_user_id TEXT,
    note TEXT,
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now')),
    confirmed_at TEXT
  )`);
} catch {}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS wallet_balance_snapshots (
    currency TEXT,
    address TEXT,
    balance REAL,
    checked_at INTEGER,
    PRIMARY KEY (currency, address)
  )`);
} catch {}

const confirmedHandlers = [];
const detectedHandlers = [];

/** Админ подтвердил донат — внешний код применяет следствия. */
export function onDonationConfirmed(fn) {
  confirmedHandlers.push(fn);
}

/** Замечен входящий платёж (пока статус pending). */
export function onPaymentDetected(fn) {
  detectedHandlers.push(fn);
}

export function addDonation({ kind = "donate", currency, amount, walletAddress = "", txRef = "", duolingoUserId = "", note = "", source = "manual" }) {
  try {
    const r = db
      .prepare(
        "INSERT INTO donations (source, kind, currency, amount, wallet_address, tx_ref, duolingo_user_id, note, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')",
      )
      .run(source, kind, String(currency || "").toUpperCase(), Number(amount) || 0, walletAddress, txRef, duolingoUserId, note);
    return Number(r.lastInsertRowid);
  } catch {
    return null;
  }
}

function rowToDto(r) {
  return {
    id: Number(r.id),
    source: r.source,
    kind: r.kind,
    currency: r.currency,
    amount: Number(r.amount) || 0,
    walletAddress: r.wallet_address || "",
    txRef: r.tx_ref || "",
    duolingoUserId: r.duolingo_user_id || "",
    note: r.note || "",
    status: r.status,
    createdAt: r.created_at || "",
    confirmedAt: r.confirmed_at || "",
  };
}

export function getDonation(id) {
  try {
    const r = db.prepare("SELECT * FROM donations WHERE id = ?").get(Number(id));
    return r ? rowToDto(r) : null;
  } catch {
    return null;
  }
}

export function listDonations({ kind, status, source, limit = 20, offset = 0 } = {}) {
  try {
    const where = [];
    const args = [];
    if (kind) {
      where.push("kind = ?");
      args.push(kind);
    }
    if (status) {
      where.push("status = ?");
      args.push(status);
    }
    if (source) {
      where.push("source = ?");
      args.push(source);
    }
    const whereSql = where.length ? "WHERE " + where.join(" AND ") : "";
    const total = db.prepare("SELECT COUNT(*) AS n FROM donations " + whereSql).get(...args).n;
    const rows = db
      .prepare("SELECT * FROM donations " + whereSql + " ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?")
      .all(...args, limit, offset);
    return { rows: rows.map(rowToDto), total };
  } catch {
    return { rows: [], total: 0 };
  }
}

export function confirmDonation(id) {
  try {
    const r = db.prepare("SELECT * FROM donations WHERE id = ?").get(Number(id));
    if (!r) return null;
    db.prepare("UPDATE donations SET status = 'confirmed', confirmed_at = datetime('now') WHERE id = ?").run(Number(id));
    const dto = rowToDto({ ...r, status: "confirmed", confirmed_at: new Date().toISOString() });
    for (const fn of confirmedHandlers) {
      try {
        fn(dto);
      } catch {}
    }
    return dto;
  } catch {
    return null;
  }
}

export function rejectDonation(id) {
  try {
    db.prepare("UPDATE donations SET status = 'rejected' WHERE id = ?").run(Number(id));
    return getDonation(id);
  } catch {
    return null;
  }
}

/**
 * Детект входящих платежей: сравнение балансов кошельков со снапшотами.
 * fetchBal(currency, address) — подменяемо для тестов; по умолчанию — fetchBalance.
 * Возвращает список новых pending-донатов.
 */
export async function detectIncoming(fetchBal = fetchBalance) {
  const found = [];
  for (const w of listWallets()) {
    try {
      const bal = await fetchBal(w.currency, w.address);
      if (bal == null) continue;
      const prev = db
        .prepare("SELECT balance FROM wallet_balance_snapshots WHERE currency = ? AND address = ?")
        .get(w.currency, w.address);
      db.prepare(
        "INSERT OR REPLACE INTO wallet_balance_snapshots (currency, address, balance, checked_at) VALUES (?, ?, ?, ?)",
      ).run(w.currency, w.address, bal, Date.now());
      if (prev && Number.isFinite(Number(prev.balance)) && bal > Number(prev.balance)) {
        const delta = bal - Number(prev.balance);
        const id = addDonation({
          kind: "donate",
          currency: w.currency,
          amount: delta,
          walletAddress: w.address,
          source: "payment-detect",
        });
        const dto = id ? getDonation(id) : null;
        if (dto) {
          found.push(dto);
          for (const fn of detectedHandlers) {
            try {
              fn(dto);
            } catch {}
          }
        }
      }
    } catch {}
  }
  return found;
}
