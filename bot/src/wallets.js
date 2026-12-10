// ═════════════════════════════════════════════════════════════════════
// КОШЕЛЬКИ (wallets.js) — универсальный модуль для приёмных кошельков.
//
// Что делает:
//   • хранит кошельки (валюта, адрес, подпись) в своей таблице wallets;
//   • порядок вывода — sort_order (меняется кнопками ↑↓ или перетаскиванием);
//   • флаги, ГДЕ показывать каждый кошелёк: show_tg / show_script / show_ad_removal;
//   • добавление/правка/удаление;
//   • QR-код адреса (data:image/png) — если установлена зависимость "qrcode".
//
// Как перенести в другой проект:
//   1. скопировать этот файл рядом со своим db.js (лучше подключить свой доступ к БД);
//   2. заменить `import db from "./db.js"` на свой экспорт better-sqlite3-базы;
//   3. таблица создаётся сама при первом обращении (CREATE TABLE IF NOT EXISTS);
//   4. при желании вызвать ensureWalletsSeeded(seed) — разово вписать старые
//      кошельки (например, из .env) при пустой таблице;
//   5. готовые функции: listWallets / addWallet / updateWallet / deleteWallet /
//      moveWallet / reorderWallets / walletQr.
//
// Зависимости: better-sqlite3 (через db.js). Для QR — пакет "qrcode"
// (npm i qrcode); без него walletQr() вернёт null, остальное работает.
// ═════════════════════════════════════════════════════════════════════

import db from "./db.js";

/**
 * Показываемое имя валюты.
 * TON мигрирован в GRAM — оставлено для старых внешних данных.
 */
export function currencyDisplay(currency) {
  const c = String(currency || "").toUpperCase();
  return c === "TON" ? "GRAM" : c;
}

// таблица заводится сама — модуль можно переносить в другие проекты
try {
  db.exec(`CREATE TABLE IF NOT EXISTS wallets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    currency TEXT NOT NULL,
    address TEXT NOT NULL,
    label TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    show_tg INTEGER DEFAULT 1,
    show_script INTEGER DEFAULT 1,
    show_ad_removal INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  )`);
} catch {}
// миграция: заметка для админа (только в веб-админке)
try {
  db.exec(`ALTER TABLE wallets ADD COLUMN note TEXT DEFAULT ''`);
} catch {}

/** Разовая запись старых кошельков (например из .env), если таблица пуста. */
export function ensureWalletsSeeded(seed) {
  try {
    const n = db.prepare("SELECT COUNT(*) AS n FROM wallets").get().n;
    if (Number(n) > 0 || !seed) return false;
    const rows = [
      ["KAS", seed.kaspaAddress, "Kaspa"],
      ["GRAM", seed.tonAddress, "GRAM"],
      ["USDT", seed.usdtAddress, "USDT (TRC-20)"],
      ["BTC", seed.btcAddress, "Bitcoin"],
      ["TRX", seed.trxAddress, "TRON"],
    ].filter(([, addr]) => addr);
    let order = 0;
    for (const [currency, address, label] of rows) {
      db.prepare(
        "INSERT INTO wallets (currency, address, label, sort_order) VALUES (?, ?, ?, ?)",
      ).run(currency, address, label, ++order);
    }
    return rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Список кошельков по порядку вывода.
 * where: "tg" | "script" | "ad_removal" — только те, что разрешены в этом месте.
 */
export function listWallets(where) {
  try {
    let rows = db.prepare("SELECT * FROM wallets ORDER BY sort_order ASC, id ASC").all();
    if (where === "tg") rows = rows.filter((r) => Number(r.show_tg));
    if (where === "script") rows = rows.filter((r) => Number(r.show_script));
    if (where === "ad_removal") rows = rows.filter((r) => Number(r.show_ad_removal));
    return rows.map((r) => ({
      id: Number(r.id),
      currency: r.currency,
      address: r.address,
      label: r.label || "",
      note: r.note || "",
      sortOrder: Number(r.sort_order) || 0,
      showTg: !!Number(r.show_tg),
      showScript: !!Number(r.show_script),
      showAdRemoval: !!Number(r.show_ad_removal),
    }));
  } catch {
    return [];
  }
}

export function addWallet({ currency, address, label = "", note = "" }) {
  if (!currency || !address) return null;
  try {
    const max = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM wallets").get().m;
    const r = db
      .prepare("INSERT INTO wallets (currency, address, label, note, sort_order) VALUES (?, ?, ?, ?, ?)")
      .run(String(currency).toUpperCase(), String(address), label, note, Number(max) + 1);
    return Number(r.lastInsertRowid);
  } catch {
    return null;
  }
}

export function updateWallet(id, patch) {
  try {
    const w = db.prepare("SELECT * FROM wallets WHERE id = ?").get(Number(id));
    if (!w) return false;
    const next = {
      currency: patch.currency != null ? String(patch.currency).toUpperCase() : w.currency,
      address: patch.address != null ? String(patch.address) : w.address,
      label: patch.label != null ? String(patch.label) : w.label,
      note: patch.note != null ? String(patch.note) : w.note,
      show_tg: patch.showTg != null ? (patch.showTg ? 1 : 0) : w.show_tg,
      show_script: patch.showScript != null ? (patch.showScript ? 1 : 0) : w.show_script,
      show_ad_removal: patch.showAdRemoval != null ? (patch.showAdRemoval ? 1 : 0) : w.show_ad_removal,
    };
    db.prepare(
      "UPDATE wallets SET currency = ?, address = ?, label = ?, note = ?, show_tg = ?, show_script = ?, show_ad_removal = ? WHERE id = ?",
    ).run(next.currency, next.address, next.label, next.note, next.show_tg, next.show_script, next.show_ad_removal, Number(id));
    return true;
  } catch {
    return false;
  }
}

export function deleteWallet(id) {
  try {
    db.prepare("DELETE FROM wallets WHERE id = ?").run(Number(id));
    return true;
  } catch {
    return false;
  }
}

/** Шаг вверх/вниз в порядке вывода (обмен sort_order с соседом). */
export function moveWallet(id, dir) {
  try {
    const rows = db.prepare("SELECT id, sort_order FROM wallets ORDER BY sort_order ASC, id ASC").all();
    const i = rows.findIndex((r) => Number(r.id) === Number(id));
    const j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= rows.length) return false;
    db.prepare("UPDATE wallets SET sort_order = ? WHERE id = ?").run(rows[j].sort_order, rows[i].id);
    db.prepare("UPDATE wallets SET sort_order = ? WHERE id = ?").run(rows[i].sort_order, rows[j].id);
    return true;
  } catch {
    return false;
  }
}

/** Новый порядок после перетаскивания: массив id сверху вниз. */
export function reorderWallets(ids) {
  try {
    ids.forEach((id, i) => {
      db.prepare("UPDATE wallets SET sort_order = ? WHERE id = ?").run(i + 1, Number(id));
    });
    return true;
  } catch {
    return false;
  }
}

// ─── балансы ───
// Адреса внешних API; configureApis() зовётся один раз при старте проекта.
let apis = {
  kaspaApiUrl: "https://api.kaspa.org",
  // toncenter.com часто лежит (521) — основной источник tonapi.io
  tonApiUrl: "https://tonapi.io/v2",
  tronApiUrl: "https://api.trongrid.io",
  tronApiKey: "",
  btcApiUrl: "https://blockstream.info/api",
};
export function configureApis(cfg) {
  apis = { ...apis, ...(cfg || {}) };
}

const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

// base58 → hex-параметр для TronGrid (иначе visible:true ломает TRC-20 вызовы)
function tronAddressToParam(addr) {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const c of String(addr)) {
    const i = A.indexOf(c);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const hex = n.toString(16).padStart(50, "0");
  return hex.slice(2, 42).padStart(64, "0");
}

/** Баланс кошелька в единицах валюты (KAS/GRAM/USDT/BTC/ETH/TRX). */
export async function fetchBalance(currency, address) {
  const cur = String(currency || "").toUpperCase();
  try {
    if (cur === "KAS") {
      const res = await fetch(`${apis.kaspaApiUrl}/addresses/${address}/balance`);
      const d = await res.json();
      const b = parseInt(d.balance, 10);
      return Number.isFinite(b) ? b / 100000000 : null;
    }
    if (cur === "TON" || cur === "GRAM") {
      // tonapi.io: GET /v2/accounts/{address} → balance в нанотонах
      const res = await fetch(`${apis.tonApiUrl}/accounts/${encodeURIComponent(address)}`, {
        headers: { accept: "application/json" },
      });
      const d = await res.json();
      const b = Number(d && d.balance);
      return Number.isFinite(b) ? b / 1000000000 : null;
    }
    if (cur === "ETH") {
      // публичный JSON-RPC (без ключа)
      const res = await fetch("https://ethereum.publicnode.com", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] }),
      });
      const d = await res.json();
      const b = parseInt(d && d.result, 16);
      return Number.isFinite(b) ? b / 1e18 : null;
    }
    if (cur === "USDT") {
      const param = tronAddressToParam(address);
      if (!param) return null;
      const headers = { "Content-Type": "application/json" };
      if (apis.tronApiKey) headers["TRON-PRO-API-KEY"] = apis.tronApiKey;
      const res = await fetch(`${apis.tronApiUrl}/wallet/triggerconstantcontract`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          visible: true,
          owner_address: address,
          contract_address: USDT_TRC20_CONTRACT,
          function_selector: "balanceOf(address)",
          parameter: param,
        }),
      });
      const d = await res.json();
      const hex = d && d.constant_result && d.constant_result[0];
      return hex ? parseInt(hex, 16) / 1000000 : null;
    }
    if (cur === "BTC") {
      const res = await fetch(`${apis.btcApiUrl}/address/${address}`);
      const d = await res.json();
      const s = d && d.chain_stats;
      if (!s) return null;
      return (Number(s.funded_txo_sum) - Number(s.spent_txo_sum)) / 100000000;
    }
    if (cur === "TRX") {
      const headers = {};
      if (apis.tronApiKey) headers["TRON-PRO-API-KEY"] = apis.tronApiKey;
      const res = await fetch(`${apis.tronApiUrl}/v1/accounts/${address}`, { headers });
      const d = await res.json();
      const b = d && d.data && d.data[0] && d.data[0].balance;
      return Number.isFinite(Number(b)) ? Number(b) / 1000000 : null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Балансы всех кошельков (для админки). */
export async function fetchAllBalances() {
  const out = [];
  for (const w of listWallets()) {
    out.push({ currency: w.currency, address: w.address, label: w.label, balance: await fetchBalance(w.currency, w.address) });
  }
  return out;
}

// QR-код адреса (data:image/png;base64) — лениво, с кэшем по адресу.
let qrLib = null;
const qrCache = new Map();
export async function walletQr(address) {
  if (!address) return null;
  if (qrCache.has(address)) return qrCache.get(address);
  try {
    if (!qrLib) qrLib = (await import("qrcode")).default;
    const dataUrl = await qrLib.toDataURL(String(address), { margin: 1, width: 220 });
    qrCache.set(address, dataUrl);
    return dataUrl;
  } catch {
    // пакет qrcode не установлен — QR просто не показываем
    return null;
  }
}
