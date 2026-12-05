// Админка: вход по одноразовому коду, дальше всё через /admin/api/*.
// Идентичности в клиенте нет — права проверяет только сервер.
"use strict";

const $ = (sel) => document.querySelector(sel);
const state = { tab: "all", page: 1, q: "" };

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

function show(view) {
  $("#login").classList.toggle("hidden", view !== "login");
  $("#app").classList.toggle("hidden", view !== "app");
}

function setMsg(text, isError) {
  const el = $("#login-msg");
  el.textContent = text || "";
  el.className = "msg" + (isError ? " error" : "");
}

// ─────────────────────── список пользователей ───────────────────────

function userRowHtml(r) {
  const name = r.username
    ? `<a class="lnk" href="https://www.duolingo.com/profile/${encodeURIComponent(r.username)}" target="_blank" rel="noopener">${esc(r.username)}</a>`
    : `<span class="muted">—</span>`;
  const marks =
    (r.suspicious ? '<span class="mark sus" title="Сомнительный">⚠</span>' : "") +
    (r.banned ? '<span class="mark ban" title="Забанен">🚫</span>' : "");
  const tg = r.tgUserId
    ? `<span title="id ${esc(r.tgUserId)}">${esc(r.tgUsername || r.tgUserId)}</span>`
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
      <button class="mini" data-act="edit" data-id="${esc(r.duolingoUserId)}">✏️</button>
      ${
        r.tgUserId
          ? r.banned
            ? `<button class="mini" data-act="unban" data-tg="${esc(r.tgUserId)}" title="Разбанить">✅</button>`
            : `<button class="mini" data-act="ban" data-tg="${esc(r.tgUserId)}" title="Забанить">🚫</button>`
          : ""
      }
    </td>
  </tr>`;
}

async function renderUsers() {
  const c = $("#content");
  c.innerHTML = '<p class="muted">Загрузка…</p>';
  const qs = new URLSearchParams({ tab: state.tab, page: String(state.page), q: state.q });
  const d = await api("/admin/api/users?" + qs.toString());
  if (d.unauthorized) {
    show("login");
    return;
  }
  if (d.error) {
    c.innerHTML = '<p class="msg error">Ошибка загрузки: ' + esc(d.error) + "</p>";
    return;
  }
  const pages = Math.max(1, Math.ceil(d.total / d.limit));
  const rows = d.rows.length
    ? d.rows.map(userRowHtml).join("")
    : `<tr><td colspan="8" class="muted center">Пусто</td></tr>`;
  c.innerHTML = `
    <div class="toolbar">
      <input id="q" type="search" placeholder="Поиск: ник, id, tg, заметка" value="${esc(state.q)}">
      <button id="q-go">Найти</button>
      <span class="muted">Всего: ${d.total}</span>
    </div>
    <table class="grid">
      <thead><tr>
        <th>Пользователь</th><th>Тг</th><th>Версия</th><th>Сборка</th>
        <th>Первый вход</th><th></th><th>Заметка</th><th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="pager">
      <button class="mini" data-page="${state.page - 1}" ${state.page <= 1 ? "disabled" : ""}>←</button>
      <span>${state.page} / ${pages}</span>
      <button class="mini" data-page="${state.page + 1}" ${state.page >= pages ? "disabled" : ""}>→</button>
    </div>`;

  $("#q-go").addEventListener("click", () => {
    state.q = $("#q").value.trim();
    state.page = 1;
    renderUsers();
  });
  $("#q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("#q-go").click();
  });
  c.querySelectorAll("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      const p = Number(b.dataset.page);
      if (p >= 1 && p <= pages) {
        state.page = p;
        renderUsers();
      }
    }),
  );
  c.querySelectorAll("[data-act]").forEach((b) =>
    b.addEventListener("click", () => onRowAction(b.dataset)),
  );
}

function onRowAction(ds) {
  if (ds.act === "edit") {
    openEdit(ds.id);
  } else if (ds.act === "ban") {
    if (!confirm("Забанить пользователя " + ds.tg + "?")) return;
    api("/admin/api/user/ban", { method: "POST", body: JSON.stringify({ tgUserId: ds.tg }) }).then(renderUsers);
  } else if (ds.act === "unban") {
    api("/admin/api/user/unban", { method: "POST", body: JSON.stringify({ tgUserId: ds.tg }) }).then(renderUsers);
  }
}

// ───────────────────────── модалка правки ─────────────────────────

async function openEdit(id) {
  const r = await api("/admin/api/user?id=" + encodeURIComponent(id));
  if (r.unauthorized) {
    show("login");
    return;
  }
  if (r.error) {
    alert("Не удалось загрузить пользователя: " + r.error);
    return;
  }
  const ov = document.createElement("div");
  ov.className = "overlay";
  ov.innerHTML = `
    <div class="modal">
      <h2>Пользователь</h2>
      <div class="muted mono">${esc(r.duolingoUserId)}</div>
      <label>Username (ссылка на профиль)<input id="m-username" value="${esc(r.username)}" placeholder="duolingo username"></label>
      <label>Заметка админа<textarea id="m-note" rows="3" placeholder="Например: похож на второй аккаунт">${esc(r.note)}</textarea></label>
      <label class="row"><input id="m-sus" type="checkbox" ${r.suspicious ? "checked" : ""}> Сомнительный</label>
      <div class="modal-act">
        <button id="m-cancel">Отмена</button>
        <button id="m-save" class="primary">Сохранить</button>
      </div>
      <div id="m-msg" class="msg"></div>
    </div>`;
  document.body.appendChild(ov);
  const close = () => ov.remove();
  ov.addEventListener("click", (e) => {
    if (e.target === ov) close();
  });
  $("#m-cancel").addEventListener("click", close);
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
    close();
    renderUsers();
  });
}

// ─────────────────────────── загрузка ───────────────────────────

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
  $("#who").innerHTML = '<button id="logout-all" title="Завершить все веб-сессии">Выйти</button>';
  $("#logout-all").addEventListener("click", async () => {
    if (!confirm("Завершить все веб-сессии?")) return;
    await api("/admin/api/logout", { method: "POST" });
    location.reload();
  });
  renderUsers();
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = $("#code").value.trim();
  if (!code) return;
  setMsg("Проверяю…");
  const r = await api("/admin/api/login", { method: "POST", body: JSON.stringify({ code }) });
  if (r.unauthorized || r.error) {
    setMsg(
      r.error === "too_many_attempts"
        ? "Слишком много попыток — подождите 10 минут."
        : "Код не подошёл или истёк.",
      true,
    );
    return;
  }
  location.reload();
});

document.addEventListener("click", (e) => {
  const t = e.target.closest(".tab");
  if (!t) return;
  document.querySelectorAll(".tab").forEach((x) => x.classList.remove("active"));
  t.classList.add("active");
  state.tab = t.dataset.tab;
  state.page = 1;
  if (state.tab === "links") {
    $("#content").innerHTML = '<p class="muted">Раздел «Связи» подключается следующим шагом.</p>';
    return;
  }
  renderUsers();
});

boot();
