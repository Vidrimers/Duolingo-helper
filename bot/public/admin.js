// Админка: вход по одноразовому коду, дальше всё через /admin/api/*.
// Идентичности в клиенте нет — права проверяет только сервер.
"use strict";

const $ = (sel) => document.querySelector(sel);
const state = { sec: "users", tab: "all", page: 1, q: "", bugStatus: "received", sort: {}, adsTab: "creatives", analyticsBase: "all" };

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (res.status === 401) return { unauthorized: true };
  try {
    return await res.json();
  } catch {
    return { error: "bad_response" };
  }
}

const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const fmtDate = (s) => (s ? String(s).replace("T", " ").slice(0, 16) : "—");
// имена валют приходят с сервера как есть
const curDisp = (c) => String(c || "");
const fmtPrice = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Number(n.toPrecision(6)) : v;
};
const fmtBal = (v, cur) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 6 }) + " " + cur;

function show(view) {
  $("#login").classList.toggle("hidden", view !== "login");
  $("#app").classList.toggle("hidden", view !== "app");
}

function setMsg(text, isError) {
  const el = $("#login-msg");
  el.textContent = text || "";
  el.className = "msg" + (isError ? " error" : "");
}

function content() {
  return $("#content");
}

function render() {
  $("#tabs").style.display = state.sec === "users" ? "" : "none";
  if (state.sec === "users") return state.tab === "links" ? renderLinks() : renderUsers();
  if (state.sec === "stats") return renderStats();
  if (state.sec === "analytics") return renderAnalytics();
  if (state.sec === "bans") return renderBans();
  if (state.sec === "bugs") return renderBugs();
  if (state.sec === "balance") return renderBalances();
  if (state.sec === "wallets") return renderWallets();
  if (state.sec === "ads") return renderAds();
  if (state.sec === "cleanup") return renderCleanup();
  content().innerHTML = '<p class="muted">Раздел «Логи» — в разработке (как и в тг-панели).</p>';
}

function pager(total, limit, page, onAttr) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return `<div class="pager">
    <button class="mini" data-${onAttr}="${page - 1}" ${page <= 1 ? "disabled" : ""} title="Назад">←</button>
    <span>${page} / ${pages}</span>
    <button class="mini" data-${onAttr}="${page + 1}" ${page >= pages ? "disabled" : ""} title="Вперёд">→</button>
  </div>`;
}

// ─────────────────────── сортировка ───────────────────────

function sortArrow(table, key) {
  const s = state.sort[table] || {};
  if (s.col !== key) return "";
  return s.dir === "asc" ? " ↑" : " ↓";
}

function th(table, label, key) {
  return `<th class="sortable" data-table="${table}" data-sort="${key}" title="Сортировать">${label}${sortArrow(table, key)}</th>`;
}

function onSortClick(el) {
  const table = el.dataset.table;
  const col = el.dataset.sort;
  const cur = state.sort[table] || {};
  const dir = cur.col === col && cur.dir === "desc" ? "asc" : "desc";
  state.sort[table] = { col, dir };
  api("/admin/api/prefs/sort", { method: "POST", body: JSON.stringify({ table, col, dir }) });
  state.page = 1;
  if (table === "users") fillUsers();
  else if (table === "bans") renderBans();
  else if (table === "bugs") renderBugs();
}

// ─────────────────────── пользователи ───────────────────────

function userRowHtml(r) {
  const banCls = r.banned ? " banned" : "";
  const name = r.username
    ? `<a class="lnk${banCls}" href="https://www.duolingo.com/profile/${encodeURIComponent(r.username)}" target="_blank" rel="noopener">${esc(r.username)}</a>`
    : '<span class="muted">—</span>';
  const marks =
    (r.suspicious ? '<span class="mark sus" title="Сомнительный">⚠</span>' : "") +
    (r.banned ? '<span class="mark ban" title="Забанен">🚫</span>' : "");
  const tgName = r.tgUsername
    ? `<a class="lnk${banCls}" href="https://t.me/${encodeURIComponent(r.tgUsername)}" target="_blank" rel="noopener">@${esc(r.tgUsername)}</a>`
    : (r.tgUserId ? `<span class="${banCls.trim()}">${esc(r.tgUserId)}</span>` : "");
  const tg = r.tgUserId
    ? `<div title="id ${esc(r.tgUserId)}${r.hasJwt ? " · JWT есть" : " · JWT нет"}">${tgName}</div><div class="sub">${esc(fmtDate(r.linkedAt))}</div>`
    : '<span class="muted">—</span>';
  return `<tr>
    <td class="c-user">${name}<div class="sub">${esc(r.duolingoUserId)}</div></td>
    <td>${tg}</td>
    <td>${esc(r.version) || '<span class="muted">—</span>'}</td>
    <td>${esc(r.build) || '<span class="muted">—</span>'}</td>
    <td class="nowrap">${esc(fmtDate(r.firstSeen))}</td>
    <td class="c-marks">${marks || '<span class="muted">·</span>'}</td>
    <td class="c-note" title="${esc(r.note)}">${esc(r.note) || '<span class="muted">—</span>'}</td>
    <td class="c-act">
      <button class="mini" data-act="links" data-id="${esc(r.duolingoUserId)}" title="Связи — группы">🔗</button>
      <button class="mini" data-act="edit" data-id="${esc(r.duolingoUserId)}" title="Редактировать">✏️</button>
      ${r.banned
        ? `<button class="mini btn-unban" data-act="unban" data-tg="${esc(r.tgUserId)}" data-uid="${esc(r.duolingoUserId)}" title="Разбанить (тг + профиль)">✅</button>`
        : `<button class="mini btn-ban" data-act="ban" data-tg="${esc(r.tgUserId)}" data-uid="${esc(r.duolingoUserId)}" title="Забанить (тг + профиль)">🚫</button>`}
    </td>
  </tr>`;
}

async function renderUsers() {
  const c = content();
  c.innerHTML = `
    <div class="toolbar">
      <div class="search-wrap">
        <input id="q" type="search" placeholder="Поиск: ник, id, tg, заметка" value="${esc(state.q)}" autocomplete="off">
        <button id="q-clear" class="search-clear${state.q ? "" : " hidden"}" title="Очистить поиск">✕</button>
      </div>
      <span class="muted" id="users-count">…</span>
    </div>
    <table class="grid">
      <thead><tr>
        ${th("users", "Пользователь", "user")}${th("users", "Тг", "tg")}${th("users", "Версия", "version")}${th("users", "Сборка", "build")}
        ${th("users", "Первый вход", "firstSeen")}<th></th>${th("users", "Заметка", "note")}<th></th>
      </tr></thead>
      <tbody id="users-body"><tr><td colspan="8" class="muted center">Загрузка…</td></tr></tbody>
    </table>
    <div id="users-pager"></div>`;

  let timer = null;
  const qEl = $("#q");
  qEl.addEventListener("input", () => {
    $("#q-clear").classList.toggle("hidden", !qEl.value);
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.q = qEl.value.trim();
      state.page = 1;
      fillUsers();
    }, 300);
  });
  qEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      clearTimeout(timer);
      state.q = qEl.value.trim();
      state.page = 1;
      fillUsers();
    }
  });
  $("#q-clear").addEventListener("click", () => {
    qEl.value = "";
    $("#q-clear").classList.add("hidden");
    state.q = "";
    state.page = 1;
    fillUsers();
    qEl.focus();
  });
  fillUsers();
}

async function fillUsers() {
  const qs = new URLSearchParams({ tab: state.tab, page: String(state.page), q: state.q });
  const s = state.sort.users || {};
  qs.set("sort", s.col || "firstSeen");
  qs.set("dir", s.dir === "asc" ? "asc" : "desc");
  const d = await api("/admin/api/users?" + qs.toString());
  if (d.unauthorized) return show("login");
  const body = $("#users-body");
  if (!body) return;
  if (d.error) {
    body.innerHTML = '<tr><td colspan="8" class="msg error">Ошибка загрузки</td></tr>';
    return;
  }
  body.innerHTML = d.rows.length
    ? d.rows.map(userRowHtml).join("")
    : '<tr><td colspan="8" class="muted center">Пусто</td></tr>';
  const cnt = $("#users-count");
  if (cnt) cnt.textContent = "Всего: " + d.total;
  const pg = $("#users-pager");
  if (pg) {
    pg.innerHTML = pager(d.total, d.limit, d.page, "page");
    pg.querySelectorAll("[data-page]").forEach((b) =>
      b.addEventListener("click", () => {
        const p = Number(b.dataset.page);
        if (p >= 1) {
          state.page = p;
          fillUsers();
        }
      }),
    );
  }
  body.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => onRowAction(b.dataset)));
}

function onRowAction(ds) {
  if (ds.act === "edit") {
    openEdit(ds.id);
  } else if (ds.act === "links") {
    openLinksForUser(ds.id);
  } else if (ds.act === "ban") {
    if (!confirm("Забанить пользователя " + (ds.uid || ds.tg) + "?\nЗакроет тг-бота и скрипт (профиль Duolingo).")) return;
    api("/admin/api/user/ban", { method: "POST", body: JSON.stringify({ tgUserId: ds.tg || undefined, duolingoUserId: ds.uid }) }).then(renderUsers);
  } else if (ds.act === "unban") {
    api("/admin/api/user/unban", { method: "POST", body: JSON.stringify({ tgUserId: ds.tg || undefined, duolingoUserId: ds.uid }) }).then(renderUsers);
  }
}

function modal(html) {
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(ov);
  ov.addEventListener("click", (e) => {
    if (e.target === ov) ov.remove();
  });
  return ov;
}

async function openEdit(id) {
  const r = await api("/admin/api/user?id=" + encodeURIComponent(id));
  if (r.unauthorized) return show("login");
  if (r.error) {
    alert("Не удалось загрузить пользователя: " + r.error);
    return;
  }
  const ov = modal(`
    <h2>Пользователь</h2>
    <div class="muted mono">${esc(r.duolingoUserId)}</div>
    ${r.tgUserId ? `<div class="muted">Тг: ${r.tgUsername ? `<a class="lnk" href="https://t.me/${encodeURIComponent(r.tgUsername)}" target="_blank" rel="noopener">@${esc(r.tgUsername)}</a>` : esc(r.tgUserId)} · привязка ${esc(fmtDate(r.linkedAt))} · ${r.hasJwt ? "JWT есть" : "JWT нет"}</div>` : '<div class="muted">Тг не привязан</div>'}
    <label>Username (ссылка на профиль)<input id="m-username" value="${esc(r.username)}" placeholder="duolingo username"></label>
    <label>Заметка админа<textarea id="m-note" rows="3" placeholder="Например: похож на второй аккаунт">${esc(r.note)}</textarea></label>
    <label class="row"><input id="m-sus" type="checkbox" ${r.suspicious ? "checked" : ""}> Сомнительный</label>
    <div class="modal-act">
      <button id="m-cancel">Отмена</button>
      <button id="m-save" class="primary">Сохранить</button>
    </div>
    <div id="m-msg" class="msg"></div>`);
  $("#m-cancel").addEventListener("click", () => ov.remove());
  $("#m-save").addEventListener("click", async () => {
    const payload = {
      duolingoUserId: r.duolingoUserId,
      username: $("#m-username").value.trim(),
      note: $("#m-note").value.trim(),
      suspicious: $("#m-sus").checked,
    };
    const res = await api("/admin/api/user/update", { method: "POST", body: JSON.stringify(payload) });
    if (res.unauthorized || res.error) {
      $("#m-msg").className = "msg error";
      $("#m-msg").textContent = "Не сохранено: " + (res.error || "нет доступа");
      return;
    }
    ov.remove();
    renderUsers();
  });
}

// ─────────────────────── статистика ───────────────────────

async function renderStats() {
  const c = content();
  c.innerHTML = '<p class="muted">Загрузка…</p>';
  const d = await api("/admin/api/stats");
  if (d.unauthorized) return show("login");
  if (d.error) {
    c.innerHTML = '<p class="msg error">Ошибка загрузки</p>';
    return;
  }
  const versions = d.versions
    .slice()
    .sort((a, b) => (a.version < b.version ? 1 : -1))
    .map((v) => {
      const bl = Object.entries(v.builds).map(([b, n]) => `${esc(b)}: ${n}`).join(", ");
      return `<tr><td>${esc(v.version)}</td><td>${v.n}</td><td class="muted">${bl}</td></tr>`;
    })
    .join("");
  c.innerHTML = `
    <div class="cards">
      <div class="card"><div class="card-n">${d.userCount}</div><div class="card-l">Привязок Telegram</div></div>
      <div class="card"><div class="card-n">${d.installCount}</div><div class="card-l">Установок скрипта</div></div>
      <div class="card"><div class="card-n">${d.backupCount}</div><div class="card-l">Бэкапов</div></div>
      <div class="card"><div class="card-n">${d.codeCount}</div><div class="card-l">Активных кодов</div></div>
      <div class="card"><div class="card-n">${d.banCount}</div><div class="card-l">Забанено</div></div>
      <div class="card"><div class="card-n">${d.susCount}</div><div class="card-l">Сомнительных</div></div>
    </div>
    <h3 class="sec-h">Версии скрипта</h3>
    <table class="grid">
      <thead><tr><th>Версия</th><th>Пользователей</th><th>Источники сборки</th></tr></thead>
      <tbody>${versions || '<tr><td colspan="3" class="muted center">Нет данных</td></tr>'}${
        d.unknownN ? `<tr><td class="muted">без версии</td><td>${d.unknownN}</td><td></td></tr>` : ""
      }</tbody>
    </table>`;
}

// ─────────────────────── бан-лист ───────────────────────

async function renderBans() {
  const c = content();
  c.innerHTML = '<p class="muted">Загрузка…</p>';
  const s = state.sort.bans || {};
  const d = await api("/admin/api/bans?page=" + state.page + "&sort=" + encodeURIComponent(s.col || "bannedAt") + "&dir=" + (s.dir === "asc" ? "asc" : "desc"));
  if (d.unauthorized) return show("login");
  const rows = d.rows.length
    ? d.rows
        .map(
          (r) => `<tr>
        <td class="c-user">${r.tgUsername ? `<a class="lnk banned" href="https://t.me/${encodeURIComponent(r.tgUsername)}" target="_blank" rel="noopener">@${esc(r.tgUsername)}</a>` : (r.tgUserId ? `<span class="banned">${esc(r.tgUserId)}</span>` : '<span class="muted">без тг</span>')}<div class="sub">${esc(r.tgUserId) || ""}</div></td>
        <td>${r.duolingoUsername ? `<a class="lnk banned" href="https://www.duolingo.com/profile/${encodeURIComponent(r.duolingoUsername)}" target="_blank" rel="noopener">${esc(r.duolingoUsername)}</a>` : (r.duolingoUserId ? `<span class="banned">${esc(r.duolingoUserId)}</span>` : '<span class="muted">—</span>')}<div class="sub">${esc(r.duolingoUserId) || ""}</div></td>
        <td class="nowrap">${esc(fmtDate(r.bannedAt))}</td>
        <td class="c-act"><button class="mini" data-act="unban" data-tg="${esc(r.tgUserId)}" data-uid="${esc(r.duolingoUserId)}" title="Разбанить (тг + профиль)">✅ Разбанить</button></td>
      </tr>`,
        )
        .join("")
    : '<tr><td colspan="4" class="muted center">Бан-лист пуст</td></tr>';
  c.innerHTML = `
    <table class="grid">
      <thead><tr>${th("bans", "Тг", "tg")}${th("bans", "Duolingo", "duo")}${th("bans", "Когда", "bannedAt")}<th></th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${pager(d.total, d.limit, d.page, "page")}`;
  c.querySelectorAll("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      const p = Number(b.dataset.page);
      if (p >= 1) {
        state.page = p;
        renderBans();
      }
    }),
  );
  c.querySelectorAll("[data-act=unban]").forEach((b) =>
    b.addEventListener("click", () => {
      if (!confirm("Разбанить " + (b.dataset.uid || b.dataset.tg) + "? (тг + профиль)")) return;
      api("/admin/api/user/unban", {
        method: "POST",
        body: JSON.stringify({ tgUserId: b.dataset.tg || undefined, duolingoUserId: b.dataset.uid }),
      }).then(renderBans);
    }),
  );
}

// ─────────────────────── багрепорты ───────────────────────

const BUG_LABELS = { received: "📥 Полученные", in_progress: "🔄 В работе", completed: "✅ Выполненные", rejected: "❌ Отклонённые" };

async function renderBugs() {
  const c = content();
  c.innerHTML = '<p class="muted">Загрузка…</p>';
  const s = state.sort.bugs || {};
  const d = await api("/admin/api/bugs?status=" + state.bugStatus + "&page=" + state.page + "&sort=" + encodeURIComponent(s.col || "updatedAt") + "&dir=" + (s.dir === "asc" ? "asc" : "desc"));
  if (d.unauthorized) return show("login");
  const filters = Object.keys(BUG_LABELS)
    .map(
      (s) =>
        `<button class="chip ${s === state.bugStatus ? "active" : ""}" data-bug-status="${s}">${BUG_LABELS[s]}</button>`,
    )
    .join("");
  const rows = d.rows.length
    ? d.rows
        .map((r) => {
          const msg = r.message.length > 160 ? r.message.slice(0, 160) + "…" : r.message;
          let acts = "";
          if (r.status === "received") {
            acts = `<button class="mini" data-bug="accept" data-id="${r.id}">✅ Принять</button>
                    <button class="mini" data-bug="reject" data-id="${r.id}">❌ Отклонить</button>`;
          } else if (r.status === "in_progress") {
            acts = `<button class="mini" data-bug="complete" data-id="${r.id}">✅ Выполнено</button>
                    <button class="mini" data-bug="reply" data-id="${r.id}">💬 Ответить</button>`;
          }
          return `<div class="bug">
            <div class="bug-h"><b>#${r.id}</b> · ${r.tgUsername ? `<a class="lnk${r.banned ? " banned" : ""}" href="https://t.me/${encodeURIComponent(r.tgUsername)}" target="_blank" rel="noopener">@${esc(r.tgUsername)}</a>` : (r.banned ? `<span class="banned">${esc(r.tgUserId)}</span>` : esc(r.tgUserId))} · ${esc(fmtDate(r.createdAt))}</div>
            <div>${esc(msg)}</div>
            ${r.adminReply ? `<div class="muted">💬 ${esc(r.adminReply)}</div>` : ""}
            <div class="bug-act">${acts}</div>
          </div>`;
        })
        .join("")
    : '<p class="muted center">Нет записей.</p>';
  const sortChip = (label, key) => {
    const ss = state.sort.bugs || {};
    return `<button class="chip sortable" data-table="bugs" data-sort="${key}">${label}${sortArrow("bugs", key)}</button>`;
  };
  c.innerHTML = `<div class="toolbar">${filters}<span class="muted">Сорт:</span>${sortChip("№", "id")}${sortChip("Автор", "tg")}${sortChip("Дата", "createdAt")}<span class="muted">Всего: ${d.total}</span></div>${rows}${pager(d.total, d.limit, d.page, "page")}`;
  c.querySelectorAll("[data-bug-status]").forEach((b) =>
    b.addEventListener("click", () => {
      state.bugStatus = b.dataset.bugStatus;
      state.page = 1;
      renderBugs();
    }),
  );
  c.querySelectorAll("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      const p = Number(b.dataset.page);
      if (p >= 1) {
        state.page = p;
        renderBugs();
      }
    }),
  );
  c.querySelectorAll("[data-bug]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      const act = b.dataset.bug;
      if (act === "reply") {
        const ov = modal(`
          <h2>Ответ на багрепорт #${esc(id)}</h2>
          <label>Текст ответа пользователю<textarea id="r-text" rows="4"></textarea></label>
          <div class="modal-act">
            <button id="r-cancel">Отмена</button>
            <button id="r-send" class="primary">Отправить</button>
          </div>`);
        $("#r-cancel").addEventListener("click", () => ov.remove());
        $("#r-send").addEventListener("click", async () => {
          const reply = $("#r-text").value.trim();
          if (!reply) return;
          await api("/admin/api/bug/reply", { method: "POST", body: JSON.stringify({ id: Number(id), reply }) });
          ov.remove();
          renderBugs();
        });
        return;
      }
      await api("/admin/api/bug/action", { method: "POST", body: JSON.stringify({ id: Number(id), action: act }) });
      renderBugs();
    }),
  );
}

// ─────────────────────── баланс ───────────────────────

async function renderBalances() {
  const c = content();
  c.innerHTML = '<p class="muted">Получаю балансы…</p>';
  const d = await api("/admin/api/balances");
  if (d.unauthorized) return show("login");
  if (d.error) {
    c.innerHTML = '<p class="msg error">Ошибка получения балансов. Попробуйте позже.</p>';
    return;
  }
  // список кошельков из БД: [{currency, address, label, balance}]
  const list = Array.isArray(d.balances) ? d.balances : [];
  const rows = list.map((w) => [
    `<b>${esc(curDisp(w.currency))}</b>${w.label ? " · " + esc(w.label) : ""}<div class="sub mono" title="${esc(w.address)}">${esc(w.address)}</div>`,
    w.balance == null ? "—" : fmtBal(w.balance, curDisp(w.currency)),
  ]);
  c.innerHTML = `
    <div class="wallets-head">
      <p class="muted">Балансы по всем кошелькам из базы.</p>
      <button id="bal-refresh" class="primary">🔄 Обновить</button>
    </div>
    ${rows.length
      ? `<table class="grid"><tbody>${rows.map(([n, v]) => `<tr><td>${n}</td><td><b>${v}</b></td></tr>`).join("")}</tbody></table>`
      : '<p class="muted">Кошельки не настроены.</p>'}`;
  const btn = $("#bal-refresh");
  if (btn) btn.addEventListener("click", () => renderBalances());
}

// ─────────────────────── кошельки ───────────────────────

function walletRowHtml(w, i, total) {
  return `<tr data-id="${w.id}" draggable="true" class="wallet-row">
    <td class="c-act">
      <button class="mini" data-wact="up" data-id="${w.id}" title="Выше" ${i === 0 ? "disabled" : ""}>↑</button>
      <button class="mini" data-wact="down" data-id="${w.id}" title="Ниже" ${i === total - 1 ? "disabled" : ""}>↓</button>
    </td>
    <td class="c-user">
      <b>${esc(curDisp(w.currency))}</b>
      <div class="sub mono" title="${esc(w.address)}">${esc(w.address)}</div>
    </td>
    <td>${esc(w.label) || '<span class="muted">—</span>'}</td>
    <td class="c-note" title="${esc(w.note)}">${esc(w.note) || '<span class="muted">—</span>'}</td>
    <td class="c-act"><label class="row tight" title="Показывать в Telegram"><input type="checkbox" data-wact="showTg" data-id="${w.id}" ${w.showTg ? "checked" : ""}></label></td>
    <td class="c-act"><label class="row tight" title="Показывать в скрипте"><input type="checkbox" data-wact="showScript" data-id="${w.id}" ${w.showScript ? "checked" : ""}></label></td>
    <td class="c-act"><label class="row tight" title="Показывать при оплате отключения рекламы"><input type="checkbox" data-wact="showAdRemoval" data-id="${w.id}" ${w.showAdRemoval ? "checked" : ""}></label></td>
    <td class="c-act">
      <button class="mini" data-wact="edit" data-id="${w.id}" title="Редактировать">✏️</button>
      <button class="mini" data-wact="delete" data-id="${w.id}" title="Удалить">🗑</button>
    </td>
  </tr>`;
}

async function renderWallets() {
  const c = content();
  c.innerHTML = '<p class="muted">Загружаю кошельки…</p>';
  const d = await api("/admin/api/wallets");
  if (d.unauthorized) return show("login");
  if (d.error) {
    c.innerHTML = '<p class="msg error">Не удалось загрузить кошельки.</p>';
    return;
  }
  const list = d.wallets || [];
  c.innerHTML = `
    <div class="wallets-head">
      <h3 class="sec-h">Кошельки</h3>
      <button id="w-add" class="primary">+ Добавить</button>
    </div>
    <p class="muted">Порядок: перетащите строку или кнопками ↑↓. Галочки — где показывать каждый кошелёк.</p>
    <table class="grid wallets-table">
      <thead><tr>
        <th title="Порядок">↕</th>
        <th>Валюта / адрес</th>
        <th>Подпись</th>
        <th>Заметка</th>
        <th title="Telegram">Тг</th>
        <th title="Скрипт">Скрипт</th>
        <th title="Оплата отключения рекламы">Оплата</th>
        <th></th>
      </tr></thead>
      <tbody id="w-body">
        ${list.map((w, i) => walletRowHtml(w, i, list.length)).join("") || '<tr><td colspan="8" class="muted">Кошельков нет — добавьте первый.</td></tr>'}
      </tbody>
    </table>`;

  $("#w-add").addEventListener("click", () => openWalletEdit(null, list));

  const body = $("#w-body");
  let dragId = null;
  body.addEventListener("dragstart", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    dragId = Number(tr.dataset.id);
    tr.classList.add("dragging");
  });
  body.addEventListener("dragend", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) tr.classList.remove("dragging");
    dragId = null;
  });
  body.addEventListener("dragover", (e) => {
    e.preventDefault();
    const tr = e.target.closest("tr[data-id]");
    if (tr) tr.classList.add("drag-over");
  });
  body.addEventListener("dragleave", (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (tr) tr.classList.remove("drag-over");
  });
  body.addEventListener("drop", async (e) => {
    e.preventDefault();
    const tr = e.target.closest("tr[data-id]");
    if (!tr || dragId == null) return;
    tr.classList.remove("drag-over");
    const targetId = Number(tr.dataset.id);
    if (targetId === dragId) return;
    const ids = list.map((w) => w.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    await api("/admin/api/wallets/reorder", { method: "POST", body: JSON.stringify({ ids }) });
    renderWallets();
  });

  body.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-wact]");
    if (!b || b.tagName === "INPUT") return;
    const act = b.dataset.wact;
    const id = Number(b.dataset.id);
    if (act === "up" || act === "down") {
      await api("/admin/api/wallets/move", { method: "POST", body: JSON.stringify({ id, dir: act }) });
      renderWallets();
    } else if (act === "edit") {
      openWalletEdit(list.find((w) => w.id === id), list);
    } else if (act === "delete") {
      if (!confirm("Удалить кошелёк?")) return;
      await api("/admin/api/wallets/delete", { method: "POST", body: JSON.stringify({ id }) });
      renderWallets();
    }
  });

  body.addEventListener("change", async (e) => {
    const b = e.target.closest("input[data-wact]");
    if (!b) return;
    const id = Number(b.dataset.id);
    const patch = {};
    patch[b.dataset.wact] = b.checked;
    await api("/admin/api/wallets/update", { method: "POST", body: JSON.stringify({ id, ...patch }) });
  });
}

function openWalletEdit(w, list) {
  const isNew = !w;
  const ov = modal(`
    <h2>${isNew ? "Новый кошелёк" : "Кошелёк"}</h2>
    <label>Валюта<input id="w-currency" value="${esc(w ? w.currency : "")}" placeholder="USDT / BTC / KAS…" list="w-cur-list"></label>
    <datalist id="w-cur-list">
      <option value="KAS"></option>
      <option value="GRAM"></option>
      <option value="TON"></option>
      <option value="USDT"></option>
      <option value="BTC"></option>
      <option value="ETH"></option>
      <option value="TRX"></option>
    </datalist>
    <label>Адрес<input id="w-address" class="mono" value="${esc(w ? w.address : "")}" spellcheck="false"></label>
    <label>Подпись<input id="w-label" value="${esc(w ? w.label : "")}" placeholder="Например: USDT (TRC-20)"></label>
    <label>Заметка (только в админке)<input id="w-note" value="${esc(w ? w.note : "")}" placeholder="Например: основной кошелёк"></label>
    <div class="modal-act">
      <button id="w-cancel">Отмена</button>
      <button id="w-save" class="primary">${isNew ? "Добавить" : "Сохранить"}</button>
    </div>
    <div id="w-msg" class="msg"></div>`);
  $("#w-cancel").addEventListener("click", () => ov.remove());
  $("#w-save").addEventListener("click", async () => {
    const currency = $("#w-currency").value.trim();
    const address = $("#w-address").value.trim();
    const label = $("#w-label").value.trim();
    if (!currency || !address) {
      $("#w-msg").textContent = "Валюта и адрес обязательны.";
      $("#w-msg").className = "msg error";
      return;
    }
    const r = isNew
      ? await api("/admin/api/wallets/add", { method: "POST", body: JSON.stringify({ currency, address, label, note: $("#w-note").value.trim() }) })
      : await api("/admin/api/wallets/update", { method: "POST", body: JSON.stringify({ id: w.id, currency, address, label, note: $("#w-note").value.trim() }) });
    if (r.ok) {
      ov.remove();
      renderWallets();
    } else {
      $("#w-msg").textContent = "Не удалось сохранить: " + (r.error || "ошибка");
      $("#w-msg").className = "msg error";
    }
  });
}

// ─────────────────────── аналитика ───────────────────────

const AN_LABELS = {
  theme: {
    win95: "Win95", xp: "WinXP", vista: "Vista", win11: "Win11",
    m3l: "Material 3 Light", m3d: "Material 3 Dark", macos: "MacOS",
    iosold: "iOS old", glass: "iOS Liquid Glass", dmd: "Die my Darling",
  },
  lang: { ru: "Русский", en: "English" },
  startState: { remember: "Запоминать", closed: "Закрыто", min: "Свёрнуто", open: "Открыто" },
};

function anBar(pct) {
  return `<div class="an-bar"><div class="an-fill" style="width:${Math.min(100, pct)}%"></div></div>`;
}

function anDistTable(title, rows, labels) {
  return `
    <h4 class="an-h">${title}</h4>
    <table class="grid an-table">
      <thead><tr><th></th><th>Значение</th><th>Чел.</th><th>%</th><th></th></tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td></td>
            <td>${esc((labels && labels[r.value]) || r.value)}</td>
            <td>${r.count}</td>
            <td><b>${r.pct}%</b></td>
            <td style="width:40%">${anBar(r.pct)}</td>
          </tr>`).join("") || '<tr><td colspan="5" class="muted">Нет данных.</td></tr>'}
      </tbody>
    </table>`;
}

function anTogglesTable(rows) {
  const label = {
    protectHearts: "Защита сердец",
    lessonShortener: "Короткие уроки",
    storiesShortener: "Короткие stories",
    freeSuper: "Free Max / Super",
    autoSolver: "Автосолвер",
    fakeXpBoost: "Fake XP-буст",
    streakSaver: "Не терять стрик",
    autoCheck: "Авто-проверка",
    showBadge: "Бейдж",
  };
  return `
    <h4 class="an-h">Тумблеры (включено)</h4>
    <table class="grid an-table">
      <thead><tr><th>Функция</th><th>Вкл.</th><th>Выкл.</th><th>%</th><th></th></tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td>${label[r.key] || esc(r.key)}</td>
            <td>${r.on}</td>
            <td>${r.off}</td>
            <td><b>${r.pct}%</b></td>
            <td style="width:40%">${anBar(r.pct)}</td>
          </tr>`).join("")}
      </tbody>
    </table>`;
}

function anSnoozesBlock(s) {
  const fmtTs = (ts) => {
    if (!ts) return "—";
    try {
      return new Date(Number(ts)).toLocaleString("ru", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch {
      return "—";
    }
  };
  const rows = (s && s.recent) || [];
  return `
    <h4 class="an-h">«Не показывать некоторое время» (скрыли рекламу)</h4>
    <p class="muted">Сейчас активно: <b>${(s && s.active) || 0}</b> · всего записей: <b>${(s && s.total) || 0}</b></p>
    <table class="grid an-table" style="max-width:560px">
      <thead><tr><th>Пользователь</th><th>Скрыто до</th></tr></thead>
      <tbody>
        ${rows.map((r) => `
          <tr>
            <td>${r.username ? `<a class="lnk" href="https://www.duolingo.com/profile/${encodeURIComponent(r.username)}" target="_blank" rel="noopener">${esc(r.username)}</a> ` : ""}<span class="mono muted">${esc(r.duolingoUserId)}</span></td>
            <td>${esc(fmtTs(r.until))}</td>
          </tr>`).join("") || '<tr><td colspan="2" class="muted">Ещё никто не скрывал.</td></tr>'}
      </tbody>
    </table>`;
}

async function renderAnalytics() {
  const c = content();
  const base = state.analyticsBase || "all";
  c.innerHTML = '<p class="muted">Загружаю аналитику…</p>';
  const d = await api("/admin/api/analytics?base=" + base);
  if (d.unauthorized) return show("login");
  if (d.error) {
    c.innerHTML = '<p class="msg error">Не удалось загрузить аналитику.</p>';
    return;
  }
  c.innerHTML = `
    <div class="wallets-head">
      <div>
        <h3 class="sec-h">Аналитика настроек</h3>
        <p class="muted">Снимок настроек скрипта (тема, язык, тумблеры) из sync-stats.</p>
      </div>
      <div class="row" style="gap:12px">
        <label class="row tight"><input type="radio" name="an-base" value="all" ${base === "all" ? "checked" : ""}> Все установки</label>
        <label class="row tight"><input type="radio" name="an-base" value="active" ${base === "active" ? "checked" : ""}> Только активные (7 дней)</label>
      </div>
    </div>
    <p class="muted">Всего в базе: <b>${d.total}</b> · со снимком настроек: <b>${d.withSettings}</b></p>
    ${anDistTable("Темы", d.themes, AN_LABELS.theme)}
    ${anDistTable("Язык", d.langs, AN_LABELS.lang)}
    ${anDistTable("Старт-состояние", d.startStates, AN_LABELS.startState)}
    ${anTogglesTable(d.toggles)}
    ${anSnoozesBlock(d.snoozes)}
  `;
  c.querySelectorAll('input[name="an-base"]').forEach((r) =>
    r.addEventListener("change", () => {
      state.analyticsBase = r.value;
      renderAnalytics();
    }),
  );
}

// ─────────────────────── реклама ───────────────────────

const ADS_TABS = [
  ["creatives", "Креативы"],
  ["targets", "Таргетинг"],
  ["prices", "Цены"],
  ["requests", "Заявки"],
  ["donations", "Донаты"],
];

async function renderAds() {
  const c = content();
  const tabs = ADS_TABS.map(([k, label]) => `<button class="atab ${state.adsTab === k ? "active" : ""}" data-ads-tab="${k}">${label}</button>`).join("");
  c.innerHTML = `<h3 class="sec-h">Реклама</h3><nav class="cr-tabs">${tabs}</nav><div id="cr-body"><p class="muted">Загрузка…</p></div>`;
  c.querySelectorAll("[data-ads-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      state.adsTab = b.dataset.adsTab;
      renderAds();
    }),
  );
  const body = $("#cr-body");
  if (!body) return;
  if (state.adsTab === "creatives") return renderAdCreatives(body);
  if (state.adsTab === "targets") return renderAdTargets(body);
  if (state.adsTab === "prices") return renderAdPrices(body);
  if (state.adsTab === "requests") return renderAdRequests(body);
  return renderDonations(body);
}

async function renderAdCreatives(root) {
  root.innerHTML = '<p class="muted">Загружаю креативы…</p>';
  const [d, ds] = await Promise.all([api("/admin/api/ads/creatives"), api("/admin/api/ads/settings")]);
  if (d.unauthorized || ds.unauthorized) return show("login");
  if (d.error) {
    root.innerHTML = '<p class="msg error">Не удалось загрузить креативы: ' + esc(d.error) + "</p>";
    return;
  }
  const list = d.creatives || [];
  const rot = ds || { rotate: false, rotateSec: 10 };
  try {
    root.innerHTML = `
    <div class="wallets-head">
      <p class="muted">Квадратная картинка, название, описание RU/EN, ссылка. Срок: старт + N дней.</p>
      <button id="ad-add" class="primary">+ Креатив</button>
    </div>
    <div class="row" style="gap:12px;align-items:center;margin:8px 0 12px;padding:8px 10px;border:1px solid #e3e8ed;border-radius:6px;background:#fafbfc">
      <label class="row tight"><input type="checkbox" id="ad-rotate" ${rot.rotate ? "checked" : ""}> Автосмена</label>
      <label class="row tight" style="gap:6px">Секунд <input id="ad-rotate-sec" type="number" min="3" max="300" value="${rot.rotateSec || 10}" style="width:70px"></label>
      <label class="row tight" style="gap:6px">Скрывать на <input id="ad-snooze-h" type="number" min="1" max="720" value="${rot.snoozeHours || 24}" style="width:70px"> ч</label>
      <button id="ad-rotate-save">Сохранить</button>
      <span class="muted" id="ad-rotate-msg"></span>
    </div>
    <div class="cr-grid">
      ${list.map((c) => `
        <div class="cr-card" data-id="${c.id}">
          <div class="cr-img">${
            c.hasImage
              ? `<img data-adimg="${c.id}" src="/admin/api/ads/image?id=${c.id}" alt="">`
              : "<span class='muted'>нет картинки</span>"
          }</div>
          <div class="cr-meta">
            <b>${esc(c.title)}</b>
            <div class="sub">${esc(c.descRu) || "—"}</div>
            <div class="sub">${esc(c.descEn) || "—"}</div>
            <div class="sub mono">${esc(c.link) || "—"}</div>
            <div class="sub">${c.active ? "🟢" : "⚪"} ${esc(c.startDate)} + ${c.days} дн.</div>
            <div class="sub">👁 ${c.impressions || 0} · 👆 ${c.clicks || 0}</div>
          </div>
          <div class="c-act">
            <button class="mini" data-adact="edit" data-id="${c.id}" title="Редактировать">✏️</button>
            <button class="mini" data-adact="toggle" data-id="${c.id}" title="${c.active ? "Выключить" : "Включить"}">${c.active ? "⏸" : "▶"}</button>
            <button class="mini" data-adact="delete" data-id="${c.id}" title="Удалить">🗑</button>
          </div>
        </div>`).join("") || '<p class="muted">Креативов нет.</p>'}
    </div>`;
  } catch (e) {
    root.innerHTML = '<p class="msg error">Ошибка отрисовки: ' + esc(String(e && e.message || e)) + "</p>";
    return;
  }
  const addBtn = $("#ad-add");
  if (addBtn) addBtn.addEventListener("click", () => openCreativeEdit(null));
  const rotSave = $("#ad-rotate-save");
  if (rotSave) rotSave.addEventListener("click", async () => {
    const r = await api("/admin/api/ads/settings", {
      method: "POST",
      body: JSON.stringify({
        rotate: $("#ad-rotate").checked,
        rotateSec: Number($("#ad-rotate-sec").value) || 10,
        snoozeHours: Number($("#ad-snooze-h").value) || 24,
      }),
    });
    const msg = $("#ad-rotate-msg");
    if (msg) msg.textContent = r.ok ? "✓ сохранено" : "ошибка";
  });
  root.querySelectorAll("[data-adact]").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = Number(b.dataset.id);
      const act = b.dataset.adact;
      const item = list.find((x) => x.id === id);
      if (act === "edit") return openCreativeEdit(item);
      if (act === "delete") {
        if (!confirm("Удалить креатив?")) return;
        await api("/admin/api/ads/creatives/delete", { method: "POST", body: JSON.stringify({ id }) });
        return renderAdCreatives(root);
      }
      if (act === "toggle") {
        await api("/admin/api/ads/creatives/update", { method: "POST", body: JSON.stringify({ id, active: !item.active }) });
        return renderAdCreatives(root);
      }
    }),
  );
}

function openCreativeEdit(c) {
  const isNew = !c;
  const ov = modal(`
    <h2>${isNew ? "Новый креатив" : "Креатив"}</h2>
    <label>Название<input id="a-title" value="${esc(c ? c.title : "")}"></label>
    <label>Описание (RU)<textarea id="a-ru" rows="2">${esc(c ? c.descRu : "")}</textarea></label>
    <label>Описание (EN)<textarea id="a-en" rows="2">${esc(c ? c.descEn : "")}</textarea></label>
    <label>Ссылка<input id="a-link" value="${esc(c ? c.link : "")}" placeholder="https://…"></label>
    <label>Текст кнопки (RU)<input id="a-link-label-ru" value="${esc(c ? (c.linkLabelRu || c.linkLabel) : "")}" placeholder="Открыть"></label>
    <label>Текст кнопки (EN)<input id="a-link-label-en" value="${esc(c ? c.linkLabelEn : "")}" placeholder="Open"></label>
    <label>Картинка (квадрат)<input id="a-img" type="file" accept="image/*"></label>
    <div id="a-img-preview" class="cr-img-preview">
      ${c && c.hasImage ? `<img data-adimg="${c.id}" src="/admin/api/ads/image?id=${c.id}" alt="">` : '<span class="muted">нет картинки</span>'}
    </div>
    <div class="row">
      <label>Старт<input id="a-start" type="date" value="${esc(c ? c.startDate : new Date().toISOString().slice(0, 10))}"></label>
      <label>Дней<input id="a-days" type="number" min="1" value="${c ? c.days : 7}"></label>
      <label class="row tight"><input id="a-active" type="checkbox" ${!c || c.active ? "checked" : ""}> Активен</label>
    </div>
    <div class="modal-act">
      <button id="a-cancel">Отмена</button>
      <button id="a-save" class="primary">${isNew ? "Создать" : "Сохранить"}</button>
    </div>
    <div id="a-msg" class="msg"></div>`);
  $("#a-cancel").addEventListener("click", () => ov.remove());
  // живое превью выбранного файла
  $("#a-img").addEventListener("change", () => {
    const file = $("#a-img").files[0];
    const box = $("#a-img-preview");
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      box.innerHTML = `<img src="${fr.result}" alt="">`;
    };
    fr.readAsDataURL(file);
  });
  $("#a-save").addEventListener("click", async () => {
    const title = $("#a-title").value.trim();
    if (!title) {
      $("#a-msg").textContent = "Название обязательно.";
      $("#a-msg").className = "msg error";
      return;
    }
    let imageDataUrl;
    const file = $("#a-img").files[0];
    if (file) {
      imageDataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(file);
      });
    }
    const payload = {
      title,
      descRu: $("#a-ru").value.trim(),
      descEn: $("#a-en").value.trim(),
      link: $("#a-link").value.trim(),
      linkLabelRu: $("#a-link-label-ru").value.trim(),
      linkLabelEn: $("#a-link-label-en").value.trim(),
      startDate: $("#a-start").value,
      days: Number($("#a-days").value) || 7,
      active: $("#a-active").checked,
      imageDataUrl,
    };
    const r = isNew
      ? await api("/admin/api/ads/creatives", { method: "POST", body: JSON.stringify(payload) })
      : await api("/admin/api/ads/creatives/update", { method: "POST", body: JSON.stringify({ id: c.id, ...payload }) });
    if (r.ok) {
      ov.remove();
      renderAds();
    } else {
      $("#a-msg").textContent = "Не удалось сохранить: " + (r.error || "ошибка");
      $("#a-msg").className = "msg error";
    }
  });
}

async function renderAdTargets(root) {
  root.innerHTML = '<p class="muted">Загружаю таргетинг…</p>';
  const d = await api("/admin/api/ads/targets");
  if (d.unauthorized) return show("login");
  const mode = d.mode || "all";
  const targets = d.targets || [];
  root.innerHTML = `
    <p class="muted">Один общий список на всю рекламу. Режим: кому показывать.</p>
    <div class="row" style="gap:12px;margin-bottom:10px">
      <label class="row tight"><input type="radio" name="ad-mode" value="all" ${mode === "all" ? "checked" : ""}> Всем</label>
      <label class="row tight"><input type="radio" name="ad-mode" value="include" ${mode === "include" ? "checked" : ""}> Только выбранным</label>
      <label class="row tight"><input type="radio" name="ad-mode" value="exclude" ${mode === "exclude" ? "checked" : ""}> Всем, кроме выбранных</label>
    </div>
    <div class="row" style="gap:6px;margin-bottom:10px">
      <input id="t-uid" placeholder="duolingo user id" class="mono" spellcheck="false">
      <button id="t-add">Добавить</button>
    </div>
    <div class="target-list">
      ${targets.map((t) => `<div class="target-row"><span class="mono">${esc(t.duolingoUserId)}</span><button class="mini" data-trm="${esc(t.duolingoUserId)}" title="Убрать">✕</button></div>`).join("") || '<p class="muted">Список пуст.</p>'}
    </div>`;
  root.querySelectorAll('input[name="ad-mode"]').forEach((r) =>
    r.addEventListener("change", async () => {
      await api("/admin/api/ads/targets", { method: "POST", body: JSON.stringify({ mode: r.value }) });
    }),
  );
  $("#t-add").addEventListener("click", async () => {
    const uid = $("#t-uid").value.trim();
    if (!uid) return;
    await api("/admin/api/ads/targets", { method: "POST", body: JSON.stringify({ op: "add", duolingoUserId: uid }) });
    renderAdTargets(root);
  });
  root.querySelectorAll("[data-trm]").forEach((b) =>
    b.addEventListener("click", async () => {
      await api("/admin/api/ads/targets", { method: "POST", body: JSON.stringify({ op: "remove", duolingoUserId: b.dataset.trm }) });
      renderAdTargets(root);
    }),
  );
}

async function renderAdPrices(root) {
  root.innerHTML = '<p class="muted">Загружаю цены…</p>';
  const [dp, dw, dr] = await Promise.all([
    api("/admin/api/ads/prices"),
    api("/admin/api/wallets"),
    api("/admin/api/ads/rates"),
  ]);
  if (dp.unauthorized || dw.unauthorized) return show("login");
  const prices = dp.prices || [];
  // валюты — из кошельков (уникальные, в порядке списка)
  const wallets = dw.wallets || [];
  const seen = new Set();
  const currencies = [];
  for (const w of wallets) {
    const c = String(w.currency || "").toUpperCase();
    if (c && !seen.has(c)) {
      seen.add(c);
      currencies.push(c);
    }
  }
  // цены, оставшиеся без кошелька, тоже показываем (чтобы не потерять)
  for (const p of prices) {
    if (!seen.has(p.currency)) {
      seen.add(p.currency);
      currencies.push(p.currency);
    }
  }
  const priceOf = (c) => {
    const p = prices.find((x) => x.currency === c);
    return p ? p.amount : "";
  };
  const rates = (dr && dr.rates) || {};
  const rateOf = (c) => {
    const v = rates[c === "GRAM" ? "TON" : c] ?? rates[c];
    return Number.isFinite(Number(v)) ? Number(v) : null;
  };
  const baseUsdt = (dr && Number(dr.baseUsdt)) || 0;
  const autosync = !!(dr && dr.autosync);
  const fmtRate = (v) => (v == null ? "—" : v >= 1 ? v.toFixed(2) : v.toPrecision(3));

  root.innerHTML = `
    <p class="muted">Цена отключения рекламы — по каждой валюте из кошельков.</p>
    <div class="row" style="gap:6px;margin-bottom:10px">
      <select id="p-cur" style="width:auto">
        ${currencies.map((c) => `<option value="${esc(c)}">${esc(curDisp(c))}${priceOf(c) !== "" ? " — " + priceOf(c) : ""}</option>`).join("") || '<option value="">—</option>'}
      </select>
      <input id="p-amt" type="number" min="0" step="any" placeholder="Сумма" style="width:110px">
      <button id="p-set" class="primary">Задать</button>
    </div>
    <table class="grid" style="max-width:420px">
      <thead><tr><th>Валюта</th><th>Цена</th></tr></thead>
      <tbody>
        ${prices.map((p) => `<tr><td><b>${esc(curDisp(p.currency))}</b></td><td>${fmtPrice(p.amount)}</td></tr>`).join("") || '<tr><td colspan="2" class="muted">Цены не заданы.</td></tr>'}
      </tbody>
    </table>

    <h4 class="an-h">Курсы (CoinGecko)</h4>
    ${dr && dr.error ? '<p class="msg error">Не удалось загрузить курсы.</p>' : `
    <table class="grid an-table" style="max-width:520px">
      <thead><tr><th>Валюта</th><th>1 = USDT</th><th>1 USDT =</th></tr></thead>
      <tbody>
        ${currencies.map((c) => {
          const r = rateOf(c);
          return `<tr>
            <td><b>${esc(curDisp(c))}</b></td>
            <td>${fmtRate(r)}</td>
            <td>${r ? fmtRate(1 / r) : "—"} ${esc(curDisp(c))}</td>
          </tr>`;
        }).join("") || '<tr><td colspan="3" class="muted">Нет валют.</td></tr>'}
      </tbody>
    </table>

    <h4 class="an-h">Конвертер</h4>
    <div class="row" style="gap:6px;align-items:center">
      <input id="cv-amt" type="number" step="any" value="1" style="width:100px">
      <select id="cv-from" style="width:auto">${currencies.map((c) => `<option value="${esc(c)}">${esc(curDisp(c))}</option>`).join("")}</select>
      <span>→</span>
      <select id="cv-to" style="width:auto">${currencies.map((c) => `<option value="${esc(c)}" ${c === "USDT" ? "selected" : ""}>${esc(curDisp(c))}</option>`).join("")}</select>
      <b id="cv-out">—</b>
    </div>

    <h4 class="an-h">Автосмена цен от базы в USDT</h4>
    <div class="row" style="gap:10px;align-items:center;padding:8px 10px;border:1px solid #e3e8ed;border-radius:6px;background:#fafbfc">
      <label class="row tight">База <input id="p-base" type="number" min="0" step="any" value="${baseUsdt || ""}" style="width:90px"> USDT</label>
      <label class="row tight"><input type="checkbox" id="p-autosync" ${autosync ? "checked" : ""}> Автосмена (перетирает все цены)</label>
      <button id="p-sync" class="primary">Синхронизировать</button>
      <span class="muted" id="p-sync-msg"></span>
    </div>
    `}`;

  const prefill = () => {
    const c = $("#p-cur").value;
    $("#p-amt").value = priceOf(c);
  };
  prefill();
  $("#p-cur").addEventListener("change", prefill);
  $("#p-set").addEventListener("click", async () => {
    const currency = $("#p-cur").value.trim();
    const amount = Number($("#p-amt").value);
    if (!currency || !Number.isFinite(amount)) return;
    await api("/admin/api/ads/prices", { method: "POST", body: JSON.stringify({ currency, amount }) });
    renderAdPrices(root);
  });

  // конвертер
  const convert = () => {
    const amt = Number($("#cv-amt").value) || 0;
    const from = $("#cv-from").value;
    const to = $("#cv-to").value;
    const rf = rateOf(from);
    const rt = rateOf(to);
    const out = $("#cv-out");
    if (!out) return;
    if (!rf || !rt) {
      out.textContent = "курс недоступен";
      return;
    }
    out.textContent = (amt * rf / rt).toFixed(rt >= 1 ? 2 : 6) + " " + curDisp(to);
  };
  ["cv-amt", "cv-from", "cv-to"].forEach((id) => {
    const el = $("#" + id);
    if (el) {
      el.addEventListener("input", convert);
      el.addEventListener("change", convert);
    }
  });
  convert();

  // автосмена / синхронизация
  const saveSettings = async () => {
    await api("/admin/api/ads/settings", {
      method: "POST",
      body: JSON.stringify({
        baseUsdt: Number($("#p-base").value) || 0,
        autosync: $("#p-autosync").checked,
      }),
    });
  };
  const pAutosync = $("#p-autosync");
  if (pAutosync) pAutosync.addEventListener("change", saveSettings);
  const pSync = $("#p-sync");
  if (pSync) pSync.addEventListener("click", async () => {
    await saveSettings();
    const r = await api("/admin/api/ads/prices/sync", {
      method: "POST",
      body: JSON.stringify({ baseUsdt: Number($("#p-base").value) || 0 }),
    });
    const msg = $("#p-sync-msg");
    if (msg) msg.textContent = r.ok ? "✓ цены обновлены по курсу" : "ошибка синхронизации";
    if (r.ok) setTimeout(() => renderAdPrices(root), 600);
  });
}

async function renderAdRequests(root) {
  root.innerHTML = '<p class="muted">Загружаю заявки…</p>';
  const d = await api("/admin/api/ads/requests");
  if (d.unauthorized) return show("login");
  const list = d.requests || [];
  root.innerHTML = `
    <p class="muted">Заявки на платное отключение рекламы. «Подтвердить» — реклама отключается.</p>
    <table class="grid">
      <thead><tr><th>#</th><th>Пользователь</th><th>Валюта</th><th>Сумма</th><th>Заметка</th><th>Статус</th><th>Дата</th><th></th></tr></thead>
      <tbody>
        ${list.map((r) => `<tr>
          <td>${r.id}</td>
          <td class="mono">${esc(r.duolingoUserId)}</td>
          <td>${esc(curDisp(r.currency))}</td>
          <td>${r.amount}</td>
          <td>${esc(r.note) || '<span class="muted">—</span>'}</td>
          <td>${esc(r.status)}</td>
          <td class="nowrap">${esc(fmtDate(r.createdAt))}</td>
          <td class="c-act">
            ${r.status === "pending" ? `
              <button class="mini" data-arq="confirm" data-id="${r.id}" title="Подтвердить">✅</button>
              <button class="mini" data-arq="reject" data-id="${r.id}" title="Отклонить">✖</button>` : ""}
          </td>
        </tr>`).join("") || '<tr><td colspan="8" class="muted">Заявок нет.</td></tr>'}
      </tbody>
    </table>`;
  root.querySelectorAll("[data-arq]").forEach((b) =>
    b.addEventListener("click", async () => {
      await api("/admin/api/ads/requests/" + b.dataset.arq, { method: "POST", body: JSON.stringify({ id: Number(b.dataset.id) }) });
      renderAdRequests(root);
    }),
  );
}

async function renderDonations(root) {
  root.innerHTML = '<p class="muted">Загружаю донаты…</p>';
  const [d, dw] = await Promise.all([api("/admin/api/donations"), api("/admin/api/wallets")]);
  if (d.unauthorized || dw.unauthorized) return show("login");
  const list = d.rows || [];
  // валюты — из кошельков (уникальные, в порядке списка)
  const seen = new Set();
  const currencies = [];
  for (const w of dw.wallets || []) {
    const c = String(w.currency || "").toUpperCase();
    if (c && !seen.has(c)) {
      seen.add(c);
      currencies.push(c);
    }
  }
  root.innerHTML = `
    <div class="wallets-head">
      <p class="muted">Журнал донатов (с момента включения фичи).</p>
      <button id="dn-add">+ Внести вручную</button>
    </div>
    <table class="grid">
      <thead><tr><th>#</th><th>Тип</th><th>Пользователь</th><th>Сумма</th><th>Источник</th><th>Заметка</th><th>Статус</th><th>Оплатил</th><th>Дата</th><th></th></tr></thead>
      <tbody>
        ${list.map((r) => `<tr>
          <td>${r.id}</td>
          <td>${r.kind === "ad-removal" ? "откл. рекламы" : "донат"}</td>
          <td class="mono">${esc(r.duolingoUserId) || '<span class="muted">—</span>'}</td>
          <td>${r.amount} ${esc(curDisp(r.currency))}</td>
          <td>${esc(r.source)}</td>
          <td>${esc(r.note) || '<span class="muted">—</span>'}</td>
          <td>${esc(r.status)}</td>
          <td class="c-act"><label class="row tight" title="Оплатил: нет рекламы + облако + премиум-темы"><input type="checkbox" data-dnact="adflag" data-uid="${esc(r.duolingoUserId)}" ${r.adRemoved ? "checked" : ""} ${r.duolingoUserId ? "" : "disabled"}></label></td>
          <td class="nowrap">${esc(fmtDate(r.createdAt))}</td>
          <td class="c-act">
            ${r.status === "pending" ? `
              <button class="mini" data-dn="confirm" data-id="${r.id}" title="Подтвердить">✅</button>
              <button class="mini" data-dn="reject" data-id="${r.id}" title="Отклонить">✖</button>` : ""}
            <button class="mini" data-dnact="delete" data-id="${r.id}" data-uid="${esc(r.duolingoUserId)}" title="Удалить запись и снять флаг «оплатил»">🗑</button>
          </td>
        </tr>`).join("") || '<tr><td colspan="10" class="muted">Донатов пока нет.</td></tr>'}
      </tbody>
    </table>`;
  $("#dn-add").addEventListener("click", () => {
    const curOpts = currencies.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    const ov = modal(`
      <h2>Донат вручную</h2>
      <label>Тип<select id="dn-kind"><option value="donate">донат</option><option value="ad-removal">откл. рекламы</option></select></label>
      <label>Валюта<select id="dn-cur">${curOpts || '<option value="">—</option>'}</select></label>
      <label>Сумма<input id="dn-amt" type="number" step="any"></label>
      <label>Пользователь (duolingo id)<input id="dn-uid" class="mono"></label>
      <label>Заметка<input id="dn-note"></label>
      <div class="modal-act">
        <button id="dn-cancel">Отмена</button>
        <button id="dn-save" class="primary">Добавить</button>
      </div>`);
    $("#dn-cancel").addEventListener("click", () => ov.remove());
    $("#dn-save").addEventListener("click", async () => {
      await api("/admin/api/donations/add", {
        method: "POST",
        body: JSON.stringify({
          kind: $("#dn-kind").value,
          currency: $("#dn-cur").value.trim(),
          amount: Number($("#dn-amt").value) || 0,
          duolingoUserId: $("#dn-uid").value.trim(),
          note: $("#dn-note").value.trim(),
          source: "manual",
        }),
      });
      ov.remove();
      renderDonations(root);
    });
  });
  root.querySelectorAll("[data-dn]").forEach((b) =>
    b.addEventListener("click", async () => {
      await api("/admin/api/donations/" + b.dataset.dn, { method: "POST", body: JSON.stringify({ id: Number(b.dataset.id) }) });
      renderDonations(root);
    }),
  );
  // галочка «Оплатил» и 🗑 (полный откат)
  root.querySelectorAll("[data-dnact]").forEach((el) => {
    const act = el.dataset.dnact;
    if (act === "adflag") {
      el.addEventListener("change", async () => {
        if (!el.dataset.uid) return;
        await api("/admin/api/donations/adflag", {
          method: "POST",
          body: JSON.stringify({ duolingoUserId: el.dataset.uid, on: el.checked }),
        });
      });
    } else if (act === "delete") {
      el.addEventListener("click", async () => {
        if (!confirm("Удалить запись и снять флаг «оплатил»? Пользователь снова как будто не платил.")) return;
        await api("/admin/api/donations/delete", {
          method: "POST",
          body: JSON.stringify({ id: Number(el.dataset.id) }),
        });
        renderDonations(root);
      });
    }
  });
}

// ─────────────────────── очистка данных ───────────────────────

function renderCleanup() {
  content().innerHTML = `
    <h3 class="sec-h">Очистка данных</h3>
    <p class="muted">Удаление необратимо. Подтверждение — одноразовый код из Telegram.</p>
    <div class="cleanup">
      <label class="row"><input type="radio" name="cl-mode" value="data" checked> Только данные: статистика, накрутки, сканы, бэкапы (аккаунты и баны остаются)</label>
      <label class="row"><input type="radio" name="cl-mode" value="full"> Полная очистка: данные + все аккаунты (как массовая отвязка)</label>
      <div class="modal-act" style="justify-content:flex-start">
        <button id="cl-req">Запросить код подтверждения</button>
        <input id="cl-code" placeholder="Код из Telegram" spellcheck="false">
        <button id="cl-run" class="danger">Выполнить очистку</button>
      </div>
      <div id="cl-msg" class="msg"></div>
    </div>`;
  const msg = (t, err) => {
    $("#cl-msg").textContent = t || "";
    $("#cl-msg").className = "msg" + (err ? " error" : "");
  };
  $("#cl-req").addEventListener("click", async () => {
    const r = await api("/admin/api/cleanup/request", { method: "POST" });
    msg(r.ok ? "Код отправлен в Telegram." : "Не удалось запросить код: " + (r.error || ""), !r.ok);
  });
  $("#cl-run").addEventListener("click", async () => {
    const code = $("#cl-code").value.trim();
    if (!code) {
      msg("Введите код из Telegram.", true);
      return;
    }
    const mode = document.querySelector('input[name="cl-mode"]:checked').value;
    if (!confirm(mode === "full" ? "Полная очистка удалит ВСЕ аккаунты и данные. Продолжить?" : "Очистить данные всех пользователей?")) return;
    const r = await api("/admin/api/cleanup/confirm", { method: "POST", body: JSON.stringify({ code, mode }) });
    if (r.ok) {
      msg("Готово. Обработано записей: " + r.cleaned + " (режим: " + r.mode + ").");
    } else {
      msg("Не выполнено: " + (r.error || "ошибка") + ".", true);
    }
  });
}

// ─────────────────────── связи ───────────────────────

async function fetchGroups(uid) {
  const d = await api("/admin/api/link-groups" + (uid ? "?duolingoUserId=" + encodeURIComponent(uid) : ""));
  return d.groups || [];
}

function groupCard(g) {
  const info = [
    g.createdBy ? "создал: " + esc(g.createdBy) : "",
    g.createdAt ? esc(fmtDate(g.createdAt)) : "",
    g.renamedAt ? "переим.: " + esc(fmtDate(g.renamedAt)) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const members = g.members.length
    ? g.members
        .map(
          (m) => `<div class="member">
        ${
          m.username
            ? `<a class="lnk${m.banned ? " banned" : ""}" href="https://www.duolingo.com/profile/${encodeURIComponent(m.username)}" target="_blank" rel="noopener">${esc(m.username)}</a>`
            : '<span class="muted">—</span>'
        }
        <div class="sub${m.banned ? " banned" : ""}">${esc(m.duolingoUserId)}</div>
        <button class="mini" data-mem="remove" data-g="${g.id}" data-uid="${esc(m.duolingoUserId)}" title="Убрать из группы">✕</button>
      </div>`,
        )
        .join("")
    : '<div class="muted">Участников нет</div>';
  return `<div class="group-card">
    <div class="group-h">
      <b>${esc(g.name)}</b> ${g.isPrivate ? "🔒" : ""}
      <div class="sub">${info}</div>
    </div>
    <div class="group-act">
      <button class="mini" data-gact="rename" data-g="${g.id}" title="Переименовать">✏️</button>
      <button class="mini" data-gact="privacy" data-g="${g.id}" data-p="${g.isPrivate ? 1 : 0}" title="Приватность: ${g.isPrivate ? "включена" : "выключена"}">${g.isPrivate ? "🔒" : "🔓"}</button>
      <button class="mini" data-gact="add" data-g="${g.id}" title="Добавить участника">＋ участник</button>
      <button class="mini" data-gact="delete" data-g="${g.id}" title="Удалить группу">🗑</button>
    </div>
    <div class="members">${members}</div>
  </div>`;
}

async function renderLinks() {
  const c = content();
  c.innerHTML = '<p class="muted">Загрузка…</p>';
  const [groups, sugg] = await Promise.all([
    fetchGroups(""),
    api("/admin/api/link-suggestions"),
  ]);
  const suggHtml = (sugg.suggestions || []).length
    ? (sugg.suggestions || [])
        .map((s) => {
          const chips = s.ids
            .map((id, i) => {
              const label = (s.labels && s.labels[i]) || id;
              const hasName = label !== id;
              let disp = esc(label);
              if (s.common) {
                const idx = label.toLowerCase().indexOf(s.common.toLowerCase());
                if (idx >= 0) {
                  disp =
                    esc(label.slice(0, idx)) +
                    '<b class="hit">' +
                    esc(label.slice(idx, idx + s.common.length)) +
                    "</b>" +
                    esc(label.slice(idx + s.common.length));
                }
              }
              const who = hasName
                ? `<a class="lnk" href="https://www.duolingo.com/profile/${encodeURIComponent(label)}" target="_blank" rel="noopener">${disp}</a>`
                : disp;
              return who + ` <small class="sub">${esc(id)}</small>`;
            })
            .join(" ↔ ");
          return `<div class="sugg-row">
            <span class="sugg-k">${s.kind === "names" ? "Имена" : s.kind === "installs" ? "Установки" : "Связи"}</span>
            <span class="sugg-who">${chips}</span>
            <span class="muted sugg-why">${esc(s.label)}</span>
            <button class="mini" data-sugg="link" data-pair="${esc(s.pairKey)}" data-ids="${esc(s.ids.join(","))}" title="Создать группу из этой пары">Связать</button>
            <button class="mini" data-sugg="ignore" data-pair="${esc(s.pairKey)}" title="Больше не предлагать">✕</button>
          </div>`;
        })
        .join("")
    : '<p class="muted">Подсказок нет.</p>';
  c.innerHTML = `
    <div class="toolbar">
      <button id="g-create" class="primary">＋ Создать группу</button>
      <span class="muted">Групп: ${groups.length}</span>
    </div>
    <div class="sugg-box">
      <div class="sec-h">Предложения связей</div>
      ${suggHtml}
    </div>
    <div class="groups">${groups.length ? groups.map((g) => groupCard(g)).join("") : '<p class="muted center">Групп пока нет</p>'}</div>`;
  $("#g-create").addEventListener("click", () => groupEditModal(null));
  c.querySelectorAll("[data-gact]").forEach((b) => b.addEventListener("click", () => onGroupAction(b.dataset)));
  c.querySelectorAll("[data-mem]").forEach((b) =>
    b.addEventListener("click", () => {
      api("/admin/api/link-group/member", {
        method: "POST",
        body: JSON.stringify({ id: Number(b.dataset.g), duolingoUserId: b.dataset.uid, op: "remove" }),
      }).then(renderLinks);
    }),
  );
  c.querySelectorAll("[data-sugg]").forEach((b) =>
    b.addEventListener("click", async () => {
      const pair = b.dataset.pair;
      if (b.dataset.sugg === "ignore") {
        await api("/admin/api/link-suggestion/ignore", { method: "POST", body: JSON.stringify({ pairKey: pair }) });
        renderLinks();
        return;
      }
      // «Связать» — создаём группу из пары и прячем подсказку
      const ids = b.dataset.ids.split(",").filter(Boolean);
      const label = pair.replace(/^[a-z]+:/, "").split("|").map((x) => x.slice(0, 6)).join(" + ");
      const res = await api("/admin/api/link-group/create", {
        method: "POST",
        body: JSON.stringify({ name: "Связь: " + label, isPrivate: false }),
      });
      if (res.id) {
        for (const id of ids) {
          await api("/admin/api/link-group/member", {
            method: "POST",
            body: JSON.stringify({ id: res.id, duolingoUserId: id, op: "add" }),
          });
        }
      }
      await api("/admin/api/link-suggestion/ignore", { method: "POST", body: JSON.stringify({ pairKey: pair }) });
      renderLinks();
    }),
  );
}

function groupEditModal(g) {
  const ov = modal(`
    <h2>${g ? "Группа" : "Новая группа"}</h2>
    <label>Название<input id="g-name" value="${esc(g ? g.name : "")}" placeholder="Например: один человек"></label>
    <label class="row"><input id="g-private" type="checkbox" ${g && g.isPrivate ? "checked" : ""}> Приватная (только для меня)</label>
    <div class="modal-act">
      <button id="g-cancel">Отмена</button>
      <button id="g-save" class="primary">Сохранить</button>
    </div>
    <div id="g-msg" class="msg"></div>`);
  $("#g-cancel").addEventListener("click", () => ov.remove());
  $("#g-save").addEventListener("click", async () => {
    const name = $("#g-name").value.trim();
    if (!name) {
      $("#g-msg").className = "msg error";
      $("#g-msg").textContent = "Укажите название.";
      return;
    }
    const payload = { name, isPrivate: $("#g-private").checked };
    const res = g
      ? await api("/admin/api/link-group/update", { method: "POST", body: JSON.stringify({ id: g.id, ...payload }) })
      : await api("/admin/api/link-group/create", { method: "POST", body: JSON.stringify(payload) });
    if (res.unauthorized || res.error) {
      $("#g-msg").className = "msg error";
      $("#g-msg").textContent = "Не сохранено: " + (res.error || "нет доступа");
      return;
    }
    ov.remove();
    renderLinks();
  });
}

function memberAddModal(groupId) {
  const ov = modal(`
    <h2>Добавить участника</h2>
    <label>ID или username<input id="gm-id" placeholder="например githubVidrimers или 147873060492980"></label>
    <div class="modal-act">
      <button id="gm-cancel">Отмена</button>
      <button id="gm-add" class="primary">Добавить</button>
    </div>
    <div id="gm-msg" class="msg"></div>`);
  $("#gm-cancel").addEventListener("click", () => ov.remove());
  $("#gm-add").addEventListener("click", async () => {
    const v = $("#gm-id").value.trim();
    if (!v) return;
    let uid = v;
    if (!/^\d+$/.test(v)) {
      const d = await api("/admin/api/users?q=" + encodeURIComponent(v));
      const hit = (d.rows || []).find((r) => r.username.toLowerCase() === v.toLowerCase());
      if (!hit) {
        $("#gm-msg").className = "msg error";
        $("#gm-msg").textContent = "Не нашёл пользователя с таким ником.";
        return;
      }
      uid = hit.duolingoUserId;
    }
    const res = await api("/admin/api/link-group/member", {
      method: "POST",
      body: JSON.stringify({ id: Number(groupId), duolingoUserId: uid, op: "add" }),
    });
    if (res.unauthorized || res.error) {
      $("#gm-msg").className = "msg error";
      $("#gm-msg").textContent = "Не добавлено: " + (res.error || "нет доступа");
      return;
    }
    ov.remove();
    renderLinks();
  });
}

function onGroupAction(ds) {
  const id = Number(ds.g);
  if (ds.gact === "rename") {
    fetchGroups("").then((gs) => groupEditModal(gs.find((x) => x.id === id)));
  } else if (ds.gact === "privacy") {
    api("/admin/api/link-group/update", {
      method: "POST",
      body: JSON.stringify({ id, isPrivate: ds.p !== "1" }),
    }).then(renderLinks);
  } else if (ds.gact === "add") {
    memberAddModal(id);
  } else if (ds.gact === "delete") {
    if (!confirm("Удалить группу и все связи в ней?")) return;
    api("/admin/api/link-group/delete", { method: "POST", body: JSON.stringify({ id }) }).then(renderLinks);
  }
}

async function openLinksForUser(duolingoUserId) {
  const [groups, mine] = await Promise.all([fetchGroups(""), fetchGroups(duolingoUserId)]);
  const mineIds = new Set(mine.map((g) => g.id));
  const rows = groups
    .map(
      (g) => `<label class="row">
        <input type="checkbox" data-gid="${g.id}" ${mineIds.has(g.id) ? "checked" : ""}>
        ${esc(g.name)} ${g.isPrivate ? "🔒" : ""}
      </label>`,
    )
    .join("");
  const ov = modal(`
    <h2>Связи пользователя</h2>
    <div class="muted mono">${esc(duolingoUserId)}</div>
    ${rows || '<p class="muted">Групп нет — создайте их во вкладке «Связи».</p>'}
    <div class="modal-act">
      <button id="u-close">Закрыть</button>
      <button id="u-save" class="primary">Сохранить</button>
    </div>`);
  $("#u-close").addEventListener("click", () => ov.remove());
  $("#u-save").addEventListener("click", async () => {
    const boxes = ov.querySelectorAll("input[data-gid]");
    for (const b of boxes) {
      const should = b.checked;
      const was = mineIds.has(Number(b.dataset.gid));
      if (should !== was) {
        await api("/admin/api/link-group/member", {
          method: "POST",
          body: JSON.stringify({ id: Number(b.dataset.gid), duolingoUserId, op: should ? "add" : "remove" }),
        });
      }
    }
    ov.remove();
    render();
  });
}

// ─────────────────────── загрузка ───────────────────────

async function boot() {
  const m = location.hash.match(/code=([A-Za-z0-9_\-]+)/);
  if (m) {
    const r = await api("/admin/api/login", { method: "POST", body: JSON.stringify({ code: m[1] }) });
    history.replaceState(null, "", location.pathname);
    if (r.unauthorized || r.error) {
      show("login");
      setMsg("Код не подошёл или истёк. Запросите новый в боте.", true);
      return;
    }
  }
  const s = await api("/admin/api/session");
  if (s.unauthorized) {
    show("login");
    return;
  }
  show("app");
  if (s.sortPrefs) state.sort = s.sortPrefs;
  $("#who").innerHTML = '<button id="logout-all" title="Завершить все веб-сессии">Выйти</button>';
  $("#logout-all").addEventListener("click", async () => {
    if (!confirm("Завершить все веб-сессии?")) return;
    await api("/admin/api/logout", { method: "POST" });
    location.reload();
  });
  render();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("#code").value.trim();
  if (!code) return;
  setMsg("Проверяю…");
  const r = await api("/admin/api/login", { method: "POST", body: JSON.stringify({ code }) });
  if (r.unauthorized || r.error) {
    setMsg(
      r.error === "too_many_attempts" ? "Слишком много попыток — подождите 10 минут." : "Код не подошёл или истёк.",
      true,
    );
    return;
  }
  location.reload();
});

document.addEventListener("click", (e) => {
  const srt = e.target.closest(".sortable");
  if (srt) {
    onSortClick(srt);
    return;
  }
  const sec = e.target.closest(".sec");
  if (sec) {
    document.querySelectorAll(".sec").forEach((x) => x.classList.remove("active"));
    sec.classList.add("active");
    state.sec = sec.dataset.sec;
    state.page = 1;
    render();
    return;
  }
  const tab = e.target.closest("#tabs .tab");
  if (tab) {
    document.querySelectorAll("#tabs .tab").forEach((x) => x.classList.remove("active"));
    tab.classList.add("active");
    state.tab = tab.dataset.tab;
    state.page = 1;
    render();
  }
});

boot();
