// ==UserScript==
// @name         Duolingo Helper
// @namespace    https://github.com/Vidrimers/Duolingo-helper
// @version      2026.12.19
// @description  Follow-back check for Duolingo profiles. Panel, badges, cache. / Проверка взаимной подписки на профилях Duolingo.
// @author       Vidrimers
// @license      CC BY-NC-ND 4.0
// @homepageURL  https://github.com/Vidrimers/Duolingo-helper
// @supportURL   https://github.com/Vidrimers/Duolingo-helper/issues
// @antifeature  trackUser
// @match        *://*.duolingo.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_listValues
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      raw.githubusercontent.com
// @connect      cdn.jsdelivr.net
// @connect      api.github.com
// @connect      goals-api.duolingo.com
// @connect      www.duolingo.com
// @connect      stories.duolingo.com
// @connect      duolingo-leaderboards-prod.duolingo.com
// @connect      localhost
// @connect      89.124.70.156
// @run-at       document-end
// @noframes
// @updateURL    https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/refs/heads/master/duo-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/refs/heads/master/duo-helper.user.js
// ==/UserScript==

(function () {
  "use strict";

  // ========== КОНСТАНТЫ ==========
  const API = {
    users: "https://www.duolingo.com/2017-06-30/users",
    friends: "https://www.duolingo.com/2017-06-30/friends",
  };
  const STORAGE_KEY = "dh_data";
  const MARKER_ATTR = "data-dh-marked";
  const HOST_ID = "dh-root-host";
  const BOT_API = "http://89.124.70.156:3777";
// маркер сборки: prepare-gf.mjs заменяет "github" на "public" для копии с площадок
const BUILD_KIND = "github";

  // локальная дата (YYYY-MM-DD) — не UTC, чтобы «сегодня» считалось по времени пользователя
  function localDateStr(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  // ========== ХРАНИЛИЩЕ ==========
  // ========== ХРАНИЛИЩЕ (всё per-account, включая настройки) ==========
  const ACCOUNT_FIELDS = [
    "settings",
    "followCache",
    "me",
    "actionLog",
    "excludeList",
    "blockList",
    "friendSnapshots",
    "friendChanges",
    "friendChangesUnread",
    "userTags",
    "stats",
    "privacySnapshot",
  ];

  // ========== i18n ==========
  // Язык интерфейса: "ru" | "en". Миграция: у аккаунтов, созданных до появления
  // настройки, lang не сохранён → "ru"; новые аккаунты получают "en" в emptyAccount.
  // defaultSettings() lang НЕ содержит намеренно — иначе спред при загрузке слота
  // затрёт «не выбрано» и старые аккаунты молча переключатся на en.
  const I18N = {
    ru: {
      "lang.changed": "Язык интерфейса изменён",
      // вкладки
      "tab.check": "👤 Проверка",
      "tab.friends": "👥 Друзья",
      "tab.tools": "🧰 Инструменты",
      "tab.settings": "⚙️ Настройки",
      // вкладка «Проверка»
      "check.title": "Текущий профиль",
      "check.openProfile": "Открой профиль пользователя",
      "check.openProfileSub": "Скрипт покажет, подписан ли он на тебя в ответ.",
      "check.placeholder": "username для проверки",
      "check.btn": "Проверить",
      "check.manualTitle": "Ручная проверка",
      "check.recheck": "🔄 Перепроверить",
      "check.copy": "📋 Копировать",
      "check.refresh": "🔄 Обновить",
      "check.needUsername": "Укажи username",
      "check.noUsername": "Нет username для проверки",
      "check.checking": "Проверяем @{u}…",
      "check.apiCall": "Запрос к API Duolingo",
      "check.checkingBadge": "Проверка @{u}…",
      "check.ownProfile": "Это твой профиль",
      "check.ownProfileSub": "Нельзя быть подписанным на самого себя — проверка не нужна.",
      "check.noMe": "Не удалось определить твой аккаунт. Выполнен вход?",
      "check.notFound": "Пользователь @{u} не найден",
      "check.error": "Ошибка",
      "check.errorTitle": "Ошибка проверки",
      "check.yesStatus": "{who} ПОДПИСАН(А) на вас",
      "check.noStatus": "{who} НЕ подписан(а) на вас",
      "check.checkedAt": "@{u} · проверено {time}",
      "check.yesBadge": "Подписан(а) на вас",
      "check.noBadge": "Не подписан(а) на вас",
      "check.autoOff": "Автопроверка выключена — нажми «Проверить»",
      "check.autoOffBadge": "автопроверка выключена",
      "check.copyYes": "подписан(а) на вас",
      "check.copyNo": "НЕ подписан(а) на вас",
      "check.copyText": "@{u}: {status} (проверено {time})",
      "check.noData": "Нет данных проверки",
      "check.copied": "Скопировано",
      "check.copyFailed": "Не удалось скопировать",
      // вкладка «Друзья»
      "friends.search": "Поиск по имени",
      "friends.load": "Обновить",
      "friends.history": "История",
      "friends.exclude": "Исключения",
      "friends.blocks": "Блоки",
      "friends.changes": "Изменения",
      "friends.back": "← Друзья",
      "friends.fAll": "Все",
      "friends.fNobody": "❌ Не подписаны",
      "friends.fMutual": "✅ Взаимно",
      "friends.fActivity": "📊 Активность",
      "friends.unfAll": "Отписаться от всех",
      "friends.unfNonf": "Отписаться от неподписанных",
      "friends.scan": "Проверить активность",
      "friends.stop": "Стоп",
      "friends.unfInactive": "Отписаться от неактивных",
      "friends.blockInactive": "Заблокировать неактивных",
      "friends.needScan": "Сначала пройди «Проверить активность»",
      "friends.sortXpDesc": "Больше XP",
      "friends.sortXpAsc": "Меньше XP",
      "friends.sortStreakDesc": "Больше дней",
      "friends.sortStreakAsc": "Меньше дней",
      "friends.sortNameAsc": "По имени A→Z",
      "friends.sortNameDesc": "По имени Z→A",
      "friends.countInactive": "Показано: {shown} · проверяется: {base} (подписки ∪ подписчики)",
      "friends.countFollowing": "Показано: {shown} · всего: {n} подписок",
      // исключения и блоки
      "excl.empty": "Исключений нет",
      "excl.count": "Исключений: {n}",
      "excl.remove": "Убрать",
      "excl.removed": "Убран из исключений",
      "excl.added": "В исключениях",
      "excl.addTitle": "В исключения (не трогать при массовых действиях)",
      "excl.rmTitle": "Убрать из исключений",
      "blocks.empty": "Блок-лист пуст",
      "blocks.count": "Заблокировано: {n}",
      "blocks.unblock": "Разблокировать",
      "blocks.unblocked": "Разблокирован {u}",
      "blocks.unblockFailed": "Не удалось разблокировать",
      // история действий
      "hist.empty": "История пуста",
      "hist.title": "История действий",
      "hist.clear": "Очистить",
      "hist.clearConfirm": "Очистить всю историю действий?",
      "hist.cleared": "История очищена",
      "hist.undo": "Вернуть",
      "hist.undone": "Возвращено",
      "hist.undoFailed": "Не удалось вернуть",
      "hist.unfNonf": "Отписка от неподписанных",
      "hist.blockInactive": "Блокировка неактивных",
      "hist.unfOne": "Отписка от {u}",
      "hist.blockOne": "Блокировка {u}",
      "hist.action": "действие",
      // изменения
      "chg.empty": "Изменений пока нет — обнови список друзей ещё раз, чтобы появилось сравнение",
      "chg.unfollowedYou": "отписался от тебя",
      "chg.followedYou": "подписался на тебя",
      "chg.youUnfollowed": "ты отписался",
      "chg.youBlocked": "ты заблокировал",
      "chg.youFollowed": "ты подписался",
      "chg.rename": "имя: {from} → {to}",
      "chg.count": "Изменений: {n}",
      "chg.clearConfirm": "Очистить все изменения?",
      "chg.cleared": "Изменения очищены",
      // массовые действия
      "m.titleUnfNonf": "Отписка от неподписанных",
      "m.titleUnfAll": "Отписка от всех",
      "m.titleUnfInactive": "Отписка от неактивных",
      "m.titleBlock": "Блокировка неактивных",
      "m.noneNonf": "Нет «неподписанных» в списке",
      "m.confirmNonf": "Отписаться от {n} пользователей, которые не подписаны на вас?",
      "m.noneAll": "Нет подписок для отписки",
      "m.confirmAll": "Отписаться от {n} пользователей? Исключения (🛡) не тронем.",
      "m.confirmAll2": "Точно отписаться от {n} человек? Это действие нельзя отменить одной кнопкой (undo есть в «Истории»).",
      "m.confirmTitle": "Подтверждение",
      "m.needScan": "Сначала проверь активность",
      "m.confirmInactive": "Отписаться от {n} неактивных подписок (порог {d} дн.)?",
      "m.confirmBlock": "Заблокировать {n} неактивных подписок (порог {d} дн.)?",
      "m.progressUnf": "Отписка {i}/{n}…",
      "m.progressAll": "Отписка от всех {i}/{n}…",
      "m.progressInactive": "Отписка от неактивных {i}/{n}…",
      "m.progressBlock": "Блокировка {i}/{n}…",
      "m.logNonf": "отписка от {n} неподписанных",
      "m.logAll": "отписка от {n} пользователей",
      "m.logInactive": "отписка от {n} неактивных",
      "m.logBlock": "блокировка {n} неактивных",
      "m.doneUnf": "Отписался от {ok} / {n}",
      "m.doneAll": "Отписался от всех: {ok} / {n}",
      "m.doneInactive": "Отписался от неактивных: {ok} / {n}",
      "m.doneBlock": "Заблокировано: {ok} / {n}",
      "m.toastUnf": "✓ Отписка завершена: {n}",
      "m.toastInactive": "✓ Отписка от неактивных: {n}",
      "m.toastBlock": "✓ Блокировка: {n}",
      // строки списка друзей
      "f.empty": "Пусто",
      "f.days": "{n} дн.",
      "f.idle0": "0 дн.",
      "f.rowInfo": "{streak} · XP {xp} · без активности {idle}",
      "f.tagTitle": "Метка",
      "f.blockTitle": "Заблокировать",
      "f.unfTitle": "Отписаться",
      "f.unfDone": "Отписался от {u}",
      "f.unfFailed": "Не удалось отписаться",
      "f.blockConfirm": "Заблокировать {u}?",
      "f.blockDone": "Заблокирован {u}",
      "f.blockFailed": "Не удалось заблокировать",
      "f.loading": "Загрузка друзей…",
      "f.notLoggedIn": "Не выполнен вход",
      "f.loadFailed": "Не удалось загрузить друзей",
      "f.error": "Ошибка: {msg}",
      // общий confirm-диалог
      "ui.confirmTitle": "Подтверждение",
      "ui.cancel": "Отмена",
      "ui.yes": "Да",
      // проверка активности
      "s.scanBtnOff": "Кнопка заработает после полной проверки активности",
      "s.sortOff": "Сортировка заработает после полной проверки активности",
      "s.needList": "Сначала обнови список друзей",
      "s.progress": "Проверка активности {done}/{n}…",
      "s.done": "Проверено: {n} · неактивных: {dead} (порог {d} дн.)",
      "s.stopped": "Проверка остановлена на {done}/{n} · неактивных: {dead}",
      "s.toastDone": "✓ Активность проверена: {n} неактивных",
      "s.toastStopped": "Проверка остановлена",
      "s.toastStop": "Проверка активности остановлена",
      // метки
      "tags.title": "Метки",
      "tags.forProfile": "Метка для профиля",
      "tags.forUser": "Метка для @{u}",
      "tags.text": "Текст",
      "tags.color": "Цвет",
      "tags.note": "Заметка",
      "tags.saveBtn": "Сохранить метку",
      "tags.people": "Люди с метками",
      "tags.back": "← Назад",
      "tags.editorTitle": "🏷 Метка",
      "tags.remove": "Убрать",
      "tags.cancel": "Отмена",
      "tags.save": "Сохранить",
      "tags.removed": "Метка убрана",
      "tags.saved": "Метка сохранена",
      "tags.empty": "Меток пока нет",
      "tags.editTitle": "Изменить метку",
      "tags.delTitle": "Удалить метку",
      "tags.delConfirm": "Удалить метку с {u}?",
      "tags.delConfirmTitle": "Удаление метки",
      "tags.deleted": "Метка удалена",
      "tags.needProfile": "Сначала открой профиль пользователя",
      // вкладка «Инструменты»: общее
      "tool.riskNote": "Функции этого раздела вмешиваются в механику Duolingo — используй на свой страх и риск, возможна блокировка аккаунта.",
      "tool.hearts": "Защита сердец",
      "tool.heartsBlock": "Блокировать списание сердец",
      "tool.heartsDesc": "Не даёт Duolingo уменьшать сердца при ошибках в уроках",
      "tool.heartsStatus": "Статус: ",
      "tool.lessons": "Уроки",
      "tool.short": "Короткие уроки",
      "tool.shortDesc": "Вместо полного урока 1–2 простых задания",
      "tool.solver": "Автосолвер",
      "tool.solverDesc": "Сам подставляет ответы в уроках",
      "tool.stories": "Короткие stories",
      "tool.storiesDesc": "Убирает вопросы и диалоги, оставляет заголовки",
      "tool.solveNow": "Решить сейчас",
      "tool.ap": "Автопрактика",
      "tool.apDesc": "Решает уроки подряд без участия",
      "tool.apCountTitle": "Количество уроков",
      "tool.start": "Старт",
      "tool.stop": "Стоп",
      "tool.xp": "XP / буст",
      "tool.xpDesc": "Накрутка XP (реальное начисление). Поле — цель в XP.",
      "tool.xpNote2": "Stories — истории Duolingo; за «пройденную» историю реально дают XP.",
    "tool.streakSaver": "Не терять стрик",
    "tool.streakSaverDesc": "Автоматически поддерживает серию: если за день не было XP, бот начислит минимум к концу дня.",
    "tool.streakSaverOn": "«Не терять стрик» включён",
    "tool.streakSaverOff": "«Не терять стрик» выключен",
    "tool.autoDailyQuest": "Авто Daily квест",
    "tool.autoDailyQuestDesc": "Раз в день в 19:00 бот сам закрывает daily-квест (как «Не терять стрик»).",
    "tool.autoDailyQuestOn": "«Авто Daily квест» включён",
    "tool.autoDailyQuestOff": "«Авто Daily квест» выключен",
      "tool.quests": "Квесты",
      "tool.questsDesc": "Инъекция прогресса в daily / monthly квесты.",
      "tool.questClaimAll": "Забрать все",
      "tool.gems": "Гемы (алмазы)",
      "tool.gemsDesc": "Сбор rewardBundles (SKILL_COMPLETION).",
      "tool.gemsOnce": "Собрать",
      "tool.gemsFarm": "Фарм",
      "tool.gemsFastTitle": "8 потоков одновременно — быстрее, но опаснее (rate limit)",
      "tool.gemsFastNote": "* Фарм ×8 — 8 параллельных запросов. Быстрее, но выше риск rate limit.",
      "tool.freeMax": "Free Max / Super",
      "tool.freeMaxDesc": "Подмена ответа GET /users — клиент видит Super/Max. Разблокирует клиентские функции, серверную подписку не даёт.",
      "tool.freeMaxLabel": "Free Max / Super",
      "tool.freeMaxSub": "Подменяет hasPlus и gold_subscription",
      "tool.stk": "Streak",
      "tool.stkDesc": "Восстановление/накрутка дней серии через подмену дат в sessions.",
      "tool.stkRun": "Накрутить дни",
      "tool.lb": "Лига",
      "tool.lbDesc": "Таблица лиги, вступление и накрутка до целевого места.",
      "tool.lbTable": "Таблица",
      "tool.lbJoin": "Вступить",
      "tool.lbFarm": "Фарм до места",
      // защита сердец / уроки
      "heart.synced": "Сердца синхронизированы с сервером: {n}",
      "heart.on": "Защита сердец включена",
      "heart.off": "Защита сердец выключена",
      "lesson.on": "Короткие уроки включены",
      "lesson.off": "Короткие уроки выключены",
      "lesson.solverOn": "Автосолвер включён",
      "lesson.solverOff": "Автосолвер выключен",
      "lesson.storiesOn": "Короткие stories включены",
      "lesson.storiesOff": "Короткие stories выключены",
      "lesson.state": "короткие уроки: {a} · автосолвер: {b} · stories: {c}",
      "lesson.onWord": "вкл",
      "lesson.offWord": "выкл",
      "lesson.solveSent": "Отправлен solve…",
      "lesson.solveTry": "Автосолвер: пробую решить",
      // автопрактика
      "ap.running": "Автопрактика уже идёт",
      "ap.start": "Автопрактика: старт ({n} уроков)",
      "ap.progress": "Урок {done} / {target}…",
      "ap.done": "Готово: {n} уроков",
      "ap.doneToast": "✓ Автопрактика завершена",
      "ap.stopped": "Остановлено",
      "ap.stopToast": "Автопрактика остановлена",
      "ap.timeout": "Таймаут — урок не загрузился",
      // квесты
      "quest.loading": "Загрузка {label}…",
      "quest.readyEmpty": "{label}: готово (0)",
      "quest.nothing": "{label}: нечего забирать",
      "quest.inject": "{label}: инъекция {n}…",
      "quest.ready": "{label}: готово ({n})",
      "quest.metrics": "✓ {label}: {n} метрик",
      "quest.error": "Ошибка квестов",
      "quest.monthlyEmpty": "Нет незакрытых monthly-квестов",
      "quest.claim": "Получить",
      "quest.claimed": "✓ Получено",
      "quest.claimLoad": "Загрузка monthly…",
      "quest.monthlyCount": "Monthly: {n} шт.",
      "quest.errorMonthly": "Ошибка monthly",
      "quest.nothingShort": "Нечего забирать",
      "quest.claimProgress": "Забор {i}/{n}…",
      "quest.claimedCount": "Забрано: {ok}/{n}",
      "quest.claimedToast": "✓ Забрано квестов: {n}",
      // гемы
      "gems.search": "Поиск наград…",
      "gems.none": "Нет свободных наград",
      "gems.noneToast": "Нет свободных gem-наград",
      "gems.collected": "Собрано: {ok}/{total} ({gained}) · баланс: {balance}",
      "gems.toast": "✓ Наград: {n}",
      "gems.error": "Ошибка сбора гемов",
      "gems.farm": "Фарм…",
      "gems.farmPlus": "Фарм… + {n}",
      "gems.farmStop": "Фарм стоп · {n} · баланс: {balance}",
      "gems.farmDone": "✓ Собрано гемов: {n}",
      "gems.farmEnd": "Фарм завершён",
      "gems.farmStopped": "Фарм гемов остановлен",
      "gems.farm8": "Фарм ×8…",
      "gems.farm8Plus": "Фарм ×8… + {n}",
      "gems.farm8Stop": "Фарм ×8 стоп · {n} · баланс: {balance}",
      // streak
      "stk.prep": "Подготовка…",
      "stk.day": "День {i}/{n}… (+{ok})",
      "stk.sessionErr": "Ошибка создания сессии (HTTP {code}), пауза…",
      "stk.partial": "+{ok} дн. (из {n})",
      "stk.done": "Готово: +{ok} дн.",
      "stk.toast": "✓ Streak накручен на {n}",
      "stk.failToast": "Не удалось накрутить",
      "stk.error": "Ошибка streak",
      "stk.stopped": "Накрутка streak остановлена",
      // лига
      "lb.noData": "Нет данных — возможно, ты не в лиге",
      "lb.you": "ты",
      "lb.summary": "{tier} · моё место: {rank} · XP: {xp}",
      "lb.promo": " · повышение",
      "lb.demo": " · понижение",
      "lb.loading": "Загрузка лиги…",
      "lb.noLeague": "Нет активной лиги",
      "lb.notIn": "Не в лиге или нет данных",
      "lb.error": "Ошибка загрузки лиги",
      "lb.joining": "Вступление в лигу…",
      "lb.checkTable": "Проверь таблицу лиги",
      "lb.joinSent": "Запрос на вступление отправлен",
      "lb.joinFailed": "Не удалось вступить в лигу",
      "lb.farmTo": "Фарм до места #{n}…",
      "lb.noLeagueJoin": "Нет лиги — пробую вступить…",
      "lb.massAdd": "➕ Добавить всех",
      "lb.massUnf": "✕ Отписаться от всех",
      "lb.addTitle": "Отправить заявку в друзья",
      "lb.unfTitle": "Отписаться",
      "lb.unfAsk": "Отписаться от {u}?",
      "lb.sent": "✓ Заявка отправлена",
      "lb.sendFail": "Не удалось отправить заявку",
      "lb.unfDone": "✓ Отписался",
      "lb.massAddAsk": "Отправить заявки в друзья всем из лиги ({n} чел.)?",
      "lb.massAddNone": "Добавлять некого — все уже подписаны",
      "lb.massUnfAsk": "От кого отписаться?",
      "lb.massUnfAll": "Все из лиги",
      "lb.massUnfNonf": "Только неподписанные",
      "lb.massUnfNone": "Отписываться не от кого",
      "lb.massProgress": "Обработано {i} из {n}…",
      "lb.massDone": "Готово: {ok} из {n}",
      "lb.needTable": "Сначала загрузите таблицу",
      "lb.joinMiss": "Не удалось попасть в лигу",
      "lb.goal": "Цель достигнута: #{n}",
      "lb.goalToast": "🏆 Место #{n}",
      "lb.farmProgress": "Фарм… место {rank}, цель {target} XP (сейчас {score})",
      "lb.tooManyErrors": "Слишком много ошибок, стоп",
      "lb.farmStopped": "Фарм лиги остановлен",
      // накрутка XP
      "xp.start": "Накрутка ({mode})… 0 / {target}",
      "xp.progress": "+{earned} XP (цель {target})",
      "xp.tooManyErrors": "Слишком много ошибок, стоп",
      "xp.done": "Готово: +{n} XP",
      "xp.nothing": "Ничего не начислено",
      "xp.toast": "✓ +{n} XP",
      "xp.nothingToast": "XP не начислены",
      "xp.error": "Ошибка накрутки XP",
      "xp.stopped": "Накрутка XP остановлена",
      "xp.boostStatus": "фейк-буст: x2 · {n} мин",
      // «Мой аккаунт»
      "acc.title": "Мой аккаунт",
      "acc.detecting": "Определение…",
      "acc.stats": "📊 Статистика",
      "acc.today": "⚡ Сегодня",
      "acc.week": "📅 Неделя",
      "acc.weekChart": "XP за 7 дней",
      "acc.dash": "📋 Дашборд",
      "acc.accounts": "👥 Аккаунты",
      "acc.accountsHint": "Чтобы второй аккаунт появился в списке — залогинься под ним на сайте Duolingo. После этого можно переключаться без повторного входа.",
      "acc.noSaved": "Нет сохранённых аккаунтов",
      "acc.switchBtn": "Переключить",
      "acc.noAccounts": "Нет аккаунтов",
      "acc.noJwt": "Нет JWT",
      "acc.active": "Активен",
      "acc.longAgo": "Давно не заходил",
      "acc.inactive": "Неактивен",
      "acc.updated": "📅 Обновлён",
      "acc.openProfile": "Открыть профиль Duolingo",
      "acc.rename": "Переименовать",
      "acc.exportHtml": "Статистика (HTML)",
      "acc.refresh": "Обновить данные",
      "acc.labelPrompt": "Ярлык аккаунта",
      "acc.labelUpdated": "Ярлык обновлён",
      "acc.deleteConfirm": "Удалить аккаунт {name} ({id})?\nДанные и JWT будут стёрты.",
      "acc.deleteTitle": "Удаление аккаунта",
      "acc.deleted": "Аккаунт удалён",
      "acc.loadingData": "Загрузка данных…",
      "acc.notFound": "Аккаунт не найден",
      "acc.noJwtAccount": "Нет JWT для этого аккаунта — войди заново",
      "acc.switchConfirm": "Переключиться на {name}?",
      "acc.switchTitle": "Смена аккаунта",
      "acc.switching": "Переключение…",
      // me info
      "me.notLoggedIn": "Не выполнен вход (нет jwt_token)",
      "me.loading": "Загрузка…",
      "me.noUsername": "id {id} · username не получен",
      // линковка Telegram
      "tglink.noAccount": "Не удалось определить аккаунт",
      "tglink.linkBtn": "Привязать Telegram",
      "tglink.unlinkBtn": "Отвязать",
      "tglink.serverDown": "Сервер недоступен",
      "tglink.serverDownToast": "Сервер линковки недоступен",
      "tglink.clickLink": "Нажми для привязки →",
      "tglink.waiting": "Ожидание…",
      "tglink.openTg": "Открой ссылку в Telegram для привязки",
      "tglink.codeError": "Ошибка генерации кода",
      "tglink.linkedStatus": "Telegram привязан: @{u}",
      "tglink.linkedBtn": "🔗 Привязать",
      "tglink.netError": "⚠️ Нет связи с сервером бота",
      "tglink.unlinkConfirm": "Отвязать Telegram?\nСвязь между Duolingo и Telegram будет удалена.\nВсе данные и настройки на сервере бота тоже будут удалены (статистика, уведомления, друзья, история действий).",
      "tglink.unlinkTitle": "Отвязка Telegram",
      "tglink.unlinkedToast": "✓ Telegram отвязан, данные удалены",
      "tglink.unlinkError": "Ошибка отвязки",
      "tglink.timeout": "Время ожидания истекло",
      "tglink.linkedToast": "✓ Telegram привязан",
      "tglink.needLinkBug": "Привязать Telegram можно в блоке «Аккаунты»",
      "tglink.checkFailed": "Не удалось проверить привязку",
      // приватность
      "priv.title": "🔒 Приватность",
      "priv.hint": "Настройки приватности Duolingo. Состояние загружается с сервера.",
      "priv.loadError": "Не удалось загрузить настройки",
      "priv.on": "— включено",
      "priv.off": "— выключено",
      "priv.saveError": "Не удалось сохранить: {label}",
      "priv.disable_social": "Скрыть профиль",
      "priv.disable_social.desc": "Подписки и активность не видны другим",
      "priv.disable_leaderboards": "Скрыть из лидербордов",
      "priv.disable_leaderboards.desc": "Не показывать в таблицах",
      "priv.disable_friends_quests": "Без квестов с друзьями",
      "priv.disable_friends_quests.desc": "Отключить совместные квесты",
      "priv.disable_shared_streak": "Без общего streak",
      "priv.disable_shared_streak.desc": "Отключить общий streak с друзьями",
      "priv.disable_kudos": "Без лайков",
      "priv.disable_kudos.desc": "Отключить получение kudos",
      "priv.disable_clubs": "Без клубов",
      "priv.disable_clubs.desc": "Отключить функцию клубов",
      "priv.disable_personalized_ads": "Без персональной рекламы",
      "priv.disable_personalized_ads.desc": "Отключить таргетинг",
      "priv.disable_third_party_tracking": "Без сторонней аналитики",
      "priv.disable_third_party_tracking.desc": "Отключить трекинг третьих лиц",
      "priv.disable_stream": "Скрыть стрим",
      "priv.disable_stream.desc": "Не показывать ленту активности",
      "priv.disable_profile_country": "Скрыть страну",
      "priv.disable_profile_country.desc": "Страна не видна в профиле",
      "priv.disable_mature_words": "Взрослые слова",
      "priv.disable_mature_words.desc": "Показывать лексику для взрослых",
      "priv.disable_feed_card_public_visibility": "Скрыть карточки в ленте",
      "priv.disable_feed_card_public_visibility.desc": "Профиль не в публичной ленте",
      // HTML-экспорт статистики
      "exp.title": "Duolingo — Статистика",
      "exp.h1": "🦉 Duolingo — Статистика",
      "exp.h2": "📊 Общая статистика",
      "exp.totalXp": "⚡ Всего XP",
      "exp.streak": "Серия дней",
      "exp.save": "💾 Сохранить страницу",
      "exp.print": "🖨 Печать",
      "exp.footer": "Создано Duolingo Helper · Лицензия CC BY-NC-ND 4.0",
      // «Настройки»
      "set.auto": "Автопроверка на профиле",
      "set.autoDesc": "Сам проверять подписку при открытии профиля",
      "set.badge": "Показывать бейдж",
      "set.badgeDesc": "Плашка рядом с именем на профиле",
      "set.startState": "Стартовое состояние",
      "set.startStateDesc": "Как показывать окно при заходе на Duolingo",
      "set.start.remember": "Помнить последнее",
      "set.start.closed": "Закрыто",
      "set.start.min": "Свёрнуто",
      "set.start.open": "Раскрыто",
      "set.theme": "Тема окна",
      "set.cache": "Кеш (минут)",
      "set.cacheDesc": "Не перезапрашивать API, пока результат свежий",
      "set.delay": "Задержка между запросами (мс)",
      "set.delayDesc": "Чтобы не словить rate limit",
      "set.inactive": "Неактивные, дней",
      "set.inactiveDesc": "Порог для фильтра «Неактивные»",
      "set.notify": "Уведомления, сек",
      "set.notifyDesc": "Через сколько пропадают (1–30)",
      "set.lbgap": "Обновление рейтинга, сек",
      "set.lbgapDesc": "Как часто обновляются разрывы XP на странице рейтингов (leaderboard) (1–60)",
      "set.version": "Версия скрипта",
      "set.publicNote": "Обновления с GitHub в этой сборке недоступны — скрипт обновляется автоматически через менеджер пользовательских скриптов",
      "set.checkUpdate": "🔍 Проверить обновления",
      "set.checkUpdateFail": "Не удалось проверить обновления",
      "set.resetPos": "Сбросить позицию окна",
      "set.resetPosDesc": "Вернуть окно в место по умолчанию",
      "set.resetBtn": "Сброс",
      "set.posReset": "Позиция окна сброшена",
      "set.clearCache": "Очистить кеш",
      "set.clearCacheDesc": "Удалить сохранённые результаты проверок",
      "set.clearBtn": "Очистить",
      "set.cacheCleared": "Кеш очищен",
      "set.data": "Данные",
      "set.dataDesc": "Экспорт / импорт локальных данных скрипта",
      "set.exportBtn": "📥 Экспорт",
      "set.importBtn": "📤 Импорт",
      "set.cloud": "Облачные сохранения",
      "set.cloudHint": "Бэкап на сервере бота · один на аккаунт",
      "set.cloudSave": "☁️ Сохранить",
      "set.cloudLoad": "📥 Восстановить",
      "set.cloudDelete": "🗑 Удалить",
      "set.needTg": "Сначала привяжите Telegram",
      "set.startStateToast": "Стартовое состояние: {v}",
      // экспорт / импорт
      "data.exportTitle": "Экспорт данных",
      "data.accounts": "Аккаунты:",
      "data.current": " — текущий",
      "data.fieldsLine": "<strong>Данные:</strong> настройки, кеш, история, исключения, блоки, метки, изменения, позиция окна",
      "data.includeJwt": "Включить JWT аккаунтов",
      "data.encrypt": "Шифровать паролем",
      "data.password": "Пароль",
      "data.repeat": "Повтор",
      "data.jwtWarning": "⚠️ JWT без шифрования — не передавайте файл другим.",
      "data.download": "Скачать",
      "data.pwMismatch": "Пароли не совпадают или пустые",
      "data.pickAccount": "Выбери хотя бы один аккаунт",
      "data.exported": "✓ Экспорт: {n} акк.",
      "data.importTitle": "Импорт данных",
      "data.foreignFile": "Файл от другого аккаунта ({name} · id {id}).\nЗагрузить в текущий ({cur})?",
      "data.importCancelled": "Импорт отменён",
      "data.imported": "✓ Данные импортированы",
      "data.importedN": "✓ Импортировано {n} акк.",
      "data.importedNw": "✓ Импортировано {n} акк., {e} JWT не расшифрованы",
      "data.importJsonError": "Ошибка импорта: неверный JSON",
      "data.readError": "Не удалось прочитать файл",
      "data.noAccounts": "Файл не содержит аккаунтов",
      "data.pwPrompt": "Введите пароль для расшифровки JWT",
      "data.jwtPlain": "Файл содержит JWT без шифрования. Продолжить импорт?",
      // облачные сохранения
      "cloud.title": "Облачное сохранение",
      "cloud.needTg": "Сначала привяжите Telegram",
      "cloud.statusNeedTg": "Привяжите Telegram, чтобы сохранять в облаке",
      "cloud.lastBackup": "Последний бэкап: {t}",
      "cloud.noBackups": "Бэкапов пока нет · один на аккаунт",
      "cloud.saveConfirm": "Сохранить данные в облако?",
      "cloud.saveConfirmOverwrite": "Сохранить данные в облако? Существующий бэкап будет перезаписан (сейчас там от {t}).",
      "cloud.saving": "Сохраняю в облако…",
      "cloud.saved": "✓ Бэкап сохранён в облаке",
      "cloud.saveError": "Ошибка сохранения: {e}",
      "cloud.loadConfirm": "Восстановить бэкап от {t}? Данные аккаунтов из бэкапа заменят текущие.",
      "cloud.loadError": "Ошибка загрузки: {e}",
      "cloud.noBackupToast": "В облаке пока нет бэкапа",
      "cloud.deleteConfirm": "Удалить облачный бэкап? Это действие нельзя отменить.",
      "cloud.deleting": "Удаляю бэкап…",
      "cloud.deleted": "✓ Бэкап удалён",
      "cloud.deleteError": "Ошибка удаления: {e}",
      "cloud.serverDown": "сервер недоступен",
      "cloud.needSupportTitle": "Нужна поддержка проекта",
      "cloud.needSupportText": "Облачные сохранения доступны после доната — того же, что отключает рекламу. Откройте «Отключить рекламу», чтобы увидеть сумму и сделать перевод.",
      "cloud.needSupportOpen": "Отключить рекламу",
      "cloud.needSupportStatus": "Доступно после поддержки проекта",
      "theme.needSupportText": "Премиум-темы открываются донатом — тем же, что отключает рекламу. Откройте «Отключить рекламу», чтобы увидеть сумму и сделать перевод.",
      "set.showAds": "Показывать рекламу",
      "set.showAdsDesc": "Выключить можно после поддержки проекта",
      "ads.hideNeedSupportText": "Скрыть рекламу можно после доната — того же, что даёт облачные сохранения и премиум-темы. Откройте «Отключить рекламу», чтобы увидеть сумму и сделать перевод.",
      "ads.turnedOff": "Реклама скрыта",
      "ads.turnedOn": "Реклама включена",
      // окно, бейдж, футер
      "ui.badgeDefault": "Проверка…",
      "ui.badgeHint": "нажми, чтобы открыть панель",
      "ui.badgeTitle": "Duolingo Helper — нажми, чтобы открыть панель",
      "ui.about": "О скрипте",
      "ui.bug": "Сообщить об ошибке",
      "ui.minimize": "Свернуть",
      "ui.restore": "Развернуть",
      "ui.close": "Закрыть",
      "ui.ok": "Понятно",
      "ui.install": "⬆️ Установить",
      "ui.donate": "Поддержать проект",
      "ui.license": "Лицензия",
      "ad.snooze": "✕ не показывать некоторое время",
      "ad.open": "Открыть",
      "ad.skip": "Закрыть",
      "donate.title": "Поддержать проект",
      "donate.wallets": "Кошельки",
      "donate.loading": "Загрузка…",
      "donate.noWallets": "Кошельков пока нет.",
      "donate.loadFail": "Не удалось загрузить.",
      "donate.copied": "✓ Адрес скопирован",
      "donate.copyFail": "Не удалось скопировать",
      "donate.copy": "Скопировать адрес",
      "donate.removeAds": "Отключить рекламу",
      "donate.removeAdsHint": "Выберите валюту, переведите сумму и укажите код платежа в комментарии.",
      "donate.noPrices": "Цены пока не заданы.",
      "donate.createRequest": "Создать заявку",
      "donate.price": "Цена",
      "donate.payTo": "Адрес для перевода",
      "donate.payCode": "Код платежа",
      "donate.payNote": "Код указывайте в комментарии к переводу — по нему найдём оплату.",
      "donate.requestSent": "Заявка создана — после оплаты её подтвердит админ.",
      "ui.statsOpened": "✓ Статистика открыта в новой вкладке",
      "ui.noAccount": "Не удалось определить аккаунт",
      "ui.noAccount2": "Не удалось определить ваш аккаунт",
      // обновления
      "upd.banner": "🆕 Доступно обновление: v{a} → v{b}",
      "upd.installing": "Установка обновления… перезагрузка через {n}…",
      "upd.checking": "⏳ Проверяем...",
      "upd.found": "Найдено обновление — см. плашку вверху панели",
      "upd.none": "✓ Обновлений нет, версия актуальна",
      // справка
      "help.title": "Справка",
      "help.intro": "Userscript для Tampermonkey — расширение для Duolingo.\nПомогает следить за подписками, чистить друзей, держать серию\nи ускорять рутину в аккаунте.",
      "help.whatCan": "Что умеет:",
      "help.f1": "Проверка взаимной подписки на профиле и в списке друзей",
      "help.f2": "Кто подписался / отписался, история действий с откатом",
      "help.f3": "Отписка, блокировка, исключения (🛡), блок-лист",
      "help.f4": "Неактивные друзья: streak, XP, массовые действия",
      "help.f5": "Защита сердец, короткие уроки, автосолвер",
      "help.f6": "Квесты, магазин, гемы, streak, лига, XP-буст",
      "help.credits1": "Часть механик (уроки, квесты, магазин, гемы, лига, XP)\nнаписана с нуля, вдохновившись проектом пользователя",
      "help.credits2": "Идея меток на пользователей взята из",
      "help.warn": "Массовые действия и читы — на свой страх и риск.\nJWT-токен не отправляется третьим сторонам.",
      "help.warn2": "Помните, что используя читерские функции, вы не выучите язык: они сделаны для развлечения!",
      // лицензия
      "lic.title": "Лицензия",
      "lic.free": "✅ Использовать бесплатно",
      "lic.share": "✅ Делиться с указанием автора",
      "lic.commercial": "❌ Коммерческое использование",
      "lic.derivatives": "❌ Переделки и производные",
      "lic.commercialNote": "Для коммерческого использования свяжитесь с автором для получения лицензии.",
      "lic.full": "Полный текст",
      // багрепорт (модалка и шаблон)
      "bug.title": "🐛 Багрепорт",
      "bug.how": "Как хотите отправить багрепорт?",
      "bug.version": "**Версия скрипта:** ",
      "bug.browser": "**Браузер:** ",
      "bug.theme": "**Тема окна:** ",
      "bug.steps": "**Шаги воспроизведения:**",
      "bug.expected": "**Ожидаемое поведение:**",
      "bug.actual": "**Фактическое поведение:**",
      "bug.extra": "**Дополнительно:**",
      // тумблеры (доп.)
      "tg.autoOn": "Автопроверка включена",
      "tg.autoOff": "Автопроверка выключена",
      "tg.badgeOn": "Бейдж включён",
      "tg.badgeOff": "Бейдж выключен",
      "tg.freeMaxOn": "Free Max / Super включён",
      "tg.freeMaxOff": "Free Max / Super выключен",
      "tg.xpBoostOn": "Фейк XP-буст включён",
      "tg.xpBoostOff": "Фейк XP-буст выключен",
      "tg.xpBoost15": "Фейк x2 · 15 мин",
      "tg.xpBoost60": "Фейк x2 · 60 мин",
      "tg.heartsOn": "включена — сердца не списываются",
      "tg.heartsOff": "выключена — списание как обычно",
      // плюрализация (формы key.one/few/many; базовый ключ = форма few/many)
      "ap.start.one": "Автопрактика: старт ({n} урок)",
      "ap.start.few": "Автопрактика: старт ({n} урока)",
      "ap.done.one": "Готово: {n} урок",
      "ap.done.few": "Готово: {n} урока",
      "m.confirmNonf.one": "Отписаться от {n} пользователя, который не подписан на вас?",
      "m.confirmAll.one": "Отписаться от {n} пользователя? Исключения (🛡) не тронем.",
      "m.confirmAll2.one": "Точно отписаться от {n} человека? Это действие нельзя отменить одной кнопкой (undo есть в «Истории»).",
      "m.logAll.one": "отписка от {n} пользователя",
      "m.confirmInactive.one": "Отписаться от {n} неактивной подписки (порог {d} дн.)?",
      "m.confirmBlock.one": "Заблокировать {n} неактивной подписки (порог {d} дн.)?",
      "quest.metrics.one": "✓ {label}: {n} метрика",
      "quest.metrics.few": "✓ {label}: {n} метрики",
    },
    en: {
      "lang.changed": "Interface language changed",
      // tabs
      "tab.check": "👤 Check",
      "tab.friends": "👥 Friends",
      "tab.tools": "🧰 Tools",
      "tab.settings": "⚙️ Settings",
      // Check tab
      "check.title": "Current profile",
      "check.openProfile": "Open a user's profile",
      "check.openProfileSub": "The script will show whether they follow you back.",
      "check.placeholder": "username to check",
      "check.btn": "Check",
      "check.manualTitle": "Manual check",
      "check.recheck": "🔄 Re-check",
      "check.copy": "📋 Copy",
      "check.refresh": "🔄 Refresh",
      "check.needUsername": "Enter a username",
      "check.noUsername": "No username to check",
      "check.checking": "Checking @{u}…",
      "check.apiCall": "Requesting the Duolingo API",
      "check.checkingBadge": "Checking @{u}…",
      "check.ownProfile": "This is your profile",
      "check.ownProfileSub": "You can't follow yourself — no check needed.",
      "check.noMe": "Couldn't detect your account. Are you logged in?",
      "check.notFound": "User @{u} not found",
      "check.error": "Error",
      "check.errorTitle": "Check failed",
      "check.yesStatus": "{who} FOLLOWS you",
      "check.noStatus": "{who} does NOT follow you",
      "check.checkedAt": "@{u} · checked {time}",
      "check.yesBadge": "Follows you",
      "check.noBadge": "Doesn't follow you",
      "check.autoOff": "Auto-check is off — press \"Check\"",
      "check.autoOffBadge": "auto-check is off",
      "check.copyYes": "follows you",
      "check.copyNo": "does NOT follow you",
      "check.copyText": "@{u}: {status} (checked {time})",
      "check.noData": "No check data",
      "check.copied": "Copied",
      "check.copyFailed": "Couldn't copy",
      // Friends tab
      "friends.search": "Search by name",
      "friends.load": "Refresh",
      "friends.history": "History",
      "friends.exclude": "Exceptions",
      "friends.blocks": "Blocks",
      "friends.changes": "Changes",
      "friends.back": "← Friends",
      "friends.fAll": "All",
      "friends.fNobody": "❌ Not following back",
      "friends.fMutual": "✅ Mutual",
      "friends.fActivity": "📊 Activity",
      "friends.unfAll": "Unfollow everyone",
      "friends.unfNonf": "Unfollow non-followers",
      "friends.scan": "Check activity",
      "friends.stop": "Stop",
      "friends.unfInactive": "Unfollow inactive",
      "friends.blockInactive": "Block inactive",
      "friends.needScan": "Run \"Check activity\" first",
      "friends.sortXpDesc": "Most XP",
      "friends.sortXpAsc": "Least XP",
      "friends.sortStreakDesc": "Longest streak",
      "friends.sortStreakAsc": "Shortest streak",
      "friends.sortNameAsc": "Name A→Z",
      "friends.sortNameDesc": "Name Z→A",
      "friends.countInactive": "Shown: {shown} · scanning: {base} (following ∪ followers)",
      "friends.countFollowing": "Shown: {shown} · total: {n} following",
      // exceptions and blocks
      "excl.empty": "No exceptions",
      "excl.count": "Exceptions: {n}",
      "excl.remove": "Remove",
      "excl.removed": "Removed from exceptions",
      "excl.added": "Added to exceptions",
      "excl.addTitle": "Add to exceptions (skip in mass actions)",
      "excl.rmTitle": "Remove from exceptions",
      "blocks.empty": "Block list is empty",
      "blocks.count": "Blocked: {n}",
      "blocks.unblock": "Unblock",
      "blocks.unblocked": "{u} unblocked",
      "blocks.unblockFailed": "Couldn't unblock",
      // action history
      "hist.empty": "History is empty",
      "hist.title": "Action history",
      "hist.clear": "Clear",
      "hist.clearConfirm": "Clear the entire action history?",
      "hist.cleared": "History cleared",
      "hist.undo": "Undo",
      "hist.undone": "Undone",
      "hist.undoFailed": "Couldn't undo",
      "hist.unfNonf": "Unfollow non-followers",
      "hist.blockInactive": "Blocking inactive",
      "hist.unfOne": "Unfollow {u}",
      "hist.blockOne": "Block {u}",
      "hist.action": "action",
      // changes
      "chg.empty": "No changes yet — refresh the friends list again to get a comparison",
      "chg.unfollowedYou": "unfollowed you",
      "chg.followedYou": "followed you",
      "chg.youUnfollowed": "you unfollowed",
      "chg.youBlocked": "you blocked",
      "chg.youFollowed": "you followed",
      "chg.rename": "name: {from} → {to}",
      "chg.count": "Changes: {n}",
      "chg.clearConfirm": "Clear all changes?",
      "chg.cleared": "Changes cleared",
      // mass actions
      "m.titleUnfNonf": "Unfollowing non-followers",
      "m.titleUnfAll": "Unfollowing everyone",
      "m.titleUnfInactive": "Unfollowing inactive",
      "m.titleBlock": "Blocking inactive",
      "m.noneNonf": "No non-followers in the list",
      "m.confirmNonf": "Unfollow {n} users who don't follow you back?",
      "m.noneAll": "No subscriptions to unfollow",
      "m.confirmAll": "Unfollow {n} users? Exceptions (🛡) untouched.",
      "m.confirmAll2": "Really unfollow {n} people? This can't be undone with one button (undo is in \"History\").",
      "m.confirmTitle": "Confirmation",
      "m.needScan": "Check activity first",
      "m.confirmInactive": "Unfollow {n} inactive subscriptions (threshold {d} d.)?",
      "m.confirmBlock": "Block {n} inactive subscriptions (threshold {d} d.)?",
      "m.progressUnf": "Unfollowing {i}/{n}…",
      "m.progressAll": "Unfollowing all {i}/{n}…",
      "m.progressInactive": "Unfollowing inactive {i}/{n}…",
      "m.progressBlock": "Blocking {i}/{n}…",
      "m.logNonf": "unfollow {n} non-followers",
      "m.logAll": "unfollow {n} users",
      "m.logInactive": "unfollow {n} inactive",
      "m.logBlock": "block {n} inactive",
      "m.doneUnf": "Unfollowed {ok} / {n}",
      "m.doneAll": "Unfollowed all: {ok} / {n}",
      "m.doneInactive": "Unfollowed inactive: {ok} / {n}",
      "m.doneBlock": "Blocked: {ok} / {n}",
      "m.toastUnf": "✓ Unfollowing done: {n}",
      "m.toastInactive": "✓ Inactive unfollowed: {n}",
      "m.toastBlock": "✓ Blocking done: {n}",
      // friend rows
      "f.empty": "Empty",
      "f.days": "{n} d.",
      "f.idle0": "0 d.",
      "f.rowInfo": "{streak} · XP {xp} · inactive {idle}",
      "f.tagTitle": "Tag",
      "f.blockTitle": "Block",
      "f.unfTitle": "Unfollow",
      "f.unfDone": "Unfollowed {u}",
      "f.unfFailed": "Couldn't unfollow",
      "f.blockConfirm": "Block {u}?",
      "f.blockDone": "{u} blocked",
      "f.blockFailed": "Couldn't block",
      "f.loading": "Loading friends…",
      "f.notLoggedIn": "Not logged in",
      "f.loadFailed": "Couldn't load friends",
      "f.error": "Error: {msg}",
      // shared confirm dialog
      "ui.confirmTitle": "Confirmation",
      "ui.cancel": "Cancel",
      "ui.yes": "Yes",
      // activity check
      "s.scanBtnOff": "The button works after a full activity check",
      "s.sortOff": "Sorting works after a full activity check",
      "s.needList": "Refresh the friends list first",
      "s.progress": "Checking activity {done}/{n}…",
      "s.done": "Checked: {n} · inactive: {dead} (threshold {d} d.)",
      "s.stopped": "Check stopped at {done}/{n} · inactive: {dead}",
      "s.toastDone": "✓ Activity checked: {n} inactive",
      "s.toastStopped": "Check stopped",
      "s.toastStop": "Activity check stopped",
      // tags
      "tags.title": "Tags",
      "tags.forProfile": "Tag for the profile",
      "tags.forUser": "Tag for @{u}",
      "tags.text": "Text",
      "tags.color": "Color",
      "tags.note": "Note",
      "tags.saveBtn": "Save tag",
      "tags.people": "Tagged people",
      "tags.back": "← Back",
      "tags.editorTitle": "🏷 Tag",
      "tags.remove": "Remove",
      "tags.cancel": "Cancel",
      "tags.save": "Save",
      "tags.removed": "Tag removed",
      "tags.saved": "Tag saved",
      "tags.empty": "No tags yet",
      "tags.editTitle": "Edit tag",
      "tags.delTitle": "Delete tag",
      "tags.delConfirm": "Delete the tag from {u}?",
      "tags.delConfirmTitle": "Deleting a tag",
      "tags.deleted": "Tag deleted",
      "tags.needProfile": "Open a user's profile first",
      // Tools tab: common
      "tool.riskNote": "These features interfere with Duolingo's mechanics — use at your own risk; the account may be banned.",
      "tool.hearts": "Heart protection",
      "tool.heartsBlock": "Block heart spending",
      "tool.heartsDesc": "Stops Duolingo from reducing hearts on mistakes in lessons",
      "tool.heartsStatus": "Status: ",
      "tool.lessons": "Lessons",
      "tool.short": "Short lessons",
      "tool.shortDesc": "1–2 simple tasks instead of a full lesson",
      "tool.solver": "Auto solver",
      "tool.solverDesc": "Fills in answers in lessons by itself",
      "tool.stories": "Short stories",
      "tool.storiesDesc": "Removes questions and dialogs, keeps headers",
      "tool.solveNow": "Solve now",
      "tool.ap": "Auto-practice",
      "tool.apDesc": "Solves lessons in a row without you",
      "tool.apCountTitle": "Number of lessons",
      "tool.start": "Start",
      "tool.stop": "Stop",
      "tool.xp": "XP / boost",
      "tool.xpDesc": "XP farming (real crediting). The field is the XP target.",
      "tool.xpNote2": "Stories — Duolingo stories; a \"completed\" story really gives XP.",
    "tool.streakSaver": "Keep streak",
    "tool.streakSaverDesc": "Automatically maintains the streak: if there was no XP during the day, the bot adds a minimum by the end of the day.",
    "tool.streakSaverOn": "Keep streak — enabled",
    "tool.streakSaverOff": "Keep streak — disabled",
    "tool.autoDailyQuest": "Auto Daily quest",
    "tool.autoDailyQuestDesc": "Once a day at 19:00 the bot completes the daily quest on its own (like Keep streak).",
    "tool.autoDailyQuestOn": "Auto Daily quest — enabled",
    "tool.autoDailyQuestOff": "Auto Daily quest — disabled",
      "tool.quests": "Quests",
      "tool.questsDesc": "Progress injection into daily / monthly quests.",
      "tool.questClaimAll": "Claim all",
      "tool.gems": "Gems",
      "tool.gemsDesc": "Collecting rewardBundles (SKILL_COMPLETION).",
      "tool.gemsOnce": "Collect",
      "tool.gemsFarm": "Farm",
      "tool.gemsFastTitle": "8 parallel requests — faster but riskier (rate limit)",
      "tool.gemsFastNote": "* Farm ×8 — 8 parallel requests. Faster, but a higher rate-limit risk.",
      "tool.freeMax": "Free Max / Super",
      "tool.freeMaxDesc": "Replaces the GET /users response — the client sees Super/Max. Unlocks client-side features, doesn't grant a server subscription.",
      "tool.freeMaxLabel": "Free Max / Super",
      "tool.freeMaxSub": "Replaces hasPlus and gold_subscription",
      "tool.stk": "Streak",
      "tool.stkDesc": "Restoring/farming streak days by faking dates in sessions.",
      "tool.stkRun": "Add streak days",
      "tool.lb": "League",
      "tool.lbDesc": "League table, joining and farming to a target place.",
      "tool.lbTable": "Table",
      "tool.lbJoin": "Join",
      "tool.lbFarm": "Farm to place",
      // hearts / lessons
      "heart.synced": "Hearts synced with the server: {n}",
      "heart.on": "Heart protection enabled",
      "heart.off": "Heart protection disabled",
      "lesson.on": "Short lessons enabled",
      "lesson.off": "Short lessons disabled",
      "lesson.solverOn": "Auto solver enabled",
      "lesson.solverOff": "Auto solver disabled",
      "lesson.storiesOn": "Short stories enabled",
      "lesson.storiesOff": "Short stories disabled",
      "lesson.state": "short lessons: {a} · auto solver: {b} · stories: {c}",
      "lesson.onWord": "on",
      "lesson.offWord": "off",
      "lesson.solveSent": "Solve sent…",
      "lesson.solveTry": "Auto solver: trying to solve",
      // auto-practice
      "ap.running": "Auto-practice is already running",
      "ap.start": "Auto-practice: start ({n} lessons)",
      "ap.progress": "Lesson {done} / {target}…",
      "ap.done": "Done: {n} lessons",
      "ap.doneToast": "✓ Auto-practice finished",
      "ap.stopped": "Stopped",
      "ap.stopToast": "Auto-practice stopped",
      "ap.timeout": "Timeout — the lesson didn't load",
      // quests
      "quest.loading": "Loading {label}…",
      "quest.readyEmpty": "{label}: done (0)",
      "quest.nothing": "{label}: nothing to claim",
      "quest.inject": "{label}: injecting {n}…",
      "quest.ready": "{label}: done ({n})",
      "quest.metrics": "✓ {label}: {n} metrics",
      "quest.error": "Quests failed",
      "quest.monthlyEmpty": "No unfinished monthly quests",
      "quest.claim": "Claim",
      "quest.claimed": "✓ Claimed",
      "quest.claimLoad": "Loading monthly…",
      "quest.monthlyCount": "Monthly: {n}",
      "quest.errorMonthly": "Monthly failed",
      "quest.nothingShort": "Nothing to claim",
      "quest.claimProgress": "Claiming {i}/{n}…",
      "quest.claimedCount": "Claimed: {ok}/{n}",
      "quest.claimedToast": "✓ Quests claimed: {n}",
      // gems
      "gems.search": "Searching for rewards…",
      "gems.none": "No free rewards",
      "gems.noneToast": "No free gem rewards",
      "gems.collected": "Collected: {ok}/{total} ({gained}) · balance: {balance}",
      "gems.toast": "✓ Rewards: {n}",
      "gems.error": "Gem collecting failed",
      "gems.farm": "Farming…",
      "gems.farmPlus": "Farming… + {n}",
      "gems.farmStop": "Farm stop · {n} · balance: {balance}",
      "gems.farmDone": "✓ Gems collected: {n}",
      "gems.farmEnd": "Farm finished",
      "gems.farmStopped": "Gem farming stopped",
      "gems.farm8": "Farming ×8…",
      "gems.farm8Plus": "Farming ×8… + {n}",
      "gems.farm8Stop": "Farm ×8 stop · {n} · balance: {balance}",
      // streak
      "stk.prep": "Preparing…",
      "stk.day": "Day {i}/{n}… (+{ok})",
      "stk.sessionErr": "Session creation error (HTTP {code}), pausing…",
      "stk.partial": "+{ok} days (of {n})",
      "stk.done": "Done: +{ok} days",
      "stk.toast": "✓ Streak farmed by {n}",
      "stk.failToast": "Couldn't farm the streak",
      "stk.error": "Streak farming failed",
      "stk.stopped": "Streak farming stopped",
      // league
      "lb.noData": "No data — you may not be in a league",
      "lb.you": "you",
      "lb.summary": "{tier} · my place: {rank} · XP: {xp}",
      "lb.promo": " · promotion",
      "lb.demo": " · demotion",
      "lb.loading": "Loading league…",
      "lb.noLeague": "No active league",
      "lb.notIn": "Not in a league or no data",
      "lb.error": "Failed to load the league",
      "lb.joining": "Joining the league…",
      "lb.checkTable": "Check the league table",
      "lb.joinSent": "Join request sent",
      "lb.joinFailed": "Couldn't join the league",
      "lb.farmTo": "Farming to place #{n}…",
      "lb.noLeagueJoin": "No league — trying to join…",
      "lb.massAdd": "➕ Add everyone",
      "lb.massUnf": "✕ Unfollow everyone",
      "lb.addTitle": "Send a friend request",
      "lb.unfTitle": "Unfollow",
      "lb.unfAsk": "Unfollow {u}?",
      "lb.sent": "✓ Request sent",
      "lb.sendFail": "Failed to perform the action",
      "lb.unfDone": "✓ Unfollowed",
      "lb.massAddAsk": "Send friend requests to everyone in the league ({n} people)?",
      "lb.massAddNone": "Nothing to add — already following everyone",
      "lb.massUnfAsk": "Unfollow whom?",
      "lb.massUnfAll": "Everyone in the league",
      "lb.massUnfNonf": "Only those who don't follow back",
      "lb.massUnfNone": "Nobody to unfollow",
      "lb.massProgress": "Processed {i} of {n}…",
      "lb.massDone": "Done: {ok} of {n}",
      "lb.needTable": "Load the table first",
      "lb.joinMiss": "Couldn't get into a league",
      "lb.goal": "Target reached: #{n}",
      "lb.goalToast": "🏆 Place #{n}",
      "lb.farmProgress": "Farming… place {rank}, target {target} XP (now {score})",
      "lb.tooManyErrors": "Too many errors, stopping",
      "lb.farmStopped": "League farming stopped",
      // XP farming
      "xp.start": "Farming ({mode})… 0 / {target}",
      "xp.progress": "+{earned} XP (target {target})",
      "xp.tooManyErrors": "Too many errors, stopping",
      "xp.done": "Done: +{n} XP",
      "xp.nothing": "Nothing credited",
      "xp.toast": "✓ +{n} XP",
      "xp.nothingToast": "No XP credited",
      "xp.error": "XP farming failed",
      "xp.stopped": "XP farming stopped",
      "xp.boostStatus": "fake boost: x2 · {n} min",
      // My account
      "acc.title": "My account",
      "acc.detecting": "Detecting…",
      "acc.stats": "📊 Stats",
      "acc.today": "⚡ Today",
      "acc.week": "📅 Week",
      "acc.weekChart": "XP over 7 days",
      "acc.dash": "📋 Dashboard",
      "acc.accounts": "👥 Accounts",
      "acc.accountsHint": "To see a second account in the list — log in with it on the Duolingo site. After that you can switch without logging in again.",
      "acc.noSaved": "No saved accounts",
      "acc.switchBtn": "Switch",
      "acc.noAccounts": "No accounts",
      "acc.noJwt": "No JWT",
      "acc.active": "Active",
      "acc.longAgo": "Haven't visited in a while",
      "acc.inactive": "Inactive",
      "acc.updated": "📅 Updated",
      "acc.openProfile": "Open Duolingo profile",
      "acc.rename": "Rename",
      "acc.exportHtml": "Stats (HTML)",
      "acc.refresh": "Refresh data",
      "acc.labelPrompt": "Account label",
      "acc.labelUpdated": "Label updated",
      "acc.deleteConfirm": "Delete account {name} ({id})?\nThe data and JWT will be erased.",
      "acc.deleteTitle": "Deleting an account",
      "acc.deleted": "Account deleted",
      "acc.loadingData": "Loading data…",
      "acc.notFound": "Account not found",
      "acc.noJwtAccount": "No JWT for this account — log in again",
      "acc.switchConfirm": "Switch to {name}?",
      "acc.switchTitle": "Switching account",
      "acc.switching": "Switching…",
      // me info
      "me.notLoggedIn": "Not logged in (no jwt_token)",
      "me.loading": "Loading…",
      "me.noUsername": "id {id} · username not received",
      // Telegram linking
      "tglink.noAccount": "Couldn't detect the account",
      "tglink.linkBtn": "Link Telegram",
      "tglink.unlinkBtn": "Unlink",
      "tglink.serverDown": "Server unavailable",
      "tglink.serverDownToast": "Linking server unavailable",
      "tglink.clickLink": "Click to link →",
      "tglink.waiting": "Waiting…",
      "tglink.openTg": "Open the link in Telegram to link",
      "tglink.codeError": "Code generation failed",
      "tglink.linkedStatus": "Telegram linked: @{u}",
      "tglink.linkedBtn": "🔗 Link",
      "tglink.netError": "⚠️ Bot server unreachable",
      "tglink.unlinkConfirm": "Unlink Telegram?\nThe link between Duolingo and Telegram will be removed.\nAll data and settings on the bot's server will be deleted too (stats, notifications, friends, action history).",
      "tglink.unlinkTitle": "Unlinking Telegram",
      "tglink.unlinkedToast": "✓ Telegram unlinked, data deleted",
      "tglink.unlinkError": "Unlink failed",
      "tglink.timeout": "Waiting time expired",
      "tglink.linkedToast": "✓ Telegram linked",
      "tglink.needLinkBug": "You can link Telegram in the \"Accounts\" block",
      "tglink.checkFailed": "Couldn't check the link",
      // privacy
      "priv.title": "🔒 Privacy",
      "priv.hint": "Duolingo privacy settings. The state is loaded from the server.",
      "priv.loadError": "Couldn't load settings",
      "priv.on": "— enabled",
      "priv.off": "— disabled",
      "priv.saveError": "Couldn't save: {label}",
      "priv.disable_social": "Hide profile",
      "priv.disable_social.desc": "Subscriptions and activity are invisible to others",
      "priv.disable_leaderboards": "Hide from leaderboards",
      "priv.disable_leaderboards.desc": "Don't show in tables",
      "priv.disable_friends_quests": "No friends quests",
      "priv.disable_friends_quests.desc": "Disable shared quests",
      "priv.disable_shared_streak": "No shared streak",
      "priv.disable_shared_streak.desc": "Disable the shared streak with friends",
      "priv.disable_kudos": "No kudos",
      "priv.disable_kudos.desc": "Disable receiving kudos",
      "priv.disable_clubs": "No clubs",
      "priv.disable_clubs.desc": "Disable the clubs feature",
      "priv.disable_personalized_ads": "No personalized ads",
      "priv.disable_personalized_ads.desc": "Disable ad targeting",
      "priv.disable_third_party_tracking": "No third-party analytics",
      "priv.disable_third_party_tracking.desc": "Disable third-party tracking",
      "priv.disable_stream": "Hide stream",
      "priv.disable_stream.desc": "Don't show the activity feed",
      "priv.disable_profile_country": "Hide country",
      "priv.disable_profile_country.desc": "The country is not visible on the profile",
      "priv.disable_mature_words": "Mature words",
      "priv.disable_mature_words.desc": "Show adult vocabulary",
      "priv.disable_feed_card_public_visibility": "Hide feed cards",
      "priv.disable_feed_card_public_visibility.desc": "The profile is not in the public feed",
      // HTML stats export
      "exp.title": "Duolingo — Stats",
      "exp.h1": "🦉 Duolingo — Stats",
      "exp.h2": "📊 General stats",
      "exp.totalXp": "⚡ Total XP",
      "exp.streak": "Streak",
      "exp.save": "💾 Save page",
      "exp.print": "🖨 Print",
      "exp.footer": "Made with Duolingo Helper · CC BY-NC-ND 4.0 license",
      // Settings
      "set.auto": "Auto-check on profile",
      "set.autoDesc": "Check the follow-back automatically when opening a profile",
      "set.badge": "Show badge",
      "set.badgeDesc": "A badge next to the name on the profile",
      "set.startState": "Start state",
      "set.startStateDesc": "How to show the window when opening Duolingo",
      "set.start.remember": "Remember last",
      "set.start.closed": "Closed",
      "set.start.min": "Minimized",
      "set.start.open": "Open",
      "set.theme": "Window theme",
      "set.cache": "Cache (minutes)",
      "set.cacheDesc": "Don't re-request the API while the result is fresh",
      "set.delay": "Delay between requests (ms)",
      "set.delayDesc": "To avoid hitting the rate limit",
      "set.inactive": "Inactive, days",
      "set.inactiveDesc": "Threshold for the \"Inactive\" filter",
      "set.notify": "Notifications, sec",
      "set.notifyDesc": "How long they stay visible (1–30)",
      "set.lbgap": "Leaderboard refresh, sec",
      "set.lbgapDesc": "How often XP gaps refresh on leaderboard pages (1–60)",
      "set.version": "Script version",
      "set.publicNote": "GitHub updates are not available in this build — the script updates automatically via your userscript manager",
      "set.checkUpdate": "🔍 Check for updates",
      "set.checkUpdateFail": "Couldn't check for updates",
      "set.resetPos": "Reset window position",
      "set.resetPosDesc": "Return the window to its default place",
      "set.resetBtn": "Reset",
      "set.posReset": "Window position reset",
      "set.clearCache": "Clear cache",
      "set.clearCacheDesc": "Delete saved check results",
      "set.clearBtn": "Clear",
      "set.cacheCleared": "Cache cleared",
      "set.data": "Data",
      "set.dataDesc": "Export / import of the script's local data",
      "set.exportBtn": "📥 Export",
      "set.importBtn": "📤 Import",
      "set.cloud": "Cloud saves",
      "set.cloudHint": "Backup on the bot's server · one per account",
      "set.cloudSave": "☁️ Save",
      "set.cloudLoad": "📥 Restore",
      "set.cloudDelete": "🗑 Delete",
      "set.needTg": "Link Telegram first",
      "set.startStateToast": "Start state: {v}",
      // export / import
      "data.exportTitle": "Export data",
      "data.accounts": "Accounts:",
      "data.current": " — current",
      "data.fieldsLine": "<strong>Data:</strong> settings, cache, history, exceptions, blocks, tags, changes, window position",
      "data.includeJwt": "Include account JWTs",
      "data.encrypt": "Encrypt with a password",
      "data.password": "Password",
      "data.repeat": "Repeat",
      "data.jwtWarning": "⚠️ Unencrypted JWT — don't share the file with others.",
      "data.download": "Download",
      "data.pwMismatch": "Passwords don't match or are empty",
      "data.pickAccount": "Pick at least one account",
      "data.exported": "✓ Export: {n} acc.",
      "data.importTitle": "Import data",
      "data.foreignFile": "The file is from another account ({name} · id {id}).\nLoad into the current one ({cur})?",
      "data.importCancelled": "Import cancelled",
      "data.imported": "✓ Data imported",
      "data.importedN": "✓ Imported: {n} acc.",
      "data.importedNw": "✓ Imported: {n} acc., {e} JWTs not decrypted",
      "data.importJsonError": "Import failed: invalid JSON",
      "data.readError": "Couldn't read the file",
      "data.noAccounts": "The file contains no accounts",
      "data.pwPrompt": "Enter the password to decrypt the JWT",
      "data.jwtPlain": "The file contains unencrypted JWTs. Continue the import?",
      // cloud saves
      "cloud.title": "Cloud save",
      "cloud.needTg": "Link Telegram first",
      "cloud.statusNeedTg": "Link Telegram to save to the cloud",
      "cloud.lastBackup": "Last backup: {t}",
      "cloud.noBackups": "No backups yet · one per account",
      "cloud.saveConfirm": "Save data to the cloud?",
      "cloud.saveConfirmOverwrite": "Save data to the cloud? The existing backup will be overwritten (currently from {t}).",
      "cloud.saving": "Saving to the cloud…",
      "cloud.saved": "✓ Backup saved to the cloud",
      "cloud.saveError": "Save failed: {e}",
      "cloud.loadConfirm": "Restore the backup from {t}? Account data from the backup will replace the current data.",
      "cloud.loadError": "Load failed: {e}",
      "cloud.noBackupToast": "There is no backup in the cloud yet",
      "cloud.deleteConfirm": "Delete the cloud backup? This action can't be undone.",
      "cloud.deleting": "Deleting the backup…",
      "cloud.deleted": "✓ Backup deleted",
      "cloud.deleteError": "Delete failed: {e}",
      "cloud.serverDown": "server unavailable",
      "cloud.needSupportTitle": "Project support required",
      "cloud.needSupportText": "Cloud saves are available after a donation — the same one that turns off ads. Open “Turn off ads” to see the amount and make a transfer.",
      "cloud.needSupportOpen": "Turn off ads",
      "cloud.needSupportStatus": "Available after supporting the project",
      "theme.needSupportText": "Premium themes unlock with a donation — the same one that turns off ads. Open “Turn off ads” to see the amount and make a transfer.",
      "set.showAds": "Show ads",
      "set.showAdsDesc": "Can be turned off after supporting the project",
      "ads.hideNeedSupportText": "You can hide ads after a donation — the same one that unlocks cloud saves and premium themes. Open “Turn off ads” to see the amount and make a transfer.",
      "ads.turnedOff": "Ads hidden",
      "ads.turnedOn": "Ads enabled",
      // window, badge, footer
      "ui.badgeDefault": "Checking…",
      "ui.badgeHint": "click to open the panel",
      "ui.badgeTitle": "Duolingo Helper — click to open the panel",
      "ui.about": "About",
      "ui.bug": "Report a bug",
      "ui.minimize": "Minimize",
      "ui.restore": "Restore",
      "ui.close": "Close",
      "ui.ok": "Got it",
      "ui.install": "⬆️ Install",
      "ui.donate": "Support the project",
      "ui.license": "License",
      "ad.snooze": "✕ hide for a while",
      "ad.open": "Open",
      "ad.skip": "Close",
      "donate.title": "Support the project",
      "donate.wallets": "Wallets",
      "donate.loading": "Loading…",
      "donate.noWallets": "No wallets yet.",
      "donate.loadFail": "Failed to load.",
      "donate.copied": "✓ Address copied",
      "donate.copyFail": "Copy failed",
      "donate.copy": "Copy address",
      "donate.removeAds": "Turn off ads",
      "donate.removeAdsHint": "Pick a currency, send the amount and put the payment code in the comment.",
      "donate.noPrices": "Prices not set yet.",
      "donate.createRequest": "Create request",
      "donate.price": "Price",
      "donate.payTo": "Send to",
      "donate.payCode": "Payment code",
      "donate.payNote": "Put the code in the payment comment — that's how we'll find it.",
      "donate.requestSent": "Request created — an admin will confirm after payment.",
      "ui.statsOpened": "✓ Stats opened in a new tab",
      "ui.noAccount": "Couldn't detect the account",
      "ui.noAccount2": "Couldn't detect your account",
      // updates
      "upd.banner": "🆕 Update available: v{a} → v{b}",
      "upd.installing": "Installing the update… reloading in {n}…",
      "upd.checking": "⏳ Checking...",
      "upd.found": "Update found — see the banner at the top of the panel",
      "upd.none": "✓ No updates, the version is up to date",
      // help
      "help.title": "Help",
      "help.intro": "A userscript for Tampermonkey — an extension for Duolingo.\nIt helps you keep track of follows, clean up friends, keep your streak\nand speed up routine work in your account.",
      "help.whatCan": "What it can do:",
      "help.f1": "Follow-back checking on profiles and in the friends list",
      "help.f2": "Who followed / unfollowed, action history with undo",
      "help.f3": "Unfollowing, blocking, exceptions (🛡), block list",
      "help.f4": "Inactive friends: streak, XP, mass actions",
      "help.f5": "Heart protection, short lessons, auto solver",
      "help.f6": "Quests, shop, gems, streak, league, XP boost",
      "help.credits1": "Some mechanics (lessons, quests, shop, gems, league, XP)\nwere written from scratch, inspired by a user's project",
      "help.credits2": "The idea of user tags came from",
      "help.warn": "Mass actions and cheats are at your own risk.\nThe JWT token is not sent to third parties.",
      "help.warn2": "Remember that by using cheat features you won't learn the language — they are made for fun!",
      // license
      "lic.title": "License",
      "lic.free": "✅ Use for free",
      "lic.share": "✅ Share with attribution",
      "lic.commercial": "❌ Commercial use",
      "lic.derivatives": "❌ Modifications and derivatives",
      "lic.commercialNote": "For commercial use, contact the author to obtain a license.",
      "lic.full": "Full text",
      // bug report (modal and template)
      "bug.title": "🐛 Bug report",
      "bug.how": "How do you want to send the bug report?",
      "bug.version": "**Script version:** ",
      "bug.browser": "**Browser:** ",
      "bug.theme": "**Window theme:** ",
      "bug.steps": "**Steps to reproduce:**",
      "bug.expected": "**Expected behavior:**",
      "bug.actual": "**Actual behavior:**",
      "bug.extra": "**Additional:**",
      // toggles (extra)
      "tg.autoOn": "Auto-check enabled",
      "tg.autoOff": "Auto-check disabled",
      "tg.badgeOn": "Badge enabled",
      "tg.badgeOff": "Badge disabled",
      "tg.freeMaxOn": "Free Max / Super enabled",
      "tg.freeMaxOff": "Free Max / Super disabled",
      "tg.xpBoostOn": "Fake XP boost enabled",
      "tg.xpBoostOff": "Fake XP boost disabled",
      "tg.xpBoost15": "Fake x2 · 15 min",
      "tg.xpBoost60": "Fake x2 · 60 min",
      "tg.heartsOn": "on — hearts are not spent",
      "tg.heartsOff": "off — spending as usual",
      // pluralization (key.one / base = other)
      "ap.start.one": "Auto-practice: start ({n} lesson)",
      "ap.done.one": "Done: {n} lesson",
      "m.confirmNonf.one": "Unfollow {n} user who doesn't follow you back?",
      "m.confirmAll.one": "Unfollow {n} user? Exceptions (🛡) untouched.",
      "m.confirmAll2.one": "Really unfollow {n} person? This can't be undone with one button (undo is in \"History\").",
      "m.logAll.one": "unfollow {n} user",
      "m.confirmInactive.one": "Unfollow {n} inactive subscription (threshold {d} d.)?",
      "m.confirmBlock.one": "Block {n} inactive subscription (threshold {d} d.)?",
      "quest.metrics.one": "✓ {label}: {n} metric",
    },
  };

  function uiLang() {
    return (DATA.settings && DATA.settings.lang) || "ru";
  }

  /**
   * Категория множественного числа (CLDR-подобная).
   * ru/uk: one/few/many; en: one/other; для будущих языков — отдельные ветки
   * (pl и cs уже готовы, новые добавляются по образцу).
   */
  function pluralCat(lang, n) {
    const v = Math.abs(Math.round(Number(n) || 0));
    const mod10 = v % 10;
    const mod100 = v % 100;
    if (lang === "en") return v === 1 ? "one" : "other";
    if (lang === "pl") {
      if (v === 1) return "one";
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "few";
      return "many";
    }
    if (lang === "cs") {
      if (v === 1) return "one";
      if (v >= 2 && v <= 4) return "few";
      return "other";
    }
    // ru, uk и другие славянские
    if (mod10 === 1 && mod100 !== 11) return "one";
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "few";
    return "many";
  }

  /** Перевод: t("key") или t("key", { n: 5 }) для плейсхолдеров {n}.
   *  Плюрализация: при params.count (или params.n) выбирается форма
   *  key.one / key.few / key.many / key.other; при её отсутствии — базовый ключ. */
  function t(key, params) {
    const lang = uiLang();
    const dict = I18N[lang] || I18N.ru;
    let s = null;
    const count = params && (params.count != null ? params.count : params.n);
    if (count != null) {
      const plural = dict[key + "." + pluralCat(lang, count)];
      if (plural != null) s = plural;
    }
    if (s == null) s = dict[key] != null ? dict[key] : (I18N.ru[key] != null ? I18N.ru[key] : key);
    if (params) {
      for (const k of Object.keys(params)) {
        s = s.split("{" + k + "}").join(String(params[k]));
      }
    }
    return s;
  }

  /** Локаль для чисел/дат. */
  function uiLocale() {
    return uiLang() === "en" ? "en-US" : "ru-RU";
  }

  function fmtNum(n) {
    return (Number(n) || 0).toLocaleString(uiLocale());
  }

  function defaultSettings() {
    return {
      autoCheck: true,
      cacheMinutes: 30,
      requestDelay: 350,
      inactiveDays: 7,
      activitySort: "xp_desc",
      showBadge: true,
      showAds: true,
      badgePos: "top-right",
      accent: "#58cc02",
      winPos: null,
      fabPos: null,
      openOnStart: false,
      startState: "remember",
      windowState: "closed",
      theme: "win95",
      protectHearts: true,
      lessonShortener: false,
    storiesShortener: false,
    freeSuper: false,
      autoSolver: false,
      fakeXpBoost: false,
      xpBoostMins: 15,
      streakSaver: false,
      autoDailyQuest: false,
      notifyHideSec: 5,
    lbGapRefresh: 2,
    };
  }

  function emptyAccount() {
    return {
      // lang здесь, а не в defaultSettings(): только новые аккаунты стартуют с en
      settings: { ...defaultSettings(), lang: "en" },
      followCache: {},
      me: null,
      actionLog: [],
      excludeList: [],
      blockList: [],
      friendSnapshots: [],
      friendChanges: [],
      friendChangesUnread: 0,
      userTags: {},
      stats: { xpLog: [], leagueLog: [], lastSnapshot: null },
      privacySnapshot: {},
    };
  }

  function loadData() {
    const raw = GM_getValue(STORAGE_KEY, null);
    let parsed = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {}
    }
    let accounts = (parsed && parsed.accounts) || {};

    // миграция: старый формат (настройки и данные вперемешку)
    if (!parsed || !parsed.accounts) {
      const legacy = emptyAccount();
      if (parsed) {
        if (parsed.settings) {
          legacy.settings = { ...defaultSettings(), ...parsed.settings };
        }
        for (const k of ACCOUNT_FIELDS) {
          if (k === "settings") continue;
          if (parsed[k] !== undefined) legacy[k] = parsed[k];
        }
      }
      const myId = getMyId() || "anon";
      accounts = { [myId]: legacy };
    }

    return { accounts };
  }

  function currentAccountId() {
    return getMyId() || "anon";
  }

  function saveToSlot(slotId) {
    if (!slotId) return;
    // перечитываем актуальный store из GM — чтобы не затереть данные других вкладок
    let freshStore = { accounts: {} };
    try {
      const raw = GM_getValue(STORAGE_KEY, null);
      if (raw) freshStore = JSON.parse(raw) || { accounts: {} };
    } catch {}
    freshStore.accounts = freshStore.accounts || {};
    const prev = freshStore.accounts[slotId] || {};
    const acc = { settings: DATA.settings };
    for (const k of ACCOUNT_FIELDS) {
      if (k === "settings") continue;
      acc[k] = DATA[k];
    }
    // мержим userTags — побеждает более свежий таймстемп
    const localTags = DATA.userTags || {};
    const prevTags = (prev.userTags && typeof prev.userTags === "object") ? prev.userTags : {};
    const merged = {};
    const allKeys = new Set([...Object.keys(prevTags), ...Object.keys(localTags)]);
    for (const key of allKeys) {
      const a = prevTags[key];
      const b = localTags[key];
      const aTime = (a && (a.updatedAt || a.deletedAt)) || 0;
      const bTime = (b && (b.updatedAt || b.deletedAt)) || 0;
      if (!a) merged[key] = b;
      else if (!b) merged[key] = a;
      else merged[key] = bTime >= aTime ? b : a;
    }
    // убираем tombstones старше 30 дней
    const cutoff = Date.now() - 30 * 86400000;
    for (const key of Object.keys(merged)) {
      if (merged[key].deleted && (merged[key].deletedAt || 0) < cutoff) {
        delete merged[key];
      }
    }
    acc.userTags = merged;
    // не пишем чужое me — если id не совпадает со слотом
    if (acc.me && String(acc.me.id) !== String(slotId)) {
      acc.me = prev.me && String(prev.me.id) === String(slotId) ? prev.me : null;
    }
    // сохраняем jwt / username / label / updatedAt из предыдущего слота
    if (prev.jwt) acc.jwt = prev.jwt;
    if (prev.username) acc.username = prev.username;
    if (prev.label) acc.label = prev.label;
    if (prev.updatedAt) acc.updatedAt = prev.updatedAt;
    freshStore.accounts[slotId] = acc;
    DATA._store = freshStore;
    GM_setValue(STORAGE_KEY, JSON.stringify(freshStore));
  }

  function saveData() {
    // пишем строго в активный слот (DATA._accountId), не в слот по JWT
    // — иначе при смене JWT настройки старого аккаунта уедут в чужой слот
    saveToSlot(DATA._accountId || currentAccountId());
  }

  /** Переключает контекст на аккаунт userId (или создаёт пустой слот). */
  function switchAccount(userId) {
    const id = String(userId || "anon");
    if (DATA._accountId === id) return;
    if (DATA._accountId) saveToSlot(DATA._accountId);
    const store = DATA._store;
    store.accounts = store.accounts || {};
    if (!store.accounts[id]) store.accounts[id] = emptyAccount();
    const acc = store.accounts[id];
    DATA.settings = { ...defaultSettings(), ...(acc.settings || {}) };
    const def = emptyAccount();
    for (const k of ACCOUNT_FIELDS) {
      if (k === "settings") continue;
      DATA[k] = acc[k] !== undefined ? acc[k] : def[k];
    }
    DATA.me = (acc.me && String(acc.me.id) === id) ? acc.me : (id === "anon" ? null : { id });
    DATA._accountId = id;
    if (typeof resetLiveCaches === "function") resetLiveCaches();
    if (typeof refreshUiForAccount === "function") refreshUiForAccount();
  }

  const _store = loadData();
  let DATA = {
    _store,
    _accountId: null,
    ...emptyAccount(),
  };
  switchAccount(currentAccountId());

  // ========== Шифрование JWT (AES-GCM через Web Crypto) ==========
  async function deriveKey(password, salt) {
    const enc = new TextEncoder();
    const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  async function encryptJWT(jwt, password) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(password, salt);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(jwt));
    return {
      v: 1,
      salt: btoa(String.fromCharCode(...salt)),
      iv: btoa(String.fromCharCode(...iv)),
      data: btoa(String.fromCharCode(...new Uint8Array(cipher))),
    };
  }

  async function decryptJWT(encObj, password) {
    try {
      const dec = new TextDecoder();
      const salt = Uint8Array.from(atob(encObj.salt), (c) => c.charCodeAt(0));
      const iv = Uint8Array.from(atob(encObj.iv), (c) => c.charCodeAt(0));
      const data = Uint8Array.from(atob(encObj.data), (c) => c.charCodeAt(0));
      const key = await deriveKey(password, salt);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
      return dec.decode(plain);
    } catch {
      return null;
    }
  }

  /** Сохраняет JWT текущего аккаунта в слот (открытым текстом — шифруется при экспорте). */
  function captureJWT() {
    const jwt = getToken();
    if (!jwt) return;
    // всегда берём id из JWT, а не из DATA._accountId (может быть устаревшим)
    const id = currentAccountId();
    if (!id || id === "anon") return;
    const store = DATA._store;
    if (!store) return;
    store.accounts = store.accounts || {};
    if (!store.accounts[id]) store.accounts[id] = emptyAccount();
    store.accounts[id].jwt = jwt;
    store.accounts[id].username = (DATA.me && String(DATA.me.id) === id && DATA.me.username) || store.accounts[id].username || "";
    store.accounts[id].updatedAt = Date.now();
    GM_setValue(STORAGE_KEY, JSON.stringify(store));
  }

  // периодически запоминаем JWT (если пользователь залогинился)
  setTimeout(() => { try { captureJWT(); } catch {} }, 3000);

  // ========== API ==========
  function getToken() {
    // пробуем разные источники
    const sources = [
      () => document.cookie,
      () => (typeof unsafeWindow !== "undefined" ? unsafeWindow.document.cookie : ""),
    ];
    for (const get of sources) {
      try {
        const m = get().match(/(^| )jwt_token=([^;]+)/);
        if (m && m[2]) {
          try { return decodeURIComponent(m[2]); } catch { return m[2]; }
        }
      } catch {}
    }
    for (const k of ["jwt_token", "jwtToken", "duolingo_jwt"]) {
      const v = localStorage.getItem(k);
      if (v) return v;
    }
    return null;
  }

  function readJwt(jwt) {
    try {
      if (!jwt || jwt.split(".").length < 2) return null;
      const b64 = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
      const json = decodeURIComponent(
        atob(pad)
          .split("")
          .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
          .join(""),
      );
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  function getMyId() {
    const t = getToken();
    if (!t) return null;
    const p = readJwt(t);
    return p && p.sub ? String(p.sub) : null;
  }

  async function apiGet(url) {
    const res = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json" },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  async function getMe(force = false) {
    const myId = getMyId();
    if (!myId) return null;
    const prevAcc = DATA._accountId;
    switchAccount(myId); // на случай смены аккаунта в этой вкладке
    if (prevAcc && prevAcc !== DATA._accountId) {
      // сбросить кеши, привязанные к аккаунту
      if (typeof resetLiveCaches === "function") resetLiveCaches();
    }
    if (!force && DATA.me && String(DATA.me.id) === myId) return DATA.me;
    try {
      const u = await apiGet(
        `${API.users}/${myId}?fields=id,username,name,picture`,
      );
      const meObj = {
        id: String(u.id ?? myId),
        username: u.username || "",
        name: u.name || u.username || "",
        picture: u.picture || null,
      };
      // гонка: пока шёл запрос, аккаунт мог смениться — чужие данные не пишем
      if (String(DATA._accountId) === myId) {
        DATA.me = meObj;
        saveData();
        try { captureJWT(); } catch {}
      }
      return meObj;
    } catch (e) {
      console.warn("[DuoHelper] getMe failed", e);
      return (DATA.me && String(DATA.me.id) === myId) ? DATA.me : { id: myId, username: "", name: "" };
    }
  }

  /** username -> { id, name, username, picture } */
  async function resolveUser(username) {
    const data = await apiGet(
      `${API.users}?username=${encodeURIComponent(username)}`,
    );
    const found = (data.users || [])[0];
    if (!found) return null;
    return {
      id: String(found.id),
      username: found.username || username,
      name: found.name || found.displayName || found.username || username,
      picture: found.picture || null,
    };
  }

  /**
   * Достаёт список followers|following пользователя.
   * Формат ответа (проверено на DuoXJS):
   *   { followers: { users: [{ userId, displayName, ... }] } }
   *   { following: { users: [{ userId, displayName, ... }] } }
   */
  async function fetchUserList(userId, kind) {
    const users = [];
    let cursor = null;
    let page = 0;
    const maxPages = 30;

    while (page < maxPages) {
      let url = `${API.friends}/users/${userId}/${kind}?viewerId=${userId}&limit=100`;
      if (cursor) url += `&cursor=${encodeURIComponent(cursor)}`;

      const data = await apiGet(url);
      const bucket = data[kind] || data;
      const pageUsers = bucket.users || bucket || [];
      if (Array.isArray(pageUsers)) {
        for (const u of pageUsers) users.push(u);
      }

      cursor =
        bucket.nextCursor ||
        bucket.cursor ||
        data.nextCursor ||
        data.cursor ||
        null;
      const hasMore =
        bucket.hasMore ??
        data.hasMore ??
        (cursor !== null && pageUsers.length > 0);

      if (!hasMore || !cursor || pageUsers.length === 0) break;
      page++;
    }

    return users.map((u) => ({
      userId: String(u.userId ?? u.id ?? ""),
      username: u.username || "",
      displayName: u.displayName || u.name || u.username || "",
      picture: u.picture || u.avatar || null,
    }));
  }

  /** Проверяет, подписан ли `target` на меня. */
  async function checkFollowsMe(targetUsername, targetId) {
    const me = await getMe();
    if (!me || !me.id) throw new Error(t("ui.noAccount2"));

    const meId = String(me.id);
    const meName = (me.username || "").toLowerCase();

    // 1) Их подписки — есть ли я среди них
    if (targetId) {
      try {
        const theirFollowing = await fetchUserList(targetId, "following");
        const hit = theirFollowing.find(
          (u) =>
            String(u.userId) === meId ||
            (meName && u.username && u.username.toLowerCase() === meName),
        );
        if (hit) return true;
        // если список реально вернулся, но меня нет — уже ответ
        if (theirFollowing.length > 0) return false;
      } catch (e) {
        console.warn("[DuoHelper] their following failed", e);
      }
    }

    // 2) Мои подписчики — есть ли он среди них
    const myFollowers = await fetchUserList(meId, "followers");
    const tId = targetId ? String(targetId) : null;
    const tName = (targetUsername || "").toLowerCase();
    return myFollowers.some(
      (u) =>
        (tId && String(u.userId) === tId) ||
        (tName && u.username && u.username.toLowerCase() === tName),
    );
  }

  function getCached(username) {
    if (!username) return null;
    const key = username.toLowerCase();
    const entry = DATA.followCache[key];
    if (!entry) return null;
    const ttl = (DATA.settings.cacheMinutes || 30) * 60 * 1000;
    if (Date.now() - (entry.checkedAt || 0) > ttl) return null;
    return entry;
  }

  function setCached(username, entry) {
    if (!username) return;
    DATA.followCache[username.toLowerCase()] = {
      ...entry,
      checkedAt: Date.now(),
    };
    saveData();
  }

  /**
   * Выкидывает устаревшую запись кеша подписки (по нику или их id) —
   * вызывается, когда бот сообщил об изменении подписки.
   */
  function invalidateFollowCache(username, userId) {
    DATA.followCache = DATA.followCache || {};
    const uname = String(username || "").toLowerCase().replace(/^@/, "");
    let changed = false;
    for (const key of Object.keys(DATA.followCache)) {
      const e = DATA.followCache[key];
      if (!e) continue;
      const byName = uname && key === uname;
      const byId = userId && String(e.theirId) === String(userId);
      if (byName || byId) {
        delete DATA.followCache[key];
        changed = true;
      }
    }
    return changed;
  }

  // ========== URL / SPA ==========
  function getProfileUsername() {
    const m = location.pathname.match(/^\/profile\/([^/]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function isProfilePage() {
    return /^\/profile\/[^/]+/.test(location.pathname);
  }

  /** Свой профиль? Тогда проверка подписки не нужна. */
  function isOwnProfile(username) {
    if (!username) return false;
    const u = String(username).toLowerCase().replace(/^@/, "");
    // 1) по username из DATA.me
    const meName = (DATA.me && DATA.me.username ? String(DATA.me.username) : "")
      .toLowerCase()
      .replace(/^@/, "");
    if (meName && meName === u) return true;
    // 2) по userId из JWT vs userId из кеша
    const myId = getMyId();
    if (myId) {
      try {
        const rows = (friendsCache && friendsCache.rows) || [];
        for (const r of rows) {
          if ((r.username || "").toLowerCase() === u && String(r.userId) === myId) return true;
        }
      } catch {}
      try {
        const fc = DATA.followCache || {};
        for (const key of Object.keys(fc)) {
          if (key.toLowerCase() === u) {
            const entry = fc[key];
            if (entry && entry.theirId && String(entry.theirId) === myId) return true;
          }
        }
      } catch {}
    }
    return false;
  }

  // ========== UI ==========
  let shadow = null;
  let els = {};

  function createUI() {
    const old = document.getElementById(HOST_ID);
    if (old) old.remove();

    const host = document.createElement("div");
    host.id = HOST_ID;
    host.setAttribute(MARKER_ATTR, "1");
    host.style.cssText =
      "all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
    document.documentElement.appendChild(host);

    shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
            *, *::before, *::after { box-sizing: border-box; }

            /* ===== Notification stack ===== */
            .dh-notifs {
                position: fixed;
                top: 16px;
                right: 16px;
                z-index: 2147483647;
                display: flex;
                flex-direction: column;
                gap: 8px;
                pointer-events: none;
                max-width: min(320px, calc(100vw - 32px));
            }
            .dh-notif {
                pointer-events: auto;
                display: flex;
                align-items: flex-start;
                gap: 8px;
                background: linear-gradient(135deg, #1e1e2e, #2a2a3e);
                color: #fff;
                border-radius: 8px;
                border-left: 4px solid #58cc02;
                padding: 10px 12px;
                font: 600 12px/1.35 Tahoma, sans-serif;
                box-shadow: 0 8px 24px rgba(0,0,0,0.35);
                opacity: 0;
                transform: translateX(20px);
                transition: opacity 0.25s ease, transform 0.25s ease;
                cursor: pointer;
            }
            .dh-notif.show {
                opacity: 1;
                transform: translateX(0);
            }
            .dh-notif.error { border-left-color: #e74c3c; }
            .dh-notif.ok { border-left-color: #58cc02; }
            .dh-notif.info { border-left-color: #3498db; }
            .dh-notif.warn { border-left-color: #f39c12; }
            .dh-notif-icon {
                font-size: 14px;
                line-height: 1.2;
                flex-shrink: 0;
            }
            .dh-notif-text {
                flex: 1;
                min-width: 0;
                word-break: break-word;
            }
            /* Notifs — Vista */
            .dh-notifs.dh-theme-vista .dh-notif {
                background: linear-gradient(135deg, #E8EEF4, #D0DCE8);
                color: #1A1A1A;
                border-radius: 10px;
            }
            /* Notifs — Win95 */
            .dh-notifs.dh-theme-win95 .dh-notif {
                background: #C0C0C0;
                color: #000;
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #808080 #808080 #FFF;
                border-left: 4px solid #58cc02;
                font-family: "MS Sans Serif", Tahoma, sans-serif;
            }
            /* Notifs — MacOS */
            .dh-notifs.dh-theme-macos .dh-notif {
                background: rgba(255,255,255,0.92);
                color: #333;
                border-radius: 10px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.18);
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
                border-left-width: 4px;
            }
            /* Notifs — iOS old */
            .dh-notifs.dh-theme-iosold .dh-notif {
                background: linear-gradient(to bottom, #F0F0F0, #D0D0D0);
                color: #222;
                border-radius: 12px;
                border: 1px solid #A0A0A0;
                border-left: 4px solid #58cc02;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            }
            /* Notifs — Die my Darling */
            .dh-notifs.dh-theme-dmd .dh-notif {
                background: linear-gradient(135deg, #2A0808, #1A0A0A);
                color: #E0C0C0;
                border-radius: 3px;
                border-left-color: #FF4444;
                font-family: Georgia, "Times New Roman", serif;
            }
            .dh-notifs.dh-theme-dmd .dh-notif.error { border-left-color: #FF4444; }
            .dh-notifs.dh-theme-dmd .dh-notif.ok { border-left-color: #CC2222; }
            .dh-notifs.dh-theme-dmd .dh-notif.info { border-left-color: #AA4444; }
            .dh-notifs.dh-theme-dmd .dh-notif.warn { border-left-color: #FF6644; }
            /* Notifs — Win11 */
            .dh-notifs.dh-theme-win11 .dh-notif {
                background: #FFFFFF;
                color: #1A1A1A;
                border-radius: 8px;
                border: 1px solid #E5E5E5;
                border-left: 4px solid #0067C0;
                box-shadow: 0 8px 24px rgba(0,0,0,0.12);
                font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
            }
            .dh-notifs.dh-theme-win11 .dh-notif.error { border-left-color: #C42B1C; }
            .dh-notifs.dh-theme-win11 .dh-notif.ok { border-left-color: #0F7B0F; }
            .dh-notifs.dh-theme-win11 .dh-notif.info { border-left-color: #0067C0; }
            .dh-notifs.dh-theme-win11 .dh-notif.warn { border-left-color: #9D5D00; }
            /* Notifs — Material 3 Light */
            .dh-notifs.dh-theme-m3l .dh-notif {
                background: #322F35;
                color: #F5EFF7;
                border-radius: 4px;
                border-left-color: #6750A4;
                font-family: "Roboto", "Segoe UI", sans-serif;
            }
            /* Notifs — Material 3 Dark */
            .dh-notifs.dh-theme-m3d .dh-notif {
                background: #E6E0E9;
                color: #322F35;
                border-radius: 4px;
                border-left-color: #D0BCFF;
                font-family: "Roboto", "Segoe UI", sans-serif;
            }
            /* Notifs — iOS Liquid Glass */
            .dh-notifs.dh-theme-glass .dh-notif {
                background: rgba(30,20,50,0.85);
                backdrop-filter: blur(24px) saturate(160%);
                -webkit-backdrop-filter: blur(24px) saturate(160%);
                color: rgba(255,255,255,0.96);
                border-radius: 20px;
                border: 1px solid rgba(255,255,255,0.12);
                border-left: 4px solid #0A84FF;
                box-shadow: 0 8px 32px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.15);
                font-family: -apple-system, "SF Pro Text", sans-serif;
            }

            /* ===== FAB ===== */
            .dh-fab {
                position: fixed;
                bottom: 24px;
                left: 24px;
                width: 34px;
                height: 24px;
                border-radius: 12px;
                background: linear-gradient(135deg, rgba(88,204,2,0.35), rgba(88,204,2,0.65));
                border: none;
                color: white;
                font-size: 15px;
                cursor: pointer;
                z-index: 2147483646;
                box-shadow: 0 4px 24px rgba(88,204,2,0.4);
                transition: transform 0.25s cubic-bezier(.4,2,.6,1), box-shadow 0.3s;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0;
                animation: dh-fab-pulse 3s ease-in-out infinite;
                pointer-events: auto;
                cursor: grab;
                user-select: none;
                -webkit-user-select: none;
            }
            .dh-fab:active { cursor: grabbing; }
            .dh-fab:hover {
                transform: scale(1.12) rotate(-5deg);
                box-shadow: 0 8px 32px rgba(88,204,2,0.6), 0 0 0 6px rgba(88,204,2,0.15);
            }
            .dh-fab:active { transform: scale(0.95); }
            @keyframes dh-fab-pulse {
                0%, 100% { box-shadow: 0 4px 24px rgba(88,204,2,0.4), 0 0 0 0 rgba(88,204,2,0); }
                50% { box-shadow: 0 4px 24px rgba(88,204,2,0.4), 0 0 0 8px rgba(88,204,2,0.08); }
            }

            /* ===== Badge on profile ===== */
            .dh-badge {
                position: fixed;
                top: 88px;
                right: 24px;
                z-index: 2147483645;
                pointer-events: auto;
                display: none;
                align-items: center;
                gap: 8px;
                padding: 10px 16px;
                border-radius: 14px;
                font: 700 13px/1.3 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
                box-shadow: 0 8px 28px rgba(0,0,0,0.35);
                cursor: pointer;
                transition: transform 0.2s, filter 0.2s;
                backdrop-filter: blur(12px);
                border: 1px solid rgba(255,255,255,0.12);
                max-width: 280px;
            }
            .dh-badge:hover { transform: translateY(-2px); filter: brightness(1.08); }
            .dh-badge.visible { display: inline-flex; }
            .dh-badge.yes {
                background: linear-gradient(135deg, rgba(46,204,113,0.92), rgba(39,174,96,0.92));
                color: #fff;
            }
            .dh-badge.no {
                background: linear-gradient(135deg, rgba(231,76,60,0.92), rgba(192,57,43,0.92));
                color: #fff;
            }
            .dh-badge.checking {
                background: linear-gradient(135deg, rgba(52,73,94,0.92), rgba(44,62,80,0.92));
                color: #ecf0f1;
            }
            .dh-badge.error {
                background: linear-gradient(135deg, rgba(243,156,18,0.92), rgba(211,84,0,0.92));
                color: #fff;
            }
            .dh-badge .dh-badge-icon { font-size: 16px; line-height: 1; }
            .dh-badge .dh-badge-sub {
                display: block;
                font-size: 10px;
                font-weight: 500;
                opacity: 0.85;
                margin-top: 2px;
            }

            /* ===== Modal ===== */
            /* ===== XP Window ===== */
            .dh-modal {
                position: fixed;
                left: 420px;
                top: 120px;
                pointer-events: auto;
                width: 420px;
                max-width: 92vw;
                max-height: 78vh;
                z-index: 2147483645;
                display: none;
                flex-direction: column;
                background: #ECE9D8;
                border: 3px solid;
                border-color: #0055EA #003DD7 #003DD7 #0055EA;
                border-radius: 8px 8px 3px 3px;
                box-shadow:
                    2px 2px 12px rgba(0,0,0,0.45),
                    inset 0 0 0 1px rgba(255,255,255,0.12);
                color: #000;
                font-family: Tahoma, 'Segoe UI', sans-serif;
                font-size: 12px;
                line-height: 1.35;
                overflow: hidden;
                overscroll-behavior: contain;
            }
            .dh-modal.open { display: flex; }
            .dh-modal.dh-anim {
                transition:
                    left 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
                    top 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
                    width 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
                    height 0.28s cubic-bezier(0.2, 0.8, 0.2, 1),
                    transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1),
                    opacity 0.28s ease;
            }
            .dh-modal.dh-min {
                max-width: 92vw;
                max-height: none !important;
                width: fit-content;
            }
            .dh-modal.dh-min .dh-body,
            .dh-modal.dh-min .dh-footer {
                display: none !important;
            }
            .dh-modal.dh-min .dh-titlebar {
                border-radius: 5px 5px 3px 3px;
            }
            .dh-modal.dh-min .dh-title-text {
                flex: 0 0 auto;
                max-width: none;
                overflow: visible;
                text-overflow: clip;
                width: auto;
            }
            .dh-modal.dh-min .dh-chip {
                display: none;
            }

            /* Title bar (drag handle) */
            .dh-titlebar {
                height: 30px;
                flex-shrink: 0;
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 0 4px 0 8px;
                cursor: move;
                user-select: none;
                -webkit-user-select: none;
                background: linear-gradient(
                    to bottom,
                    #0A246A 0%,
                    #3A6EA5 4%,
                    #0058EE 8%,
                    #3593FF 18%,
                    #288EFF 40%,
                    #127DFF 65%,
                    #0058EE 88%,
                    #003DD7 93%,
                    #001CB8 98%
                );
                border-radius: 5px 5px 0 0;
                box-shadow: inset 0 1px 0 rgba(255,255,255,0.25);
            }
            .dh-titlebar .dh-title-icon {
                font-size: 15px;
                line-height: 1;
                filter: drop-shadow(0 1px 1px rgba(0,0,0,0.35));
            }
            .dh-titlebar .dh-title-text {
                flex: 1;
                color: #fff;
                font-weight: 700;
                font-size: 13px;
                letter-spacing: 0.2px;
                text-shadow: 1px 1px 2px rgba(0,0,0,0.55);
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .dh-titlebar .dh-chip {
                font-size: 10px;
                background: rgba(255,255,255,0.18);
                color: #fff;
                padding: 1px 7px;
                border-radius: 8px;
                font-weight: 600;
                text-shadow: none;
            }

            /* XP window buttons */
            .dh-win-btns { display: flex; gap: 2px; flex-shrink: 0; }
            .dh-win-btn {
                width: 22px;
                height: 22px;
                border-radius: 3px;
                border: 1px solid rgba(255,255,255,0.55);
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 13px;
                font-weight: 700;
                line-height: 1;
                padding: 0;
                font-family: Tahoma, sans-serif;
                color: #fff;
                text-shadow: 1px 1px 1px rgba(0,0,0,0.4);
            }
            .dh-win-btn.min {
                background: linear-gradient(to bottom, #4080FF, #1050D0);
            }
            .dh-win-btn.close {
                background: linear-gradient(to bottom, #F5875C, #E03C15);
            }
            .dh-win-btn:hover { filter: brightness(1.12); }
            .dh-win-btn:active { filter: brightness(0.9); }

            /* Body */
            .dh-body {
                flex: 1;
                overflow: hidden;
                padding: 10px 12px 12px;
                background: #ECE9D8;
                display: flex;
                flex-direction: column;
                gap: 10px;
                overscroll-behavior: contain;
            }
            .dh-body::-webkit-scrollbar { width: 14px; }
            .dh-body::-webkit-scrollbar-track {
                background: #F1F1F1;
                border-left: 1px solid #D6D2B8;
            }
            .dh-body::-webkit-scrollbar-thumb {
                background: linear-gradient(to right, #F5F4EA, #C8C4A8);
                border: 1px solid #9C9A7E;
                border-radius: 2px;
            }

            /* ===== Tabs (XP) ===== */
            .dh-tabs {
                display: flex;
                gap: 2px;
                margin: 0 0 -1px;
                padding: 0 0 0 4px;
                position: relative;
                z-index: 1;
            }
            .dh-tab {
                padding: 5px 12px;
                border: 1px solid #919B9C;
                border-bottom: none;
                background: linear-gradient(to bottom, #F0EDE1 0%, #DCD8C8 100%);
                color: #333;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
                border-radius: 3px 3px 0 0;
                font-family: Tahoma, sans-serif;
                position: relative;
                top: 1px;
            }
            .dh-tab.active {
                background: #ECE9D8;
                color: #0A246A;
                top: 1px;
                z-index: 2;
                box-shadow: 0 1px 0 #ECE9D8;
            }
            .dh-tab:hover:not(.active) { background: linear-gradient(to bottom, #F8F6EE, #E5E1D0); }

            .dh-tab-content {
                display: none;
                flex-direction: column;
                gap: 10px;
                flex: 1;
                min-height: 0;
                overscroll-behavior: contain;
            }
            .dh-tab-content.active { display: flex; }
            .dh-tab-content[data-tab="friends"].active {
                overflow: hidden;
            }
            .dh-tab-content:not([data-tab="friends"]).active {
                overflow-y: auto;
                padding-right: 6px;
            }
            .dh-tab-content[data-tab="friends"] #dh-friends-list,
            .dh-tab-content[data-tab="friends"] #dh-history-list,
            .dh-tab-content[data-tab="friends"] #dh-changes-list,
            .dh-tab-content[data-tab="friends"] #dh-exclude-list,
            .dh-tab-content[data-tab="friends"] #dh-blocks-list {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
                overscroll-behavior: contain;
            }

            /* ===== Inputs / Buttons (XP) ===== */
            .dh-input {
                width: 100%;
                padding: 5px 8px;
                background: #fff;
                border: 2px solid;
                border-color: #7F9DB9 #DFE7F0 #DFE7F0 #7F9DB9;
                border-radius: 1px;
                color: #000;
                font-size: 12px;
                outline: none;
                font-family: Tahoma, sans-serif;
            }
            .dh-input:focus { border-color: #3C7FB1 #B9D5EA #B9D5EA #3C7FB1; }
            .dh-input::placeholder { color: #9A9A9A; }

            .dh-btn {
                padding: 5px 14px;
                border: 1px solid #003C74;
                border-radius: 3px;
                background: linear-gradient(to bottom, #F5F4EA 0%, #E5E1D0 45%, #D2CEB8 100%);
                color: #000;
                font-size: 12px;
                font-weight: 400;
                cursor: pointer;
                font-family: Tahoma, sans-serif;
                white-space: nowrap;
                box-shadow: inset 0 1px 0 rgba(255,255,255,0.7);
            }
            .dh-btn:hover { filter: brightness(1.04); }
            .dh-btn:active {
                background: linear-gradient(to bottom, #D2CEB8, #E5E1D0);
                box-shadow: inset 0 1px 2px rgba(0,0,0,0.12);
            }
            .dh-btn-primary {
                background: linear-gradient(to bottom, #6EC27A 0%, #4FA85C 45%, #3D8F4A 100%);
                border-color: #2D6B36;
                color: #fff;
                font-weight: 700;
                text-shadow: 0 1px 1px rgba(0,0,0,0.25);
            }
            .dh-btn-ghost {
                background: linear-gradient(to bottom, #F5F4EA 0%, #E5E1D0 45%, #D2CEB8 100%);
                border-color: #003C74;
                color: #000;
            }
            .dh-btn-danger {
                background: linear-gradient(to bottom, #E9847A 0%, #D6483A 45%, #B93C30 100%);
                border-color: #8B2A20;
                color: #fff;
                font-weight: 700;
                text-shadow: 0 1px 1px rgba(0,0,0,0.25);
            }
            .dh-btn:disabled {
                color: #9A9A9A;
                background: #ECE9D8;
                border-color: #C0BDA4;
                cursor: not-allowed;
                box-shadow: none;
                filter: none;
            }

            /* ===== Cards ===== */
            .dh-card {
                background: #fff;
                border: 1px solid #919B9C;
                border-radius: 2px;
                padding: 10px 12px;
                box-shadow: inset 0 0 0 1px #F5F4EA;
            }
            .dh-card-title {
                font-size: 10px;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #666;
                margin: 0 0 6px;
                font-weight: 700;
                font-family: Tahoma, sans-serif;
            }
            .dh-status-line {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 13px;
                font-weight: 700;
                font-family: Tahoma, sans-serif;
            }
            .dh-status-line .icon { font-size: 18px; }
            .dh-status-yes { color: #1F7A1F; }
            .dh-status-no { color: #B02A1E; }
            .dh-status-checking { color: #A57A00; }
            .dh-status-error { color: #B06A1E; }
            .dh-muted { color: #666; font-size: 11px; font-weight: 400; }
            .dh-row { display: flex; gap: 6px; align-items: center; }
            .dh-row .dh-input { flex: 1; }

            /* ===== Settings ===== */
            .dh-setting-row {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 7px 2px;
                border-bottom: 1px solid #D6D2B8;
                gap: 10px;
            }
            .dh-setting-label { font-size: 12px; color: #333; flex: 1; }
            .dh-setting-label small {
                display: block;
                color: #777;
                font-size: 10px;
                margin-top: 1px;
            }

            /* ===== Shop cards ===== */
            .dh-shop-grid {
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 6px;
                width: 100%;
                min-width: 0;
                box-sizing: border-box;
            }
            .dh-shop-card {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 10px 6px 8px;
                background: #FDFCF5;
                border: 1px solid #D6D2B8;
                border-radius: 8px;
                text-align: center;
                transition: box-shadow 0.15s;
                height: 130px;
                box-sizing: border-box;
                min-width: 0;
                overflow: hidden;
            }
            .dh-shop-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.1); }
            .dh-shop-card .icon { font-size: 22px; line-height: 1; height: 24px; }
            .dh-shop-card .name {
                font-size: 11px;
                font-weight: 700;
                color: #333;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                max-width: 100%;
                height: 14px;
            }
            .dh-shop-card .desc {
                font-size: 9px;
                color: #777;
                line-height: 1.2;
                height: 22px;
                overflow: hidden;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
            }
            .dh-shop-card .dh-btn {
                padding: 3px 10px;
                font-size: 10px;
                margin-top: auto;
            }

            /* ===== League table ===== */
            .dh-lb-table {
                display: flex;
                flex-direction: column;
                gap: 2px;
            }
            .dh-lb-row {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 5px 8px;
                border-radius: 6px;
                font-size: 11px;
                transition: background 0.15s;
            }
            .dh-lb-row:nth-child(odd) { background: rgba(0,0,0,0.03); }
            .dh-lb-row.me {
                background: rgba(88,204,2,0.15);
                font-weight: 700;
                box-shadow: inset 0 0 0 1.5px #58CC02;
            }
            .dh-lb-row .rank {
                width: 32px;
                text-align: center;
                font-size: 14px;
                flex-shrink: 0;
            }
            .dh-lb-row .name {
                flex: 1;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .dh-lb-row .score {
                flex-shrink: 0;
                width: 56px;
                text-align: right;
                font-variant-numeric: tabular-nums;
                font-weight: 700;
            }
            .dh-lb-row .gap {
                flex-shrink: 0;
                width: 52px;
                text-align: right;
                font-size: 10px;
                color: #777;
                font-variant-numeric: tabular-nums;
            }
            .dh-lb-row .gap.up { color: #1F7A1F; }
            .dh-lb-row .gap.down { color: #B02A1E; }
            .dh-lb-row .lb-acts {
                flex-shrink: 0;
                width: 46px;
                display: flex;
                justify-content: flex-end;
            }
        .dh-lb-act { display: inline-flex; gap: 4px; align-items: center; margin-left: 6px; }
        .dh-lb-state { padding: 2px 8px; font-size: 12px; line-height: 1.2; }
        .dh-lb-state:disabled { opacity: 0.55; }

            .dh-switch {
                position: relative;
                width: 40px;
                height: 22px;
                border-radius: 3px;
                background: linear-gradient(to bottom, #E5E1D0, #C8C4A8);
                border: 1px solid #919B9C;
                cursor: pointer;
                flex-shrink: 0;
            }
            .dh-switch.on {
                background: linear-gradient(to bottom, #6EC27A, #3D8F4A);
                border-color: #2D6B36;
            }
            .dh-switch::after {
                content: "";
                position: absolute;
                top: 2px;
                left: 2px;
                width: 16px;
                height: 16px;
                border-radius: 2px;
                background: linear-gradient(to bottom, #FFF, #E8E4D4);
                border: 1px solid #919B9C;
                transition: transform 0.15s;
            }
            .dh-switch.on::after { transform: translateX(18px); }

            .dh-num-input {
                width: 64px;
                padding: 4px 6px;
                background: #fff;
                border: 2px solid;
                border-color: #7F9DB9 #DFE7F0 #DFE7F0 #7F9DB9;
                border-radius: 1px;
                color: #000;
                font-size: 12px;
                outline: none;
                font-family: Tahoma, sans-serif;
                text-align: center;
            }

            /* ===== Footer ===== */
            .dh-footer {
                display: flex;
                gap: 6px;
                padding: 8px 12px;
                background: #ECE9D8;
                border-top: 1px solid #D6D2B8;
                flex-shrink: 0;
                justify-content: center;
                align-items: center;
            }
            .dh-footer .dh-btn { flex: 1; text-align: center; padding: 6px 10px; }

            .dh-donate-link {
                color: #888;
                font-size: 12px;
                text-decoration: none;
                transition: color 0.2s;
            }
            .dh-donate-link:hover {
                color: #ccc;
                text-decoration: underline;
            }

            /* ===== Ad bar (bottom) ===== */
            .dh-adbar {
                position: fixed;
                left: 16px;
                right: 16px;
                bottom: 12px;
                z-index: 2147483646;
                pointer-events: auto;
                display: flex;
                align-items: center;
                gap: 12px;
                max-width: 720px;
                margin: 0 auto;
                padding: 10px 12px 18px 12px;
                background: #fff;
                color: #222;
                border: 1px solid #c9d1d9;
                border-radius: 10px;
                box-shadow: 0 8px 24px rgba(0,0,0,0.18);
                font: 13px/1.35 system-ui, -apple-system, Segoe UI, sans-serif;
                animation: dh-ad-in 0.25s ease;
            }
            @keyframes dh-ad-in {
                from { opacity: 0; transform: translateY(12px); }
                to { opacity: 1; transform: none; }
            }
            .dh-adbar .dh-ad-img {
                width: 64px;
                height: 64px;
                flex-shrink: 0;
                border-radius: 8px;
                background: #f0f3f6;
                overflow: hidden;
                position: relative;
            }
            .dh-adbar .dh-ad-img img {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                height: 100%;
                object-fit: contain;
            }
            .dh-adbar .dh-ad-body { flex: 1; min-width: 0; }
            .dh-adbar .dh-ad-title {
                font-weight: 600;
                font-size: 13px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .dh-adbar .dh-ad-desc {
                font-size: 12px;
                color: #555;
                display: -webkit-box;
                -webkit-line-clamp: 2;
                -webkit-box-orient: vertical;
                overflow: hidden;
            }
            .dh-adbar .dh-ad-actions {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-shrink: 0;
            }
            .dh-adbar .dh-ad-link {
                display: inline-block;
                padding: 7px 12px;
                border-radius: 8px;
                background: #1b5e9e;
                color: #fff;
                text-decoration: none;
                font-weight: 600;
                font-size: 12px;
                white-space: nowrap;
            }
            .dh-adbar .dh-ad-link:hover { background: #154a7e; }
            .dh-adbar .dh-ad-x {
                border: 1px solid #c9d1d9;
                background: #f7f9fb;
                color: #555;
                border-radius: 8px;
                padding: 6px 8px;
                font-size: 11px;
                cursor: pointer;
                white-space: nowrap;
            }
            .dh-adbar .dh-ad-x:hover { background: #eef2f6; }
            /* тихая кнопка «не показывать сутки» — внизу справа */
            .dh-adbar .dh-ad-snooze {
                position: absolute;
                right: 10px;
                bottom: 6px;
                border: none;
                background: none;
                color: #9aa3ad;
                font-size: 10px;
                cursor: pointer;
                padding: 2px 4px;
                white-space: nowrap;
            }
            .dh-adbar .dh-ad-snooze:hover { color: #5b6670; }
            .dh-adbar.dh-theme-dmd {
                background: #1a1a1a;
                color: #eee;
                border-color: #444;
            }
            .dh-adbar.dh-theme-dmd .dh-ad-desc { color: #bbb; }
            .dh-adbar.dh-theme-dmd .dh-ad-x {
                background: #2a2a2a;
                color: #ccc;
                border-color: #444;
            }
            .dh-adbar.dh-theme-dmd .dh-ad-snooze,
            .dh-adbar.dh-theme-m3d .dh-ad-snooze { color: #777; }
            .dh-adbar.dh-theme-dmd .dh-ad-snooze:hover,
            .dh-adbar.dh-theme-m3d .dh-ad-snooze:hover { color: #aaa; }
            .dh-adbar.dh-theme-glass {
                background: rgba(255,255,255,0.82);
                backdrop-filter: blur(12px);
            }
            .dh-adbar.dh-theme-xp {
                background: #ECE9D8;
                color: #000;
                border: 2px solid #0A246A;
                border-radius: 6px;
            }
            .dh-adbar.dh-theme-xp .dh-ad-desc { color: #333; }
            .dh-adbar.dh-theme-xp .dh-ad-link { background: #3A6EA5; }
            .dh-adbar.dh-theme-vista {
                background: rgba(255,255,255,0.92);
                border: 1px solid #7EB4E2;
                border-radius: 10px;
                backdrop-filter: blur(8px);
            }
            .dh-adbar.dh-theme-win11 {
                background: #F3F3F3;
                color: #1A1A1A;
                border: 1px solid #E5E5E5;
                border-radius: 8px;
            }
            .dh-adbar.dh-theme-win11 .dh-ad-desc { color: #5A5A5A; }
            .dh-adbar.dh-theme-win11 .dh-ad-link {
                background: #0067C0;
                border-radius: 4px;
            }
            .dh-adbar.dh-theme-m3l {
                background: #FEF7FF;
                color: #1D1B20;
                border: 1px solid #E8DEF8;
                border-radius: 16px;
            }
            .dh-adbar.dh-theme-m3l .dh-ad-desc { color: #49454F; }
            .dh-adbar.dh-theme-m3l .dh-ad-link {
                background: #6750A4;
                border-radius: 20px;
            }
            .dh-adbar.dh-theme-m3d {
                background: #141218;
                color: #E6E0E9;
                border: 1px solid #49454F;
                border-radius: 16px;
            }
            .dh-adbar.dh-theme-m3d .dh-ad-desc { color: #CAC4D0; }
            .dh-adbar.dh-theme-m3d .dh-ad-link {
                background: #D0BCFF;
                color: #21005D;
                border-radius: 20px;
            }
            .dh-adbar.dh-theme-m3d .dh-ad-x {
                background: #221F26;
                color: #CAC4D0;
                border-color: #49454F;
            }
            .dh-adbar.dh-theme-macos {
                background: rgba(246,246,246,0.95);
                color: #1D1D1F;
                border: 1px solid rgba(0,0,0,0.12);
                border-radius: 12px;
                box-shadow: 0 8px 28px rgba(0,0,0,0.18);
            }
            .dh-adbar.dh-theme-macos .dh-ad-desc { color: #5F5F63; }
            .dh-adbar.dh-theme-macos .dh-ad-link {
                background: #0071E3;
                border-radius: 8px;
            }
            .dh-adbar.dh-theme-iosold {
                background: #F7F7F7;
                color: #000;
                border: 1px solid #C8C8CD;
                border-radius: 10px;
            }
            .dh-adbar.dh-theme-iosold .dh-ad-desc { color: #6B6B70; }
            .dh-adbar.dh-theme-iosold .dh-ad-link {
                background: #007AFF;
                border-radius: 8px;
            }

            .dh-op-status:empty { display: none; }

            /* ===== Custom select ===== */
            .dh-select {
                position: relative;
                display: flex;
                align-items: center;
                gap: 6px;
                padding: 5px 10px;
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: 8px;
                background: rgba(0,0,0,0.18);
                color: #ccc;
                font: 600 11px/1.2 Tahoma, "Segoe UI", sans-serif;
                cursor: pointer;
                user-select: none;
                min-width: 0;
            }
            .dh-select-text {
                flex: 1;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .dh-select-arrow {
                opacity: 0.6;
                transition: transform 0.2s;
            }
            .dh-select.open .dh-select-arrow { transform: rotate(180deg); }
            .dh-select-options {
                display: none;
                position: absolute;
                left: 0;
                right: 0;
                top: calc(100% + 4px);
                z-index: 20;
                background: #1e1e2e;
                border: 1px solid rgba(102,126,234,0.35);
                border-radius: 8px;
                overflow: hidden;
                box-shadow: 0 8px 24px rgba(0,0,0,0.45);
            }
            .dh-select.open .dh-select-options { display: block; }
            .dh-select-option {
                padding: 7px 10px;
                color: #ddd;
                font-size: 11px;
                cursor: pointer;
            }
            .dh-select-option:hover {
                background: rgba(102,126,234,0.2);
            }
            .dh-select-option.locked {
                opacity: 0.55;
            }
            .dh-select-option.locked::before {
                content: "🔒 ";
            }
            .dh-modal.dh-theme-vista .dh-select {
                background: rgba(255,255,255,0.4);
                border-color: rgba(120,160,210,0.35);
                color: #1b3a5f;
                font-family: "Segoe UI", Tahoma, sans-serif;
            }
            .dh-modal.dh-theme-vista .dh-select-options {
                background: #fff;
                border-color: rgba(120,160,210,0.45);
            }
            .dh-modal.dh-theme-vista .dh-select-option {
                color: #1b3a5f;
            }
            .dh-modal.dh-theme-win95 .dh-select {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                border-radius: 0;
                color: #000;
            }
            .dh-modal.dh-theme-win95 .dh-select-options {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                border-radius: 0;
            }
            .dh-modal.dh-theme-win95 .dh-select-option {
                color: #000;
            }

            /* New change rows — highlight until hover */
            .dh-change-new {
                background: rgba(88,204,2,0.14);
                border-radius: 6px;
            }
            .dh-change-new:hover {
                background: rgba(88,204,2,0.06);
            }
            .dh-modal.dh-theme-vista .dh-change-new {
                background: rgba(46,109,168,0.14);
            }
            .dh-modal.dh-theme-win95 .dh-change-new {
                background: #000080;
                color: #fff;
            }
            .dh-modal.dh-theme-win95 .dh-change-new small {
                color: #ddd;
            }
            .dh-modal.dh-theme-win95 .dh-change-new:hover {
                background: #000080;
                color: #fff;
            }

            /* ===== Update banner (XP) ===== */
            .dh-update-banner {
                display: none;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 7px 10px;
                margin-bottom: 2px;
                background: linear-gradient(to bottom, #E8F5D8, #C8E0A8);
                border: 1px solid #6A9A3A;
                border-radius: 2px;
                font-size: 11px;
                color: #2D5A1A;
                font-family: Tahoma, sans-serif;
                font-weight: 700;
            }
            .dh-update-banner span { flex: 1; }
            .dh-update-btn {
                padding: 3px 10px;
                border: 1px solid #2D6B36;
                border-radius: 3px;
                background: linear-gradient(to bottom, #6EC27A, #3D8F4A);
                color: #fff;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
                font-family: Tahoma, sans-serif;
                white-space: nowrap;
            }
            .dh-update-btn:hover { filter: brightness(1.1); }

            /* ===== Confirm dialog (XP) ===== */
            .dh-confirm-overlay {
                position: fixed;
                inset: 0;
                z-index: 2147483646;
                background: rgba(0,0,0,0.35);
                display: flex;
                align-items: center;
                justify-content: center;
                pointer-events: auto;
            }
            .dh-confirm-box {
                width: 340px;
                max-width: 90vw;
                background: #ECE9D8;
                border: 3px solid;
                border-color: #0055EA #003DD7 #003DD7 #0055EA;
                border-radius: 8px 8px 3px 3px;
                box-shadow: 2px 2px 12px rgba(0,0,0,0.45);
                font-family: Tahoma, sans-serif;
                color: #000;
                overflow: hidden;
            }
            .dh-confirm-title {
                height: 28px;
                display: flex;
                align-items: center;
                padding: 0 10px;
                background: linear-gradient(to bottom, #0A246A, #3593FF 40%, #0058EE 90%);
                color: #fff;
                font-weight: 700;
                font-size: 13px;
                text-shadow: 1px 1px 2px rgba(0,0,0,0.5);
            }
            .dh-confirm-body {
                padding: 16px 14px 8px;
                font-size: 12px;
                line-height: 1.45;
            }
            .dh-confirm-actions {
                display: flex;
                gap: 8px;
                justify-content: flex-end;
                padding: 10px 14px 14px;
            }

            /* Confirm — Vista */
            .dh-confirm-overlay.dh-theme-vista .dh-confirm-box {
                background: #E8EEF5;
                border: 1px solid rgba(40, 70, 110, 0.55);
                border-radius: 10px;
                box-shadow: 0 12px 40px rgba(0,0,0,0.45);
                font-family: "Segoe UI", Tahoma, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-vista .dh-confirm-title {
                height: 32px;
                border-radius: 9px 9px 0 0;
                background:
                    linear-gradient(to bottom, rgba(255,255,255,0.4), rgba(120,170,220,0.1) 50%, rgba(20,50,100,0.35)),
                    linear-gradient(to right, #1B3A5F, #2E6DA8 45%, #1B3A5F);
                font-family: "Segoe UI", sans-serif;
                font-weight: 600;
            }

            /* Confirm — Win95 */
            .dh-confirm-overlay.dh-theme-win95 .dh-confirm-box {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #DFDFDF #000 #000 #DFDFDF;
                border-radius: 0;
                font-family: "MS Sans Serif", Tahoma, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-win95 .dh-confirm-title {
                height: 22px;
                background: linear-gradient(to right, #000080, #1084D0);
                border-radius: 0;
                font-family: inherit;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-win95 .dh-btn {
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
                color: #000;
                font-family: inherit;
            }
            .dh-confirm-overlay.dh-theme-win95 .dh-btn-primary {
                background: #C0C0C0;
                color: #000;
                font-weight: 700;
            }
            .dh-confirm-overlay.dh-theme-macos .dh-confirm-box {
                background: #F5F5F5;
                border: 1px solid #B0B0B0;
                border-radius: 12px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.25);
                color: #333;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-macos .dh-confirm-title {
                color: #333;
                background: linear-gradient(to bottom, #E8E8E8, #D0D0D0);
                border-bottom-color: #E0E0E0;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-iosold .dh-confirm-box {
                background: linear-gradient(to bottom, #F0F0F0, #D0D0D0);
                border: 2px solid #808080;
                border-radius: 14px;
                color: #222;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-iosold .dh-confirm-title {
                color: #fff;
                background: linear-gradient(to bottom, #B8B8B8, #909090);
                border-bottom-color: #B0B0B0;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.3);
            }
            .dh-confirm-overlay.dh-theme-dmd .dh-confirm-box {
                background: #1A0A0A;
                border: 2px solid #8B0000;
                border-radius: 4px;
                box-shadow: 0 0 30px rgba(139,0,0,0.5);
                color: #E0C0C0;
                font-family: Georgia, "Times New Roman", serif;
            }
            .dh-confirm-overlay.dh-theme-dmd .dh-confirm-title {
                color: #FF4444;
                background: linear-gradient(to bottom, #3A1010, #2A0808);
                border-bottom-color: #6A1010;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-win11 .dh-confirm-box {
                background: #FFFFFF;
                border: 1px solid #E5E5E5;
                border-radius: 8px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.12);
                color: #1A1A1A;
                font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-win11 .dh-confirm-title {
                color: #1A1A1A;
                background: #F9F9F9;
                border-bottom-color: #E5E5E5;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-m3l .dh-confirm-box {
                background: #FEF7FF;
                border: none;
                border-radius: 28px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                color: #1D1B20;
                font-family: "Roboto", "Segoe UI", system-ui, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-m3l .dh-confirm-title {
                color: #1D1B20;
                background: transparent;
                border-bottom-color: #CAC4D0;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-m3d .dh-confirm-box {
                background: #2B2930;
                border: none;
                border-radius: 28px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.4);
                color: #E6E0E9;
                font-family: "Roboto", "Segoe UI", system-ui, sans-serif;
            }
            .dh-confirm-overlay.dh-theme-m3d .dh-confirm-title {
                color: #E6E0E9;
                background: transparent;
                border-bottom-color: #49454F;
                text-shadow: none;
            }
            .dh-confirm-overlay.dh-theme-glass .dh-confirm-box {
                background: rgba(255,255,255,0.10);
                backdrop-filter: blur(40px) saturate(160%);
                -webkit-backdrop-filter: blur(40px) saturate(160%);
                border: 1px solid rgba(255,255,255,0.15);
                border-radius: 28px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.2);
                color: rgba(255,255,255,0.96);
                font-family: -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif;
            }
            .dh-confirm-overlay.dh-theme-glass .dh-confirm-title {
                color: rgba(255,255,255,0.96);
                background: transparent;
                border-bottom-color: rgba(255,255,255,0.12);
                text-shadow: none;
            }
            /* Confirm buttons/inputs — Vista */
            .dh-confirm-overlay.dh-theme-vista .dh-btn {
                background: linear-gradient(to bottom, #FFFFFF, #E0E8F0);
                border: 1px solid #A0B0C8;
                border-radius: 4px;
                color: #1A2A40;
            }
            .dh-confirm-overlay.dh-theme-vista .dh-btn-primary {
                background: linear-gradient(to bottom, #5B9FE6, #3A7BD5);
                border-color: #2A6BC5;
                color: #fff;
            }
            /* Confirm buttons/inputs — Win95 already done */
            /* Confirm buttons/inputs — MacOS */
            .dh-confirm-overlay.dh-theme-macos .dh-btn {
                background: linear-gradient(to bottom, #FFFFFF, #E8E8E8);
                border: 1px solid #B0B0B0;
                border-radius: 6px;
                color: #333;
                font-family: inherit;
            }
            .dh-confirm-overlay.dh-theme-macos .dh-btn-primary {
                background: linear-gradient(to bottom, #5B9FE6, #3A7BD5);
                border-color: #2A6BC5;
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-macos .dh-input {
                border: 1px solid #B0B0B0;
                border-radius: 5px;
                background: #fff;
                color: #333;
            }
            .dh-confirm-overlay.dh-theme-macos .dh-setting-label { color: #333; }
            /* Confirm buttons/inputs — iOS old */
            .dh-confirm-overlay.dh-theme-iosold .dh-btn {
                background: linear-gradient(to bottom, #F8F8F8, #D0D0D0);
                border: 1px solid #A0A0A0;
                border-radius: 10px;
                color: #333;
            }
            .dh-confirm-overlay.dh-theme-iosold .dh-btn-primary {
                background: linear-gradient(to bottom, #6AB0F0, #3080D0);
                border-color: #2060A0;
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-iosold .dh-input {
                border: 1px solid #A0A0A0;
                border-radius: 8px;
                background: #fff;
                color: #222;
            }
            .dh-confirm-overlay.dh-theme-iosold .dh-setting-label { color: #222; }
            /* Confirm buttons/inputs — Die my Darling */
            .dh-confirm-overlay.dh-theme-dmd .dh-btn {
                background: #2A0808;
                border: 1px solid #8B0000;
                border-radius: 2px;
                color: #FF6666;
            }
            .dh-confirm-overlay.dh-theme-dmd .dh-btn-primary {
                background: #8B0000;
                border-color: #FF2222;
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-dmd .dh-input {
                background: #2A0808;
                border: 1px solid #8B0000;
                border-radius: 2px;
                color: #FFAAAA;
            }
            .dh-confirm-overlay.dh-theme-dmd .dh-setting-label { color: #CC9999; }
            /* Confirm buttons/inputs — Win11 */
            .dh-confirm-overlay.dh-theme-win11 .dh-btn {
                background: #FFFFFF;
                border: 1px solid #E5E5E5;
                border-radius: 4px;
                color: #1A1A1A;
            }
            .dh-confirm-overlay.dh-theme-win11 .dh-btn-primary {
                background: #0067C0;
                border-color: #0067C0;
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-win11 .dh-input {
                background: #FFFFFF;
                border: 1px solid #E5E5E5;
                border-radius: 4px;
                color: #1A1A1A;
            }
            .dh-confirm-overlay.dh-theme-win11 .dh-setting-label { color: #1A1A1A; }
            /* Confirm buttons/inputs — Material 3 Light */
            .dh-confirm-overlay.dh-theme-m3l .dh-btn {
                background: transparent;
                border: 1px solid #79747E;
                border-radius: 9999px;
                color: #6750A4;
                font-family: inherit;
                font-weight: 500;
            }
            .dh-confirm-overlay.dh-theme-m3l .dh-btn-primary {
                background: #6750A4;
                border-color: #6750A4;
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-m3l .dh-input {
                background: #FFFFFF;
                border: 1px solid #79747E;
                border-radius: 4px 4px 0 0;
                border-bottom: 2px solid #79747E;
                color: #1D1B20;
            }
            .dh-confirm-overlay.dh-theme-m3l .dh-setting-label { color: #1D1B20; }
            /* Confirm buttons/inputs — Material 3 Dark */
            .dh-confirm-overlay.dh-theme-m3d .dh-btn {
                background: transparent;
                border: 1px solid #938F99;
                border-radius: 9999px;
                color: #D0BCFF;
                font-family: inherit;
                font-weight: 500;
            }
            .dh-confirm-overlay.dh-theme-m3d .dh-btn-primary {
                background: #D0BCFF;
                border-color: #D0BCFF;
                color: #381E72;
            }
            .dh-confirm-overlay.dh-theme-m3d .dh-input {
                background: #211F26;
                border: 1px solid #938F99;
                border-radius: 4px 4px 0 0;
                border-bottom: 2px solid #938F99;
                color: #E6E0E9;
            }
            .dh-confirm-overlay.dh-theme-m3d .dh-setting-label { color: #E6E0E9; }
            /* Confirm buttons/inputs — iOS Liquid Glass */
            .dh-confirm-overlay.dh-theme-glass {
                background: rgba(0,0,0,0.25);
                backdrop-filter: blur(12px);
                -webkit-backdrop-filter: blur(12px);
            }
            .dh-confirm-overlay.dh-theme-glass .dh-btn {
                background: rgba(255,255,255,0.10);
                border: 1px solid rgba(255,255,255,0.12);
                border-radius: 20px;
                color: rgba(255,255,255,0.96);
                font-family: inherit;
            }
            .dh-confirm-overlay.dh-theme-glass .dh-btn-primary {
                background: rgba(10,132,255,0.55);
                border-color: rgba(10,132,255,0.7);
                color: #fff;
            }
            .dh-confirm-overlay.dh-theme-glass .dh-input {
                background: rgba(255,255,255,0.10);
                border: 1px solid rgba(255,255,255,0.12);
                border-radius: 12px;
                color: rgba(255,255,255,0.96);
            }
            .dh-confirm-overlay.dh-theme-glass .dh-setting-label { color: rgba(255,255,255,0.96); }
            .dh-confirm-overlay.dh-theme-glass .dh-setting-label small { color: rgba(255,255,255,0.55); }

            /* ===== Accordion ===== */
            .dh-acc {
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: 10px;
                background: rgba(0,0,0,0.12);
                overflow: hidden;
                flex-shrink: 0;
            }
            .dh-acc-head {
                width: 100%;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                padding: 10px 12px;
                background: transparent;
                border: none;
                color: inherit;
                font: 700 12px/1.3 Tahoma, "Segoe UI", sans-serif;
                cursor: pointer;
                text-align: left;
                font-family: inherit;
            }
            .dh-acc-title {
                flex: 1;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .dh-acc-arrow {
                transition: transform 0.25s ease;
                opacity: 0.7;
                font-size: 12px;
                flex-shrink: 0;
            }
            .dh-acc.open .dh-acc-arrow { transform: rotate(180deg); }
            .dh-acc-body {
                display: grid;
                grid-template-rows: 0fr;
                transition: grid-template-rows 0.28s ease;
            }
            .dh-acc.open .dh-acc-body { grid-template-rows: 1fr; }
            .dh-acc-inner {
                overflow: hidden;
                min-height: 0;
                padding: 0 12px;
            }
            .dh-acc.open .dh-acc-inner { padding-bottom: 12px; }

            /* Sub-accordion (inside My Account) */
            .dh-sub-body {
                display: grid;
                grid-template-rows: 0fr;
                transition: grid-template-rows 0.28s ease;
            }
            .dh-sub-body.open { grid-template-rows: 1fr; }
            .dh-sub-inner {
                overflow: hidden;
                min-height: 0;
            }

            /* XP card accents by theme */
            .dh-modal.dh-theme-vista .dh-acc {
                border-color: rgba(120,160,210,0.35);
                background: rgba(255,255,255,0.35);
            }
            .dh-modal.dh-theme-win95 .dh-acc {
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                border-radius: 0;
                background: #C0C0C0;
            }

            /* ===== Theme picker ===== */
            .dh-theme-picker { display: flex; gap: 6px; flex-wrap: wrap; }
            .dh-theme-btn {
                padding: 5px 10px;
                border: 1px solid #003C74;
                border-radius: 3px;
                background: linear-gradient(to bottom, #F5F4EA 0%, #E5E1D0 45%, #D2CEB8 100%);
                color: #000;
                font-size: 11px;
                font-weight: 700;
                cursor: pointer;
                font-family: Tahoma, sans-serif;
            }
            .dh-theme-btn.active {
                background: linear-gradient(to bottom, #6EC27A, #3D8F4A);
                border-color: #2D6B36;
                color: #fff;
            }

            /* ======================= THEME: Windows Vista ======================= */
            .dh-modal.dh-theme-vista {
                background: #E8EEF5;
                border: 1px solid rgba(40, 70, 110, 0.55);
                border-radius: 10px;
                box-shadow:
                    0 12px 40px rgba(0, 0, 0, 0.45),
                    0 0 0 1px rgba(255, 255, 255, 0.35) inset;
                font-family: "Segoe UI", Tahoma, sans-serif;
            }
            .dh-modal.dh-theme-vista .dh-titlebar {
                height: 32px;
                border-radius: 9px 9px 0 0;
                background:
                    linear-gradient(to bottom,
                        rgba(255,255,255,0.45) 0%,
                        rgba(255,255,255,0.12) 45%,
                        rgba(120,170,220,0.15) 50%,
                        rgba(20,50,100,0.35) 100%),
                    linear-gradient(to right, #1B3A5F 0%, #2E6DA8 45%, #1B3A5F 100%);
                box-shadow:
                    inset 0 1px 0 rgba(255,255,255,0.45),
                    0 1px 2px rgba(0,0,0,0.2);
            }
            .dh-modal.dh-theme-vista .dh-titlebar .dh-title-text {
                font-family: "Segoe UI", sans-serif;
                font-weight: 600;
                letter-spacing: 0.3px;
                text-shadow: 0 1px 2px rgba(0,0,0,0.55);
            }
            .dh-modal.dh-theme-vista .dh-titlebar .dh-chip {
                background: rgba(255,255,255,0.22);
                border: 1px solid rgba(255,255,255,0.28);
            }
            .dh-modal.dh-theme-vista .dh-win-btn {
                width: 26px;
                height: 20px;
                border-radius: 4px;
                border: 1px solid rgba(255,255,255,0.55);
                font-family: "Segoe UI", sans-serif;
                font-size: 12px;
            }
            .dh-modal.dh-theme-vista .dh-win-btn.min {
                background: linear-gradient(to bottom, rgba(220,235,255,0.95), rgba(90,140,200,0.95));
                color: #fff;
            }
            .dh-modal.dh-theme-vista .dh-win-btn.close {
                background: linear-gradient(to bottom, #F5A08C, #D63A1F);
            }
            .dh-modal.dh-theme-vista .dh-body {
                background: #E8EEF5;
            }
            .dh-modal.dh-theme-vista .dh-tabs {
                background: rgba(255,255,255,0.35);
                border: 1px solid rgba(255,255,255,0.55);
                border-radius: 6px;
                padding: 3px;
            }
            .dh-modal.dh-theme-vista .dh-tab {
                border: 1px solid transparent;
                border-radius: 4px;
                background: transparent;
                color: #27476A;
                top: 0;
                font-family: "Segoe UI", sans-serif;
            }
            .dh-modal.dh-theme-vista .dh-tab.active {
                background: linear-gradient(to bottom, #FFFFFF, #DCE8F5);
                border-color: rgba(90,140,200,0.55);
                box-shadow: 0 1px 2px rgba(0,0,0,0.12);
                color: #1B3A5F;
                top: 0;
            }
            .dh-modal.dh-theme-vista .dh-btn {
                border-radius: 4px;
                border: 1px solid rgba(70,110,160,0.55);
                background: linear-gradient(to bottom, #F7FAFD 0%, #DCE8F5 50%, #C2D4E8 100%);
                font-family: "Segoe UI", sans-serif;
            }
            .dh-modal.dh-theme-vista .dh-btn-primary {
                background: linear-gradient(to bottom, #7EC27E 0%, #3F9A4C 50%, #2F7D3B 100%);
                border-color: #2A6B33;
            }
            .dh-modal.dh-theme-vista .dh-btn-danger {
                background: linear-gradient(to bottom, #F09A8C 0%, #D64A38 50%, #B93A2A 100%);
                border-color: #8B2A20;
            }
            .dh-modal.dh-theme-vista .dh-card {
                background: rgba(255,255,255,0.72);
                border: 1px solid rgba(120,160,210,0.35);
                border-radius: 6px;
                box-shadow: 0 1px 2px rgba(0,0,0,0.06);
            }
            .dh-modal.dh-theme-vista .dh-input,
            .dh-modal.dh-theme-vista .dh-num-input {
                border-radius: 3px;
                border: 1px solid #7F9DB9;
                box-shadow: inset 0 1px 2px rgba(0,0,0,0.08);
            }
            .dh-modal.dh-theme-vista .dh-footer {
                background: rgba(232,238,245,0.95);
                border-top: 1px solid rgba(120,160,210,0.35);
            }
            .dh-modal.dh-theme-vista .dh-update-banner {
                background: linear-gradient(to bottom, #E5F3D8, #C8E4A8);
                border-radius: 5px;
            }
            .dh-modal.dh-theme-vista .dh-theme-btn {
                border-radius: 4px;
                border-color: rgba(70,110,160,0.55);
                background: linear-gradient(to bottom, #F7FAFD 0%, #DCE8F5 50%, #C2D4E8 100%);
                font-family: "Segoe UI", sans-serif;
            }
            .dh-modal.dh-theme-vista .dh-theme-btn.active {
                background: linear-gradient(to bottom, #7EC27E, #2F7D3B);
                border-color: #2A6B33;
            }
            .dh-modal.dh-theme-vista .dh-shop-card {
                background: #F7F9FC;
                border-color: #B8CCE0;
                border-radius: 10px;
            }
            .dh-modal.dh-theme-vista .dh-lb-row.me {
                background: rgba(100,180,255,0.15);
                box-shadow: inset 0 0 0 1.5px #4A90D9;
            }

            /* ======================= THEME: Windows 95 ======================= */
            .dh-modal.dh-theme-win95 {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #DFDFDF #000000 #000000 #DFDFDF;
                border-radius: 0;
                box-shadow:
                    2px 2px 0 rgba(0,0,0,0.35),
                    inset 1px 1px 0 #FFFFFF,
                    inset -1px -1px 0 #808080;
                color: #000;
                font-family: "MS Sans Serif", "Microsoft Sans Serif", Tahoma, sans-serif;
                font-size: 12px;
            }
            .dh-modal.dh-theme-win95 .dh-titlebar {
                height: 22px;
                border-radius: 0;
                padding: 0 2px 0 4px;
                gap: 4px;
                background: linear-gradient(to right, #000080, #1084D0);
                box-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-titlebar .dh-title-icon { font-size: 13px; }
            .dh-modal.dh-theme-win95 .dh-titlebar .dh-title-text {
                font-family: "MS Sans Serif", "Microsoft Sans Serif", Tahoma, sans-serif;
                font-size: 12px;
                font-weight: 700;
                letter-spacing: 0;
                text-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-titlebar .dh-chip {
                background: #C0C0C0;
                color: #000;
                border: 1px solid;
                border-color: #FFF #808080 #808080 #FFF;
                border-radius: 0;
                padding: 0 5px;
                font-size: 10px;
            }
            .dh-modal.dh-theme-win95 .dh-win-btns { gap: 2px; }
            .dh-modal.dh-theme-win95 .dh-win-btn {
                width: 18px;
                height: 16px;
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
                color: #000;
                font-size: 11px;
                font-weight: 700;
                text-shadow: none;
                padding: 0;
                line-height: 1;
            }
            .dh-modal.dh-theme-win95 .dh-win-btn.min,
            .dh-modal.dh-theme-win95 .dh-win-btn.close {
                background: #C0C0C0;
                color: #000;
            }
            .dh-modal.dh-theme-win95 .dh-win-btn:hover { filter: brightness(1.06); }
            .dh-modal.dh-theme-win95 .dh-win-btn:active {
                border-color: #000 #FFF #FFF #000;
                filter: none;
            }
            .dh-modal.dh-theme-win95 .dh-body {
                background: #C0C0C0;
            }
            .dh-modal.dh-theme-win95 .dh-body::-webkit-scrollbar-track {
                background: #C0C0C0;
                border-left: 1px solid #808080;
            }
            .dh-modal.dh-theme-win95 .dh-body::-webkit-scrollbar-thumb {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                border-radius: 0;
            }
            .dh-modal.dh-theme-win95 .dh-tabs {
                background: #C0C0C0;
                gap: 0;
                padding: 0;
                margin-bottom: 8px;
                border-bottom: 1px solid #808080;
            }
            .dh-modal.dh-theme-win95 .dh-tab {
                border: 2px solid;
                border-color: #FFF #808080 #C0C0C0 #FFF;
                border-bottom: none;
                border-radius: 0;
                background: #C0C0C0;
                color: #000;
                top: 0;
                padding: 3px 10px;
                font-family: "MS Sans Serif", "Microsoft Sans Serif", Tahoma, sans-serif;
                font-size: 11px;
            }
            .dh-modal.dh-theme-win95 .dh-tab.active {
                background: #C0C0C0;
                color: #000;
                border-color: #FFF #808080 #C0C0C0 #FFF;
                box-shadow: none;
                top: 1px;
                margin-bottom: -1px;
                padding-top: 4px;
            }
            .dh-modal.dh-theme-win95 .dh-btn {
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
                color: #000;
                box-shadow: none;
                font-family: "MS Sans Serif", "Microsoft Sans Serif", Tahoma, sans-serif;
                padding: 4px 10px;
            }
            .dh-modal.dh-theme-win95 .dh-btn:active {
                border-color: #000 #FFF #FFF #000;
                background: #C0C0C0;
                box-shadow: none;
                filter: none;
            }
            .dh-modal.dh-theme-win95 .dh-btn-primary {
                background: #C0C0C0;
                color: #000;
                border-color: #FFF #000 #000 #FFF;
                font-weight: 700;
                text-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-btn-danger {
                background: #C0C0C0;
                color: #000;
                border-color: #FFF #000 #000 #FFF;
                font-weight: 700;
                text-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-btn:disabled {
                color: #808080;
                background: #C0C0C0;
                border-color: #FFF #808080 #808080 #FFF;
                text-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-card {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                border-radius: 0;
                box-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-card-title {
                color: #000;
                text-transform: none;
                letter-spacing: 0;
                font-family: inherit;
            }
            .dh-modal.dh-theme-win95 .dh-muted { color: #444; }
            .dh-modal.dh-theme-win95 .dh-input,
            .dh-modal.dh-theme-win95 .dh-num-input {
                border-radius: 0;
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                background: #FFF;
                font-family: "MS Sans Serif", "Microsoft Sans Serif", Tahoma, sans-serif;
            }
            .dh-modal.dh-theme-win95 .dh-setting-row {
                border-bottom: 1px solid #808080;
            }
            .dh-modal.dh-theme-win95 .dh-setting-label { color: #000; }
            .dh-modal.dh-theme-win95 .dh-setting-label small { color: #444; }
            .dh-modal.dh-theme-win95 .dh-switch {
                border-radius: 0;
                border: 2px solid;
                border-color: #808080 #FFF #FFF #808080;
                background: #C0C0C0;
            }
            .dh-modal.dh-theme-win95 .dh-switch.on {
                background: #000080;
                border-color: #808080 #FFF #FFF #808080;
            }
            .dh-modal.dh-theme-win95 .dh-switch::after {
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
            }
            .dh-modal.dh-theme-win95 .dh-footer {
                background: #C0C0C0;
                border-top: 1px solid #808080;
            }
            .dh-modal.dh-theme-win95 .dh-update-banner {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                border-radius: 0;
                color: #000;
            }
            .dh-modal.dh-theme-win95 .dh-update-btn {
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
                color: #000;
                font-family: inherit;
                font-weight: 700;
            }
            .dh-modal.dh-theme-win95 .dh-theme-btn {
                border-radius: 0;
                border: 2px solid;
                border-color: #FFF #000 #000 #FFF;
                background: #C0C0C0;
                color: #000;
                font-family: inherit;
            }
            .dh-modal.dh-theme-win95 .dh-theme-btn.active {
                background: #000080;
                color: #fff;
                border-color: #FFF #000 #000 #FFF;
            }
            .dh-modal.dh-theme-win95 .dh-status-yes { color: #006000; }
            .dh-modal.dh-theme-win95 .dh-status-no { color: #800000; }
            .dh-modal.dh-theme-win95 .dh-status-checking { color: #804000; }
            .dh-modal.dh-theme-win95 .dh-status-error { color: #804000; }
            .dh-modal.dh-theme-win95 .dh-shop-card {
                background: #C0C0C0;
                border: 2px solid;
                border-color: #FFF #808080 #808080 #FFF;
                border-radius: 0;
            }
            .dh-modal.dh-theme-win95 .dh-shop-card .name { color: #000; }
            .dh-modal.dh-theme-win95 .dh-shop-card .desc { color: #404040; }
            .dh-modal.dh-theme-win95 .dh-lb-row.me {
                background: #000080;
                color: #fff;
                box-shadow: none;
            }
            .dh-modal.dh-theme-win95 .dh-lb-row.me .gap { color: #ccc; }

            /* ======================= THEME: MacOS ======================= */
            .dh-modal.dh-theme-macos {
                background: #E8E8E8;
                border: 1px solid #B0B0B0;
                border-radius: 10px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.25), 0 0 0 0.5px rgba(0,0,0,0.1);
                color: #333;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            }
            .dh-modal.dh-theme-macos .dh-titlebar {
                background: linear-gradient(to bottom, #E8E8E8, #D0D0D0);
                border-bottom: 1px solid #B0B0B0;
                border-radius: 10px 10px 0 0;
                padding: 6px 12px;
            }
            .dh-modal.dh-theme-macos .dh-titlebar .dh-title-text {
                color: #333;
                font-size: 12px;
                font-weight: 600;
                text-align: center;
            }
            .dh-modal.dh-theme-macos .dh-win-btn {
                background: none;
                border: none;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                font-size: 9px;
                color: #fff;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                cursor: default;
                padding: 0;
            }
            .dh-modal.dh-theme-macos .dh-win-btn.close { background: #FF5F57; }
            .dh-modal.dh-theme-macos .dh-win-btn.min { background: #FEBC2E; }
            .dh-modal.dh-theme-macos .dh-win-btn:nth-child(3) { background: #28C840; }
            .dh-modal.dh-theme-macos .dh-body {
                background: #F5F5F5;
            }
            .dh-modal.dh-theme-macos .dh-tabs {
                background: linear-gradient(to bottom, #E0E0E0, #D0D0D0);
                border-bottom: 1px solid #B0B0B0;
            }
            .dh-modal.dh-theme-macos .dh-tab {
                background: transparent;
                border: none;
                border-radius: 6px;
                color: #555;
            }
            .dh-modal.dh-theme-macos .dh-tab.active {
                background: rgba(255,255,255,0.7);
                color: #333;
                box-shadow: 0 1px 3px rgba(0,0,0,0.1);
            }
            .dh-modal.dh-theme-macos .dh-btn {
                background: linear-gradient(to bottom, #FFFFFF, #E8E8E8);
                border: 1px solid #B0B0B0;
                border-radius: 6px;
                color: #333;
                font-family: inherit;
            }
            .dh-modal.dh-theme-macos .dh-btn-primary {
                background: linear-gradient(to bottom, #5B9FE6, #3A7BD5);
                border-color: #2A6BC5;
                color: #fff;
            }
            .dh-modal.dh-theme-macos .dh-btn-danger {
                background: linear-gradient(to bottom, #FF6B6B, #E04040);
                border-color: #C03030;
                color: #fff;
            }
            .dh-modal.dh-theme-macos .dh-input,
            .dh-modal.dh-theme-macos .dh-num-input {
                border: 1px solid #B0B0B0;
                border-radius: 5px;
                background: #fff;
            }
            .dh-modal.dh-theme-macos .dh-card,
            .dh-modal.dh-theme-macos .dh-shop-card {
                background: #fff;
                border-color: #D0D0D0;
                border-radius: 10px;
            }
            .dh-modal.dh-theme-macos .dh-setting-row {
                border-bottom-color: #E0E0E0;
            }
            .dh-modal.dh-theme-macos .dh-acc {
                background: #ECECEC;
                border-color: #D0D0D0;
                border-radius: 8px;
            }
            .dh-modal.dh-theme-macos .dh-acc-head {
                background: linear-gradient(to bottom, #E8E8E8, #D8D8D8);
                border-radius: 8px;
            }
            .dh-modal.dh-theme-macos .dh-switch {
                background: linear-gradient(to bottom, #E0E0E0, #C8C8C8);
            }
            .dh-modal.dh-theme-macos .dh-switch.on {
                background: linear-gradient(to bottom, #6BB8F0, #3A7BD5);
            }
            .dh-modal.dh-theme-macos .dh-footer {
                background: #E8E8E8;
                border-top: 1px solid #D0D0D0;
                border-radius: 0 0 10px 10px;
            }
            .dh-modal.dh-theme-macos .dh-lb-row.me {
                background: rgba(58,123,213,0.12);
                box-shadow: inset 0 0 0 1.5px #3A7BD5;
            }
            .dh-modal.dh-theme-macos .dh-select {
                background: #fff;
                border-color: #B0B0B0;
                color: #333;
            }
            .dh-modal.dh-theme-macos .dh-select-options {
                background: #fff;
                border-color: #B0B0B0;
            }
            .dh-modal.dh-theme-macos .dh-select-option {
                color: #333;
            }
            .dh-modal.dh-theme-macos .dh-select-option:hover {
                background: rgba(58,123,213,0.15);
            }

            /* ======================= THEME: iOS old ======================= */
            .dh-modal.dh-theme-iosold {
                background: #C8C8C8;
                border: 1px solid #808080;
                border-radius: 12px;
                box-shadow: 0 4px 20px rgba(0,0,0,0.3);
                color: #222;
                font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
            }
            .dh-modal.dh-theme-iosold .dh-titlebar {
                background: linear-gradient(to bottom, #B8B8B8, #909090);
                border-bottom: 2px solid #707070;
                border-radius: 12px 12px 0 0;
                padding: 8px 12px;
            }
            .dh-modal.dh-theme-iosold .dh-titlebar .dh-title-text {
                color: #fff;
                font-size: 14px;
                font-weight: 700;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.3);
                text-align: center;
            }
            .dh-modal.dh-theme-iosold .dh-win-btn {
                background: linear-gradient(to bottom, #FF8A8A, #E04040);
                border: 1px solid #B03030;
                border-radius: 8px;
                color: #fff;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.2);
            }
            .dh-modal.dh-theme-iosold .dh-win-btn.min {
                background: linear-gradient(to bottom, #FFD080, #E0A030);
                border-color: #B08020;
            }
            .dh-modal.dh-theme-iosold .dh-body {
                background: repeating-linear-gradient(
                    0deg,
                    #D8D8D8 0px,
                    #D0D0D0 1px,
                    #D8D8D8 2px
                );
            }
            .dh-modal.dh-theme-iosold .dh-tabs {
                background: linear-gradient(to bottom, #A0A0A0, #808080);
                border-bottom: 2px solid #606060;
                padding: 4px;
                gap: 2px;
            }
            .dh-modal.dh-theme-iosold .dh-tab {
                background: linear-gradient(to bottom, #C0C0C0, #A0A0A0);
                border: 1px solid #707070;
                border-radius: 8px;
                color: #333;
                text-shadow: 0 1px 0 rgba(255,255,255,0.3);
                padding: 6px 12px;
            }
            .dh-modal.dh-theme-iosold .dh-tab.active {
                background: linear-gradient(to bottom, #6AB0F0, #3080D0);
                border-color: #2060A0;
                color: #fff;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.2);
            }
            .dh-modal.dh-theme-iosold .dh-btn {
                background: linear-gradient(to bottom, #F8F8F8, #D0D0D0);
                border: 1px solid #A0A0A0;
                border-radius: 10px;
                color: #333;
                text-shadow: 0 1px 0 rgba(255,255,255,0.4);
            }
            .dh-modal.dh-theme-iosold .dh-btn-primary {
                background: linear-gradient(to bottom, #6AB0F0, #3080D0);
                border-color: #2060A0;
                color: #fff;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.2);
            }
            .dh-modal.dh-theme-iosold .dh-btn-danger {
                background: linear-gradient(to bottom, #FF8A8A, #E04040);
                border-color: #B03030;
                color: #fff;
                text-shadow: 0 -1px 0 rgba(0,0,0,0.2);
            }
            .dh-modal.dh-theme-iosold .dh-input,
            .dh-modal.dh-theme-iosold .dh-num-input {
                border: 1px solid #A0A0A0;
                border-radius: 8px;
                background: #fff;
            }
            .dh-modal.dh-theme-iosold .dh-card,
            .dh-modal.dh-theme-iosold .dh-shop-card {
                background: linear-gradient(to bottom, #F0F0F0, #E0E0E0);
                border-color: #A0A0A0;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-iosold .dh-setting-row {
                border-bottom-color: #B0B0B0;
            }
            .dh-modal.dh-theme-iosold .dh-acc {
                background: #D0D0D0;
                border-color: #A0A0A0;
                border-radius: 10px;
            }
            .dh-modal.dh-theme-iosold .dh-acc-head {
                background: linear-gradient(to bottom, #C8C8C8, #B0B0B0);
                border-radius: 10px;
            }
            .dh-modal.dh-theme-iosold .dh-switch {
                background: linear-gradient(to bottom, #B0B0B0, #909090);
            }
            .dh-modal.dh-theme-iosold .dh-switch.on {
                background: linear-gradient(to bottom, #6AB0F0, #3080D0);
            }
            .dh-modal.dh-theme-iosold .dh-footer {
                background: linear-gradient(to bottom, #B0B0B0, #909090);
                border-top: 2px solid #707070;
                border-radius: 0 0 12px 12px;
            }
            .dh-modal.dh-theme-iosold .dh-lb-row.me {
                background: rgba(48,128,208,0.15);
                box-shadow: inset 0 0 0 1.5px #3080D0;
            }
            .dh-modal.dh-theme-iosold .dh-select {
                background: linear-gradient(to bottom, #F8F8F8, #E0E0E0);
                border-color: #A0A0A0;
                color: #333;
            }
            .dh-modal.dh-theme-iosold .dh-select-options {
                background: #F0F0F0;
                border-color: #A0A0A0;
            }
            .dh-modal.dh-theme-iosold .dh-select-option {
                color: #333;
            }
            .dh-modal.dh-theme-iosold .dh-select-option:hover {
                background: rgba(48,128,208,0.15);
            }

            /* ======================= THEME: Die my Darling ======================= */
            .dh-modal.dh-theme-dmd {
                background: #1A0A0A;
                border: 2px solid #8B0000;
                border-radius: 4px;
                box-shadow: 0 0 30px rgba(139,0,0,0.4), 0 0 60px rgba(139,0,0,0.15);
                color: #E0C0C0;
                font-family: Georgia, "Times New Roman", serif;
            }
            .dh-modal.dh-theme-dmd .dh-titlebar {
                background: linear-gradient(to bottom, #3A1010, #2A0808);
                border-bottom: 2px solid #8B0000;
                padding: 6px 12px;
            }
            .dh-modal.dh-theme-dmd .dh-titlebar .dh-title-text {
                color: #FF4444;
                font-size: 13px;
                font-weight: 700;
                letter-spacing: 0.1em;
                text-transform: uppercase;
            }
            .dh-modal.dh-theme-dmd .dh-win-btn {
                background: #2A0808;
                border: 1px solid #8B0000;
                color: #FF4444;
                border-radius: 2px;
            }
            .dh-modal.dh-theme-dmd .dh-win-btn:hover {
                background: #8B0000;
                color: #fff;
            }
            .dh-modal.dh-theme-dmd .dh-body {
                background: #1A0A0A;
            }
            .dh-modal.dh-theme-dmd .dh-tabs {
                background: #2A0808;
                border-bottom: 2px solid #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-tab {
                background: transparent;
                border: 1px solid #4A1010;
                border-radius: 2px;
                color: #AA6666;
            }
            .dh-modal.dh-theme-dmd .dh-tab.active {
                background: #8B0000;
                border-color: #FF2222;
                color: #fff;
            }
            .dh-modal.dh-theme-dmd .dh-btn {
                background: #2A0808;
                border: 1px solid #8B0000;
                border-radius: 2px;
                color: #FF6666;
            }
            .dh-modal.dh-theme-dmd .dh-btn:hover {
                background: #3A1010;
                border-color: #FF2222;
            }
            .dh-modal.dh-theme-dmd .dh-btn-primary {
                background: #8B0000;
                border-color: #FF2222;
                color: #fff;
            }
            .dh-modal.dh-theme-dmd .dh-btn-primary:hover {
                background: #AA0000;
            }
            .dh-modal.dh-theme-dmd .dh-btn-danger {
                background: #4A0000;
                border-color: #CC0000;
                color: #FF8888;
            }
            .dh-modal.dh-theme-dmd .dh-input,
            .dh-modal.dh-theme-dmd .dh-num-input {
                background: #2A0808;
                border: 1px solid #8B0000;
                border-radius: 2px;
                color: #FFAAAA;
            }
            .dh-modal.dh-theme-dmd .dh-card,
            .dh-modal.dh-theme-dmd .dh-shop-card {
                background: #2A0808;
                border-color: #6A1010;
                border-radius: 3px;
            }
            .dh-modal.dh-theme-dmd .dh-shop-card:hover {
                box-shadow: 0 0 12px rgba(139,0,0,0.5);
            }
            .dh-modal.dh-theme-dmd .dh-shop-card .name { color: #FF6666; }
            .dh-modal.dh-theme-dmd .dh-shop-card .desc { color: #AA6666; }
            .dh-modal.dh-theme-dmd .dh-setting-row {
                border-bottom-color: #4A1010;
            }
            .dh-modal.dh-theme-dmd .dh-acc {
                background: #220808;
                border-color: #6A1010;
                border-radius: 2px;
            }
            .dh-modal.dh-theme-dmd .dh-acc-head {
                background: linear-gradient(to bottom, #3A1010, #2A0808);
                border-radius: 2px;
            }
            .dh-modal.dh-theme-dmd .dh-acc-title {
                color: #FF4444;
            }
            .dh-modal.dh-theme-dmd .dh-switch {
                background: #2A0808;
                border: 1px solid #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-switch.on {
                background: #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-footer {
                background: #2A0808;
                border-top: 2px solid #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-muted { color: #996666; }
            .dh-modal.dh-theme-dmd .dh-card-title { color: #CC4444; }
            .dh-modal.dh-theme-dmd .dh-setting-label { color: #CC9999; }
            .dh-modal.dh-theme-dmd .dh-setting-label small { color: #996666; }
            .dh-modal.dh-theme-dmd .dh-select {
                background: #2A0808;
                border-color: #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-select-options {
                background: #2A0808;
                border-color: #8B0000;
            }
            .dh-modal.dh-theme-dmd .dh-select-option {
                color: #CC9999;
            }
            .dh-modal.dh-theme-dmd .dh-select-option:hover {
                background: #8B0000;
                color: #fff;
            }
            .dh-modal.dh-theme-dmd .dh-lb-row.me {
                background: rgba(139,0,0,0.25);
                box-shadow: inset 0 0 0 1.5px #FF2222;
            }
            .dh-modal.dh-theme-dmd .dh-lb-row .gap.up { color: #FF6666; }
            .dh-modal.dh-theme-dmd .dh-lb-row .gap.down { color: #AA4444; }
            .dh-modal.dh-theme-dmd .dh-status-yes { color: #FF4444; }
            .dh-modal.dh-theme-dmd .dh-status-no { color: #FF8888; }

            /* ======================= THEME: Win11 (Fluent / Mica) ======================= */
            .dh-modal.dh-theme-win11 {
                background: #F3F3F3;
                border: 1px solid #E5E5E5;
                border-radius: 8px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 0 0 0.5px rgba(0,0,0,0.05);
                color: #1A1A1A;
                font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
            }
            .dh-modal.dh-theme-win11 .dh-titlebar {
                background: #F9F9F9;
                border-bottom: 1px solid #E5E5E5;
                border-radius: 8px 8px 0 0;
                padding: 6px 12px;
            }
            .dh-modal.dh-theme-win11 .dh-titlebar .dh-title-text {
                color: #1A1A1A;
                font-size: 12px;
                font-weight: 600;
                text-align: center;
            }
            .dh-modal.dh-theme-win11 .dh-win-btn {
                background: none;
                border: none;
                width: 30px;
                height: 30px;
                border-radius: 4px;
                font-size: 12px;
                color: #1A1A1A;
                display: inline-flex;
                align-items: center;
                justify-content: center;
            }
            .dh-modal.dh-theme-win11 .dh-win-btn:hover {
                background: rgba(0,0,0,0.05);
            }
            .dh-modal.dh-theme-win11 .dh-win-btn.close:hover {
                background: #C42B1C;
                color: #fff;
            }
            .dh-modal.dh-theme-win11 .dh-body {
                background: #F3F3F3;
            }
            .dh-modal.dh-theme-win11 .dh-tabs {
                background: #F9F9F9;
                border-bottom: 1px solid #E5E5E5;
            }
            .dh-modal.dh-theme-win11 .dh-tab {
                background: transparent;
                border: none;
                border-radius: 4px;
                color: #5D5D5D;
            }
            .dh-modal.dh-theme-win11 .dh-tab:hover {
                background: rgba(0,0,0,0.04);
            }
            .dh-modal.dh-theme-win11 .dh-tab.active {
                background: rgba(0,103,192,0.08);
                color: #0067C0;
                font-weight: 600;
            }
            .dh-modal.dh-theme-win11 .dh-btn {
                background: #FFFFFF;
                border: 1px solid #E5E5E5;
                border-radius: 4px;
                color: #1A1A1A;
                font-family: inherit;
            }
            .dh-modal.dh-theme-win11 .dh-btn:hover {
                background: #F0F0F0;
                border-color: #C8C8C8;
            }
            .dh-modal.dh-theme-win11 .dh-btn-primary {
                background: #0067C0;
                border-color: #0067C0;
                color: #fff;
            }
            .dh-modal.dh-theme-win11 .dh-btn-primary:hover {
                background: #0078D4;
            }
            .dh-modal.dh-theme-win11 .dh-btn-danger {
                background: #C42B1C;
                border-color: #C42B1C;
                color: #fff;
            }
            .dh-modal.dh-theme-win11 .dh-input,
            .dh-modal.dh-theme-win11 .dh-num-input {
                background: #FFFFFF;
                border: 1px solid #E5E5E5;
                border-radius: 4px;
                color: #1A1A1A;
            }
            .dh-modal.dh-theme-win11 .dh-card,
            .dh-modal.dh-theme-win11 .dh-shop-card {
                background: #FFFFFF;
                border-color: #E5E5E5;
                border-radius: 8px;
            }
            .dh-modal.dh-theme-win11 .dh-shop-card .name { color: #1A1A1A; }
            .dh-modal.dh-theme-win11 .dh-shop-card .desc { color: #5D5D5D; }
            .dh-modal.dh-theme-win11 .dh-setting-row {
                border-bottom-color: #E5E5E5;
            }
            .dh-modal.dh-theme-win11 .dh-acc {
                background: #FFFFFF;
                border-color: #E5E5E5;
                border-radius: 8px;
            }
            .dh-modal.dh-theme-win11 .dh-acc-head {
                background: #F9F9F9;
                border-radius: 8px;
            }
            .dh-modal.dh-theme-win11 .dh-switch {
                background: #E5E5E5;
                border: 1px solid #C8C8C8;
            }
            .dh-modal.dh-theme-win11 .dh-switch.on {
                background: #0067C0;
                border-color: #0067C0;
            }
            .dh-modal.dh-theme-win11 .dh-footer {
                background: #F9F9F9;
                border-top: 1px solid #E5E5E5;
                border-radius: 0 0 8px 8px;
            }
            .dh-modal.dh-theme-win11 .dh-muted { color: #5D5D5D; }
            .dh-modal.dh-theme-win11 .dh-card-title { color: #5D5D5D; }
            .dh-modal.dh-theme-win11 .dh-setting-label { color: #1A1A1A; }
            .dh-modal.dh-theme-win11 .dh-setting-label small { color: #5D5D5D; }
            .dh-modal.dh-theme-win11 .dh-select {
                background: #FFFFFF;
                border-color: #E5E5E5;
                color: #1A1A1A;
            }
            .dh-modal.dh-theme-win11 .dh-select-options {
                background: #FFFFFF;
                border-color: #E5E5E5;
                box-shadow: 0 8px 24px rgba(0,0,0,0.12);
            }
            .dh-modal.dh-theme-win11 .dh-select-option {
                color: #1A1A1A;
            }
            .dh-modal.dh-theme-win11 .dh-select-option:hover {
                background: rgba(0,103,192,0.08);
            }
            .dh-modal.dh-theme-win11 .dh-lb-row.me {
                background: rgba(0,103,192,0.08);
                box-shadow: inset 0 0 0 1.5px #0067C0;
            }
            .dh-modal.dh-theme-win11 .dh-lb-row .gap.up { color: #0F7B0F; }
            .dh-modal.dh-theme-win11 .dh-lb-row .gap.down { color: #C42B1C; }
            .dh-modal.dh-theme-win11 .dh-status-yes { color: #0F7B0F; }
            .dh-modal.dh-theme-win11 .dh-status-no { color: #C42B1C; }

            /* ======================= THEME: Material 3 Light ======================= */
            .dh-modal.dh-theme-m3l {
                background: #FEF7FF;
                border: 1px solid #E6E0E9;
                border-radius: 16px;
                box-shadow: 0 1px 3px rgba(0,0,0,0.12), 0 1px 2px rgba(0,0,0,0.08);
                color: #1D1B20;
                font-family: "Roboto", "Segoe UI", system-ui, sans-serif;
            }
            .dh-modal.dh-theme-m3l .dh-titlebar {
                background: #FEF7FF;
                border-bottom: 1px solid #E6E0E9;
                border-radius: 16px 16px 0 0;
                padding: 8px 14px;
            }
            .dh-modal.dh-theme-m3l .dh-titlebar .dh-title-text {
                color: #1D1B20;
                font-size: 14px;
                font-weight: 500;
            }
            .dh-modal.dh-theme-m3l .dh-win-btn {
                background: none;
                border: none;
                width: 32px;
                height: 32px;
                border-radius: 16px;
                font-size: 12px;
                color: #49454F;
            }
            .dh-modal.dh-theme-m3l .dh-win-btn:hover { background: rgba(103,80,164,0.08); }
            .dh-modal.dh-theme-m3l .dh-win-btn.close:hover { background: rgba(179,38,30,0.12); color: #B3261E; }
            .dh-modal.dh-theme-m3l .dh-body { background: #FEF7FF; }
            .dh-modal.dh-theme-m3l .dh-tabs {
                background: #FEF7FF;
                border-bottom: 1px solid #E6E0E9;
                padding: 4px;
                gap: 4px;
            }
            .dh-modal.dh-theme-m3l .dh-tab {
                background: transparent;
                border: none;
                border-radius: 9999px;
                color: #49454F;
                font-weight: 500;
                padding: 8px 16px;
            }
            .dh-modal.dh-theme-m3l .dh-tab:hover { background: rgba(103,80,164,0.08); }
            .dh-modal.dh-theme-m3l .dh-tab.active {
                background: #EADDFF;
                color: #21005D;
            }
            .dh-modal.dh-theme-m3l .dh-btn {
                background: transparent;
                border: 1px solid #79747E;
                border-radius: 9999px;
                color: #6750A4;
                font-family: inherit;
                font-weight: 500;
            }
            .dh-modal.dh-theme-m3l .dh-btn:hover { background: rgba(103,80,164,0.08); }
            .dh-modal.dh-theme-m3l .dh-btn-primary {
                background: #6750A4;
                border-color: #6750A4;
                color: #FFFFFF;
            }
            .dh-modal.dh-theme-m3l .dh-btn-primary:hover { background: #5B4390; }
            .dh-modal.dh-theme-m3l .dh-btn-danger {
                background: #B3261E;
                border-color: #B3261E;
                color: #FFFFFF;
            }
            .dh-modal.dh-theme-m3l .dh-input,
            .dh-modal.dh-theme-m3l .dh-num-input {
                background: #FFFFFF;
                border: 1px solid #79747E;
                border-radius: 4px 4px 0 0;
                border-bottom: 2px solid #79747E;
                color: #1D1B20;
                font-family: inherit;
            }
            .dh-modal.dh-theme-m3l .dh-card,
            .dh-modal.dh-theme-m3l .dh-shop-card {
                background: #E6E0E9;
                border: none;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3l .dh-shop-card:hover { box-shadow: 0 1px 3px rgba(0,0,0,0.15); }
            .dh-modal.dh-theme-m3l .dh-shop-card .name { color: #1D1B20; }
            .dh-modal.dh-theme-m3l .dh-shop-card .desc { color: #49454F; }
            .dh-modal.dh-theme-m3l .dh-setting-row { border-bottom-color: #CAC4D0; }
            .dh-modal.dh-theme-m3l .dh-acc {
                background: #F1ECF4;
                border: none;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3l .dh-acc-head {
                background: #F1ECF4;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3l .dh-switch {
                background: #E6E0E9;
                border: 2px solid #79747E;
            }
            .dh-modal.dh-theme-m3l .dh-switch.on {
                background: #6750A4;
                border-color: #6750A4;
            }
            .dh-modal.dh-theme-m3l .dh-footer {
                background: #F7F2FA;
                border-top: 1px solid #E6E0E9;
                border-radius: 0 0 16px 16px;
            }
            .dh-modal.dh-theme-m3l .dh-muted { color: #49454F; }
            .dh-modal.dh-theme-m3l .dh-card-title { color: #49454F; }
            .dh-modal.dh-theme-m3l .dh-setting-label { color: #1D1B20; }
            .dh-modal.dh-theme-m3l .dh-setting-label small { color: #49454F; }
            .dh-modal.dh-theme-m3l .dh-select {
                background: #FFFFFF;
                border-color: #79747E;
                border-radius: 4px;
                color: #1D1B20;
            }
            .dh-modal.dh-theme-m3l .dh-select-options {
                background: #FFFFFF;
                border-color: #CAC4D0;
                border-radius: 12px;
                box-shadow: 0 2px 6px rgba(0,0,0,0.15);
            }
            .dh-modal.dh-theme-m3l .dh-select-option { color: #1D1B20; }
            .dh-modal.dh-theme-m3l .dh-select-option:hover {
                background: rgba(103,80,164,0.08);
            }
            .dh-modal.dh-theme-m3l .dh-lb-row.me {
                background: rgba(103,80,164,0.12);
                box-shadow: inset 0 0 0 2px #6750A4;
            }
            .dh-modal.dh-theme-m3l .dh-lb-row .gap.up { color: #146C2E; }
            .dh-modal.dh-theme-m3l .dh-lb-row .gap.down { color: #B3261E; }
            .dh-modal.dh-theme-m3l .dh-status-yes { color: #146C2E; }
            .dh-modal.dh-theme-m3l .dh-status-no { color: #B3261E; }

            /* ======================= THEME: Material 3 Dark ======================= */
            .dh-modal.dh-theme-m3d {
                background: #141218;
                border: 1px solid #49454F;
                border-radius: 16px;
                box-shadow: 0 1px 3px rgba(0,0,0,0.4);
                color: #E6E0E9;
                font-family: "Roboto", "Segoe UI", system-ui, sans-serif;
            }
            .dh-modal.dh-theme-m3d .dh-titlebar {
                background: #141218;
                border-bottom: 1px solid #49454F;
                border-radius: 16px 16px 0 0;
                padding: 8px 14px;
            }
            .dh-modal.dh-theme-m3d .dh-titlebar .dh-title-text {
                color: #E6E0E9;
                font-size: 14px;
                font-weight: 500;
            }
            .dh-modal.dh-theme-m3d .dh-win-btn {
                background: none;
                border: none;
                width: 32px;
                height: 32px;
                border-radius: 16px;
                font-size: 12px;
                color: #CAC4D0;
            }
            .dh-modal.dh-theme-m3d .dh-win-btn:hover { background: rgba(208,188,255,0.08); }
            .dh-modal.dh-theme-m3d .dh-win-btn.close:hover { background: rgba(242,184,181,0.15); color: #F2B8B5; }
            .dh-modal.dh-theme-m3d .dh-body { background: #141218; }
            .dh-modal.dh-theme-m3d .dh-tabs {
                background: #141218;
                border-bottom: 1px solid #49454F;
                padding: 4px;
                gap: 4px;
            }
            .dh-modal.dh-theme-m3d .dh-tab {
                background: transparent;
                border: none;
                border-radius: 9999px;
                color: #CAC4D0;
                font-weight: 500;
                padding: 8px 16px;
            }
            .dh-modal.dh-theme-m3d .dh-tab:hover { background: rgba(208,188,255,0.08); }
            .dh-modal.dh-theme-m3d .dh-tab.active {
                background: #4F378B;
                color: #EADDFF;
            }
            .dh-modal.dh-theme-m3d .dh-btn {
                background: transparent;
                border: 1px solid #938F99;
                border-radius: 9999px;
                color: #D0BCFF;
                font-family: inherit;
                font-weight: 500;
            }
            .dh-modal.dh-theme-m3d .dh-btn:hover { background: rgba(208,188,255,0.08); }
            .dh-modal.dh-theme-m3d .dh-btn-primary {
                background: #D0BCFF;
                border-color: #D0BCFF;
                color: #381E72;
            }
            .dh-modal.dh-theme-m3d .dh-btn-primary:hover { background: #BFA8FF; }
            .dh-modal.dh-theme-m3d .dh-btn-danger {
                background: #F2B8B5;
                border-color: #F2B8B5;
                color: #601410;
            }
            .dh-modal.dh-theme-m3d .dh-input,
            .dh-modal.dh-theme-m3d .dh-num-input {
                background: #211F26;
                border: 1px solid #938F99;
                border-radius: 4px 4px 0 0;
                border-bottom: 2px solid #938F99;
                color: #E6E0E9;
                font-family: inherit;
            }
            .dh-modal.dh-theme-m3d .dh-card,
            .dh-modal.dh-theme-m3d .dh-shop-card {
                background: #36343B;
                border: none;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3d .dh-shop-card:hover { box-shadow: 0 1px 3px rgba(0,0,0,0.4); }
            .dh-modal.dh-theme-m3d .dh-shop-card .name { color: #E6E0E9; }
            .dh-modal.dh-theme-m3d .dh-shop-card .desc { color: #CAC4D0; }
            .dh-modal.dh-theme-m3d .dh-setting-row { border-bottom-color: #49454F; }
            .dh-modal.dh-theme-m3d .dh-acc {
                background: #211F26;
                border: none;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3d .dh-acc-head {
                background: #211F26;
                border-radius: 12px;
            }
            .dh-modal.dh-theme-m3d .dh-switch {
                background: #36343B;
                border: 2px solid #938F99;
            }
            .dh-modal.dh-theme-m3d .dh-switch.on {
                background: #D0BCFF;
                border-color: #D0BCFF;
            }
            .dh-modal.dh-theme-m3d .dh-footer {
                background: #1D1B20;
                border-top: 1px solid #49454F;
                border-radius: 0 0 16px 16px;
            }
            .dh-modal.dh-theme-m3d .dh-muted { color: #CAC4D0; }
            .dh-modal.dh-theme-m3d .dh-card-title { color: #CAC4D0; }
            .dh-modal.dh-theme-m3d .dh-setting-label { color: #E6E0E9; }
            .dh-modal.dh-theme-m3d .dh-setting-label small { color: #CAC4D0; }
            .dh-modal.dh-theme-m3d .dh-select {
                background: #211F26;
                border-color: #938F99;
                border-radius: 4px;
                color: #E6E0E9;
            }
            .dh-modal.dh-theme-m3d .dh-select-options {
                background: #2B2930;
                border-color: #49454F;
                border-radius: 12px;
                box-shadow: 0 2px 6px rgba(0,0,0,0.4);
            }
            .dh-modal.dh-theme-m3d .dh-select-option { color: #E6E0E9; }
            .dh-modal.dh-theme-m3d .dh-select-option:hover {
                background: rgba(208,188,255,0.08);
            }
            .dh-modal.dh-theme-m3d .dh-lb-row.me {
                background: rgba(208,188,255,0.12);
                box-shadow: inset 0 0 0 2px #D0BCFF;
            }
            .dh-modal.dh-theme-m3d .dh-lb-row .gap.up { color: #7BDE8E; }
            .dh-modal.dh-theme-m3d .dh-lb-row .gap.down { color: #F2B8B5; }
            .dh-modal.dh-theme-m3d .dh-status-yes { color: #7BDE8E; }
            .dh-modal.dh-theme-m3d .dh-status-no { color: #F2B8B5; }

            /* ======================= THEME: iOS Liquid Glass ======================= */
            .dh-modal.dh-theme-glass {
                background: rgba(255,255,255,0.06);
                backdrop-filter: blur(32px) saturate(160%);
                -webkit-backdrop-filter: blur(32px) saturate(160%);
                border: 1px solid rgba(255,255,255,0.12);
                border-radius: 28px;
                overflow: hidden;
                box-shadow: 0 8px 32px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.15);
                color: rgba(255,255,255,0.96);
                font-family: -apple-system, "SF Pro Text", "Helvetica Neue", Helvetica, sans-serif;
            }
            .dh-modal.dh-theme-glass .dh-titlebar {
                background: rgba(255,255,255,0.08);
                border-bottom: 1px solid rgba(255,255,255,0.12);
                border-radius: 28px 28px 0 0;
                padding: 8px 14px;
            }
            .dh-modal.dh-theme-glass .dh-titlebar .dh-title-text {
                color: rgba(255,255,255,0.96);
                font-size: 14px;
                font-weight: 600;
            }
            .dh-modal.dh-theme-glass .dh-win-btn {
                background: rgba(255,255,255,0.10);
                border: 1px solid rgba(255,255,255,0.12);
                width: 22px;
                height: 22px;
                border-radius: 11px;
                font-size: 10px;
                color: rgba(255,255,255,0.8);
                flex-shrink: 0;
            }
            .dh-modal.dh-theme-glass .dh-win-btn:hover { background: rgba(255,255,255,0.18); }
            .dh-modal.dh-theme-glass .dh-win-btn.close:hover { background: rgba(255,69,58,0.6); color: #fff; }
            .dh-modal.dh-theme-glass .dh-body {
                background: transparent;
            }
            .dh-modal.dh-theme-glass .dh-tabs {
                background: rgba(255,255,255,0.06);
                border-bottom: 1px solid rgba(255,255,255,0.12);
                padding: 6px;
                gap: 4px;
            }
            .dh-modal.dh-theme-glass .dh-tab {
                background: transparent;
                border: none;
                border-radius: 9999px;
                color: rgba(255,255,255,0.68);
                font-weight: 500;
                padding: 8px 16px;
            }
            .dh-modal.dh-theme-glass .dh-tab:hover { background: rgba(255,255,255,0.10); }
            .dh-modal.dh-theme-glass .dh-tab.active {
                background: rgba(255,255,255,0.18);
                color: #fff;
            }
            .dh-modal.dh-theme-glass .dh-btn {
                background: rgba(255,255,255,0.10);
                border: 1px solid rgba(255,255,255,0.12);
                border-radius: 20px;
                color: rgba(255,255,255,0.96);
                font-family: inherit;
                backdrop-filter: blur(16px);
                -webkit-backdrop-filter: blur(16px);
                box-shadow: inset 0 1px 0 rgba(255,255,255,0.2);
            }
            .dh-modal.dh-theme-glass .dh-btn:hover { background: rgba(255,255,255,0.16); }
            .dh-modal.dh-theme-glass .dh-btn-primary {
                background: rgba(10,132,255,0.55);
                border-color: rgba(10,132,255,0.7);
                color: #fff;
            }
            .dh-modal.dh-theme-glass .dh-btn-primary:hover { background: rgba(10,132,255,0.7); }
            .dh-modal.dh-theme-glass .dh-btn-danger {
                background: rgba(255,69,58,0.5);
                border-color: rgba(255,69,58,0.6);
                color: #fff;
            }
            .dh-modal.dh-theme-glass .dh-input,
            .dh-modal.dh-theme-glass .dh-num-input {
                background: rgba(255,255,255,0.10);
                border: 1px solid rgba(255,255,255,0.12);
                border-radius: 12px;
                color: rgba(255,255,255,0.96);
                font-family: inherit;
            }
            .dh-modal.dh-theme-glass .dh-card,
            .dh-modal.dh-theme-glass .dh-shop-card {
                background: rgba(255,255,255,0.06);
                border: 1px solid rgba(255,255,255,0.10);
                border-radius: 16px;
            }
            .dh-modal.dh-theme-glass .dh-shop-card:hover { background: rgba(255,255,255,0.10); }
            .dh-modal.dh-theme-glass .dh-shop-card .name { color: rgba(255,255,255,0.96); }
            .dh-modal.dh-theme-glass .dh-shop-card .desc { color: rgba(255,255,255,0.68); }
            .dh-modal.dh-theme-glass .dh-setting-row { border-bottom-color: rgba(255,255,255,0.10); }
            .dh-modal.dh-theme-glass .dh-acc {
                background: rgba(255,255,255,0.06);
                border: 1px solid rgba(255,255,255,0.10);
                border-radius: 16px;
            }
            .dh-modal.dh-theme-glass .dh-acc-head {
                background: rgba(255,255,255,0.08);
                border-radius: 16px;
            }
            .dh-modal.dh-theme-glass .dh-switch {
                background: rgba(255,255,255,0.15);
                border: 1px solid rgba(255,255,255,0.2);
            }
            .dh-modal.dh-theme-glass .dh-switch.on {
                background: rgba(10,132,255,0.6);
                border-color: rgba(10,132,255,0.8);
            }
            .dh-modal.dh-theme-glass .dh-footer {
                background: rgba(255,255,255,0.08);
                border-top: 1px solid rgba(255,255,255,0.12);
                border-radius: 0 0 28px 28px;
            }
            .dh-modal.dh-theme-glass .dh-muted { color: rgba(255,255,255,0.68); }
            .dh-modal.dh-theme-glass .dh-card-title { color: rgba(255,255,255,0.68); }
            .dh-modal.dh-theme-glass .dh-setting-label { color: rgba(255,255,255,0.96); }
            .dh-modal.dh-theme-glass .dh-setting-label small { color: rgba(255,255,255,0.55); }
            .dh-modal.dh-theme-glass .dh-select {
                background: rgba(255,255,255,0.10);
                border-color: rgba(255,255,255,0.12);
                border-radius: 12px;
                color: rgba(255,255,255,0.96);
            }
            .dh-modal.dh-theme-glass .dh-select-options {
                background: rgba(30,20,50,0.92);
                border-color: rgba(255,255,255,0.12);
                border-radius: 12px;
                box-shadow: 0 8px 24px rgba(0,0,0,0.4);
            }
            .dh-modal.dh-theme-glass .dh-select-option { color: rgba(255,255,255,0.9); }
            .dh-modal.dh-theme-glass .dh-select-option:hover {
                background: rgba(255,255,255,0.10);
            }
            .dh-modal.dh-theme-glass .dh-lb-row.me {
                background: rgba(10,132,255,0.2);
                box-shadow: inset 0 0 0 1.5px rgba(10,132,255,0.6);
            }
            .dh-modal.dh-theme-glass .dh-lb-row .gap.up { color: rgba(125,222,142,0.9); }
            .dh-modal.dh-theme-glass .dh-lb-row .gap.down { color: rgba(255,105,98,0.9); }
            .dh-modal.dh-theme-glass .dh-status-yes { color: rgba(125,222,142,0.9); }
            .dh-modal.dh-theme-glass .dh-status-no { color: rgba(255,105,98,0.9); }
            .dh-modal.dh-theme-glass.dh-min {
                border-radius: 16px;
            }
            .dh-modal.dh-theme-glass.dh-min .dh-titlebar {
                border-radius: 16px 16px 0 0;
            }
        `;
    shadow.appendChild(style);

    // FAB
    const fab = document.createElement("button");
    fab.className = "dh-fab";
    fab.textContent = "🦉";
    fab.title = "Duolingo Helper";
    shadow.appendChild(fab);
    ensureFabAnchor(fab);

    // Badge
    const badge = document.createElement("div");
    badge.className = "dh-badge";
    badge.innerHTML = `
        <span class="dh-badge-icon">…</span>
        <span>
            <span class="dh-badge-text">${t("ui.badgeDefault")}</span>
            <span class="dh-badge-sub">${t("ui.badgeHint")}</span>
        </span>
    `;
    shadow.appendChild(badge);

    // Modal (XP window)
    const modal = document.createElement("div");
    modal.className = "dh-modal";
    modal.innerHTML = `
        <div class="dh-titlebar" id="dh-titlebar">
            <span class="dh-title-icon">🦉</span>
            <span class="dh-title-text">Duolingo Helper</span>
            <span class="dh-chip" id="dh-version-chip"></span>
            <div class="dh-win-btns">
                <button class="dh-win-btn" id="dh-about-btn" title="${t("ui.about")}" style="width:22px;height:22px">?</button>
                <button class="dh-win-btn" id="dh-bug-btn" title="${t("ui.bug")}" style="width:22px;height:22px">🐞</button>
                <button class="dh-win-btn min" id="dh-min-btn" title="${t("ui.minimize")}">–</button>
                <button class="dh-win-btn close" id="dh-close-btn" title="${t("ui.close")}">×</button>
            </div>
        </div>

        <div class="dh-body">
            <div class="dh-update-banner" id="dh-update-banner">
                <span id="dh-update-text"></span>
                <button class="dh-update-btn" id="dh-update-btn">${t("ui.install")}</button>
            </div>

            <div class="dh-tabs">
                <button class="dh-tab active" data-tab="check">${t("tab.check")}</button>
                <button class="dh-tab" data-tab="friends">${t("tab.friends")}</button>
                <button class="dh-tab" data-tab="tools">${t("tab.tools")}</button>
                <button class="dh-tab" data-tab="settings">${t("tab.settings")}</button>
            </div>

            <div class="dh-tab-content active" data-tab="check">
                <div class="dh-card">
                    <div class="dh-card-title">${t("check.title")}</div>
                    <div class="dh-status-line" id="dh-status">
                        <span class="icon">…</span>
                        <span class="text">${t("check.openProfile")}</span>
                    </div>
                    <div class="dh-muted" id="dh-status-sub" style="margin-top:6px">
                        ${t("check.openProfileSub")}
                    </div>
                </div>

                <div class="dh-row">
                    <input class="dh-input" id="dh-user-input" placeholder="${t("check.placeholder")}" />
                    <button class="dh-btn dh-btn-primary" id="dh-check-btn">${t("check.btn")}</button>
                </div>

                <div class="dh-card" id="dh-manual-card" style="display:none">
                    <div class="dh-card-title">${t("check.manualTitle")}</div>
                    <div class="dh-status-line" id="dh-manual-status">
                        <span class="icon">…</span>
                        <span class="text">—</span>
                    </div>
                    <div class="dh-muted" id="dh-manual-sub" style="margin-top:6px"></div>
                </div>

                <div class="dh-row">
                    <button class="dh-btn dh-btn-ghost" id="dh-recheck-btn">${t("check.recheck")}</button>
                    <button class="dh-btn dh-btn-ghost" id="dh-copy-btn">${t("check.copy")}</button>
                    <button class="dh-btn dh-btn-ghost" id="dh-refresh-page">${t("check.refresh")}</button>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("acc.title")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" id="dh-me-info">${t("acc.detecting")}</div>
                        <div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.25)">
                            <button type="button" class="dh-sub-toggle" id="dh-stats-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;cursor:pointer;padding:6px 0;font:inherit;color:inherit">
                                <span class="dh-card-title" style="margin:0">${t("acc.stats")}</span>
                                <span class="dh-sub-arrow">▸</span>
                            </button>
                            <div class="dh-sub-body" id="dh-stats-body"><div class="dh-sub-inner" style="margin-top:6px">
                                <div style="display:flex;gap:6px;margin-bottom:8px">
                                    <div style="flex:1;background:rgba(128,128,128,0.08);border-radius:8px;padding:8px 6px;text-align:center">
                                        <div style="font-size:9px;opacity:0.6">${t("acc.today")}</div>
                                        <div style="font-size:15px;font-weight:700" id="dh-stat-today">…</div>
                                    </div>
                                    <div style="flex:1;background:rgba(128,128,128,0.08);border-radius:8px;padding:8px 6px;text-align:center">
                                        <div style="font-size:9px;opacity:0.6">${t("acc.week")}</div>
                                        <div style="font-size:15px;font-weight:700" id="dh-stat-week">…</div>
                                    </div>
                                    <div style="flex:1;background:rgba(128,128,128,0.08);border-radius:8px;padding:8px 6px;text-align:center">
                                        <div style="font-size:9px;opacity:0.6">🔥 Streak</div>
                                        <div style="font-size:15px;font-weight:700" id="dh-stat-streak">…</div>
                                    </div>
                                </div>
                                <div style="margin-bottom:8px">
                                    <div style="font-size:9px;opacity:0.6;margin-bottom:3px">${t("acc.weekChart")}</div>
                                    <div id="dh-stat-chart" style="display:flex;align-items:flex-end;gap:3px;height:36px"></div>
                                </div>
                            </div></div>
                        </div>
                        <div style="margin-top:4px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.25)">
                            <button type="button" class="dh-sub-toggle" id="dh-dash-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;cursor:pointer;padding:6px 0;font:inherit;color:inherit">
                                <span class="dh-card-title" style="margin:0">${t("acc.dash")}</span>
                                <span class="dh-sub-arrow">▸</span>
                            </button>
                            <div class="dh-sub-body" id="dh-dash-body"><div class="dh-sub-inner" style="margin-top:6px">
                                <div id="dh-acc-dashboard" style="display:flex;flex-direction:column;gap:6px"></div>
                            </div></div>
                        </div>
                        <div style="margin-top:4px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.25)">
                            <button type="button" class="dh-sub-toggle" id="dh-acc-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;cursor:pointer;padding:6px 0;font:inherit;color:inherit">
                                <span class="dh-card-title" style="margin:0">${t("acc.accounts")}</span>
                                <span class="dh-sub-arrow">▸</span>
                            </button>
                            <div class="dh-sub-body" id="dh-acc-list-wrap"><div class="dh-sub-inner" style="margin-top:6px">
                                <div class="dh-muted" style="margin-bottom:6px;font-size:10px">${t("acc.accountsHint")}</div>
                                <div id="dh-acc-list" style="display:flex;flex-direction:column;gap:4px"></div>
                            </div></div>
                        </div>
                        <div style="margin-top:4px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.25)">
                            <button type="button" class="dh-sub-toggle" id="dh-privacy-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:none;cursor:pointer;padding:6px 0;font:inherit;color:inherit">
                                <span class="dh-card-title" style="margin:0">${t("priv.title")}</span>
                                <span class="dh-sub-arrow">▸</span>
                            </button>
                            <div class="dh-sub-body" id="dh-privacy-body"><div class="dh-sub-inner" style="margin-top:6px">
                                <div class="dh-muted" style="margin-bottom:6px;font-size:10px">${t("priv.hint")}</div>
                                <div id="dh-privacy-list"></div>
                            </div></div>
                        </div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tags.title")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div id="dh-tags-form">
                            <div style="display:flex;align-items:center;gap:6px;margin-bottom:10px">
                                <span style="font-size:16px">🏷</span>
                                <div class="dh-muted" id="dh-tags-user" style="font-size:11px">${t("tags.forProfile")}</div>
                            </div>
                            <div style="margin-bottom:8px">
                                <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.text")}</div>
                                <input class="dh-input" id="dh-tag-label" maxlength="40" style="width:100%" />
                            </div>
                            <div style="display:flex;gap:8px;margin-bottom:10px">
                                <div style="flex:1">
                                    <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.color")}</div>
                                    <input type="hidden" id="dh-tag-color" value="#58cc02" />
                                    <div id="dh-tag-palette" style="display:flex;flex-wrap:wrap;gap:5px">
                                        <button type="button" data-color="#58CC02" class="dh-swatch active" style="width:22px;height:22px;border-radius:50%;background:#58CC02;border:2px solid #fff;box-shadow:0 0 0 1.5px #58CC02;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#1CB0F6" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#1CB0F6;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#CE82FF" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#CE82FF;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#FF4B4B" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#FF4B4B;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#FF9600" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#FF9600;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#FFC800" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#FFC800;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#FF6482" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#FF6482;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#00CCAA" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#00CCAA;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#0078D4" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#0078D4;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#8B5CF6" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#8B5CF6;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#6B7280" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#6B7280;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                        <button type="button" data-color="#1A1A1A" class="dh-swatch" style="width:22px;height:22px;border-radius:50%;background:#1A1A1A;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
                                    </div>
                                </div>
                                <div style="flex:1">
                                    <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.note")}</div>
                                    <input class="dh-input" id="dh-tag-note" maxlength="120" style="width:100%" />
                                </div>
                            </div>
                            <button class="dh-btn dh-btn-primary" id="dh-tag-save" style="width:100%">${t("tags.saveBtn")}</button>
                        </div>
                        <div class="dh-row" style="margin-top:8px">
                            <button type="button" id="dh-tags-open" style="background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("tags.people")}<span id="dh-tags-badge" style="display:none;margin-left:3px;color:#888;font-size:11px;font-weight:400;text-decoration:none"></span></button>
                            <button type="button" id="dh-tags-back" style="display:none;background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("tags.back")}</button>
                        </div>
                        <div id="dh-tags-list" style="display:none;flex-direction:column;gap:4px;margin-top:8px;max-height:36vh;overflow-y:auto;padding-right:8px"></div>
                    </div></div>
                </div>
            </div>

            <div class="dh-tab-content" data-tab="friends">
                <div class="dh-row" style="margin-bottom:4px">
                    <input class="dh-input" id="dh-friends-search" placeholder="${t("friends.search")}" />
                    <button class="dh-btn dh-btn-primary" id="dh-friends-load">${t("friends.load")}</button>
                </div>
                <div class="dh-muted" style="display:flex;gap:12px;margin-bottom:8px;font-size:11px">
                    <button type="button" id="dh-history-open" style="background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.history")}</button>
                    <button type="button" id="dh-exclude-open" style="background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.exclude")}<span id="dh-exclude-badge" style="display:none;margin-left:3px;color:#888;font-size:11px;font-weight:400;text-decoration:none"></span></button>
                    <button type="button" id="dh-blocks-open" style="background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.blocks")}<span id="dh-blocks-badge" style="display:none;margin-left:3px;color:#888;font-size:11px;font-weight:400;text-decoration:none"></span></button>
                    <button type="button" id="dh-changes-open" style="background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.changes")}<span id="dh-changes-badge" style="display:none;min-width:16px;height:16px;padding:0 4px;margin-left:4px;border-radius:8px;background:#c0392b;color:#fff;font-size:10px;font-weight:700;line-height:16px;text-align:center;vertical-align:middle;text-decoration:none"></span></button>
                    <button type="button" id="dh-history-back" style="display:none;background:none;border:none;color:#888;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.back")}</button>
                </div>
                <div class="dh-tabs" style="margin:8px 0" id="dh-friends-filters">
                    <button class="dh-tab active" data-friend-filter="all">${t("friends.fAll")}</button>
                    <button class="dh-tab" data-friend-filter="nobody">${t("friends.fNobody")}</button>
                    <button class="dh-tab" data-friend-filter="mutual">${t("friends.fMutual")}</button>
                    <button class="dh-tab" data-friend-filter="activity">${t("friends.fActivity")}</button>
                </div>
                <div class="dh-row" id="dh-all-tools" style="display:none;margin:0 0 8px">
                    <button type="button" id="dh-unfollow-anyone" style="background:none;border:none;color:#c0392b;cursor:pointer;font:inherit;font-size:11px;padding:0;text-decoration:underline">${t("friends.unfAll")}</button>
                </div>
                <div class="dh-row" id="dh-nobody-tools" style="display:none;margin:0 0 8px">
                    <button class="dh-btn dh-btn-danger" id="dh-unfollow-all" style="padding:5px 10px;font-size:11px">${t("friends.unfNonf")}</button>
                </div>
                <div id="dh-inactive-tools" style="display:none;margin:0 0 8px;flex-direction:column;gap:6px">
                    <div class="dh-row">
                        <button class="dh-btn dh-btn-primary" id="dh-scan-activity" style="padding:5px 10px;font-size:11px">${t("friends.scan")}</button>
                        <button class="dh-btn" id="dh-scan-stop" style="padding:5px 10px;font-size:11px">${t("friends.stop")}</button>
                        <div class="dh-select" id="dh-activity-sort" style="flex:1;min-width:0">
                            <span class="dh-select-text">${t("friends.sortXpDesc")}</span><span class="dh-select-arrow">▾</span>
                            <div class="dh-select-options">
                                <div class="dh-select-option" data-sort="xp_desc">${t("friends.sortXpDesc")}</div>
                                <div class="dh-select-option" data-sort="xp_asc">${t("friends.sortXpAsc")}</div>
                                <div class="dh-select-option" data-sort="streak_desc">${t("friends.sortStreakDesc")}</div>
                                <div class="dh-select-option" data-sort="streak_asc">${t("friends.sortStreakAsc")}</div>
                                <div class="dh-select-option" data-sort="name_asc">${t("friends.sortNameAsc")}</div>
                                <div class="dh-select-option" data-sort="name_desc">${t("friends.sortNameDesc")}</div>
                            </div>
                        </div>
                    </div>
                    <div class="dh-row" id="dh-inactive-mass" style="display:none">
                        <button class="dh-btn dh-btn-danger" id="dh-unfollow-inactive" title="${t("friends.needScan")}" style="padding:5px 8px;font-size:11px">${t("friends.unfInactive")}</button>
                        <button class="dh-btn dh-btn-danger" id="dh-block-inactive" title="${t("friends.needScan")}" style="padding:5px 8px;font-size:11px">${t("friends.blockInactive")}</button>
                    </div>
                </div>
                <div class="dh-muted dh-op-status" id="dh-friends-status"></div>
                <div id="dh-friends-list" style="display:flex;flex-direction:column;gap:4px;padding-right:8px"></div>
                <div id="dh-history-list" style="display:none;flex-direction:column;gap:4px;padding-right:8px"></div>
                <div id="dh-changes-list" style="display:none;flex-direction:column;gap:4px;padding-right:8px"></div>
                <div id="dh-exclude-list" style="display:none;flex-direction:column;gap:4px;padding-right:8px"></div>
                <div id="dh-blocks-list" style="display:none;flex-direction:column;gap:4px;padding-right:8px"></div>
            </div>

            <div class="dh-tab-content" data-tab="tools">
                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.hearts")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.heartsBlock")}
                                <small>${t("tool.heartsDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-hearts"></div>
                        </div>
                        <div class="dh-muted" style="margin-top:6px">
                            ${t("tool.heartsStatus")}<strong id="dh-hearts-status">…</strong>
                        </div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.lessons")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.short")}
                                <small>${t("tool.shortDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-short"></div>
                        </div>
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.solver")}
                                <small>${t("tool.solverDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-solver"></div>
                        </div>
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.stories")}
                                <small>${t("tool.storiesDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-stories"></div>
                        </div>
                        <div class="dh-row" style="margin-top:6px">
                            <button class="dh-btn dh-btn-primary" id="dh-solve-now">${t("tool.solveNow")}</button>
                        </div>
                        <div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(128,128,128,0.25)">
                            <div class="dh-setting-label" style="margin-bottom:4px">
                                ${t("tool.ap")}
                                <small>${t("tool.apDesc")}</small>
                            </div>
                            <div class="dh-row" style="gap:6px;align-items:center">
                                <input class="dh-num-input" id="dh-ap-count" type="number" min="1" max="999" value="10" style="width:56px" title="${t("tool.apCountTitle")}" />
                                <button class="dh-btn dh-btn-primary" id="dh-ap-start" style="padding:5px 12px;font-size:11px">${t("tool.start")}</button>
                                <button class="dh-btn dh-btn-danger" id="dh-ap-stop" style="padding:5px 12px;font-size:11px" disabled>${t("tool.stop")}</button>
                            </div>
                            <div class="dh-muted dh-op-status" id="dh-ap-status" style="margin-top:4px"></div>
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-lesson-status"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.xp")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.xpDesc")}
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <input class="dh-num-input" id="dh-xp-amount" type="number" min="50" max="99999" value="50" step="50" style="width:72px" />
                            <button class="dh-btn dh-btn-primary" id="dh-xp-toggle">${t("tool.start")}</button>
                        </div>
                        <div class="dh-muted" style="margin-top:2px">
                            <small>${t("tool.xpNote2")}</small>
                        </div>
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.streakSaver")}
                                <small>${t("tool.streakSaverDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-streaksaver"></div>
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-xp-status"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.quests")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.questsDesc")}
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <button class="dh-btn dh-btn-primary" id="dh-quest-daily">Daily</button>
                            <button class="dh-btn" id="dh-quest-load">Monthly</button>
                            <button class="dh-btn" id="dh-quest-claim-all">${t("tool.questClaimAll")}</button>
                        </div>
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.autoDailyQuest")}
                                <small>${t("tool.autoDailyQuestDesc")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-autodaily"></div>
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-quest-status"></div>
                        <div id="dh-quest-list" style="margin-top:8px;display:flex;flex-direction:column;gap:6px"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.stk")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.stkDesc")}
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <input class="dh-num-input" id="dh-streak-days" type="number" min="1" max="365" value="7" style="width:64px" />
                            <button class="dh-btn dh-btn-primary" id="dh-streak-run">${t("tool.stkRun")}</button>
                            <button class="dh-btn" id="dh-streak-stop">${t("tool.stop")}</button>
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-streak-status"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.lb")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.lbDesc")}
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <button class="dh-btn dh-btn-primary" id="dh-lb-load">${t("tool.lbTable")}</button>
                            <button class="dh-btn" id="dh-lb-join">${t("tool.lbJoin")}</button>
                            <button class="dh-btn" id="dh-lb-addall" disabled>${t("lb.massAdd")}</button>
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <input class="dh-num-input" id="dh-lb-target" type="number" min="1" max="100" value="3" style="width:56px" />
                            <button class="dh-btn dh-btn-danger" id="dh-lb-farm">${t("tool.lbFarm")}</button>
                            <button class="dh-btn" id="dh-lb-stop">${t("tool.stop")}</button>
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-lb-status"></div>
                        <div id="dh-lb-list" style="margin-top:8px;display:flex;flex-direction:column;gap:4px"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.gems")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.gemsDesc")}
                        </div>
                        <div class="dh-row" style="margin-bottom:6px">
                            <button class="dh-btn dh-btn-primary" id="dh-gems-once">${t("tool.gemsOnce")}</button>
                            <button class="dh-btn dh-btn-danger" id="dh-gems-farm">${t("tool.gemsFarm")}</button>
                            <button class="dh-btn dh-btn-danger" id="dh-gems-farm-fast" title="${t("tool.gemsFastTitle")}">${t("tool.gemsFarm")} ×8 *</button>
                            <button class="dh-btn" id="dh-gems-stop">${t("tool.stop")}</button>
                        </div>
                        <div class="dh-muted" style="margin-bottom:4px;font-size:10px">
                            ${t("tool.gemsFastNote")}
                        </div>
                        <div class="dh-muted dh-op-status" id="dh-gems-status"></div>
                    </div></div>
                </div>

                <div class="dh-acc" data-acc>
                    <button type="button" class="dh-acc-head">
                        <span class="dh-acc-title">${t("tool.freeMax")}</span>
                        <span class="dh-acc-arrow">▾</span>
                    </button>
                    <div class="dh-acc-body"><div class="dh-acc-inner">
                        <div class="dh-muted" style="margin-bottom:8px">
                            ${t("tool.freeMaxDesc")}
                        </div>
                        <div class="dh-setting-row" style="border-bottom:none;padding:4px 0">
                            <div class="dh-setting-label">
                                ${t("tool.freeMaxLabel")}
                                <small>${t("tool.freeMaxSub")}</small>
                            </div>
                            <div class="dh-switch" id="dh-set-freesuper"></div>
                        </div>
                    </div></div>
                </div>

                        <div class="dh-muted" style="margin-top:10px;padding:8px 12px;border-top:1px solid rgba(128,128,128,0.2);font-size:10px;line-height:1.5;opacity:0.7">
                            ${t("tool.riskNote")}
                        </div>
            </div>

            <div class="dh-tab-content" data-tab="settings">
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.auto")}
                        <small>${t("set.autoDesc")}</small>
                    </div>
                    <div class="dh-switch" id="dh-set-auto"></div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.badge")}
                        <small>${t("set.badgeDesc")}</small>
                    </div>
                    <div class="dh-switch" id="dh-set-badge"></div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.showAds")}
                        <small>${t("set.showAdsDesc")}</small>
                    </div>
                    <div class="dh-switch" id="dh-set-showads"></div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.startState")}
                        <small>${t("set.startStateDesc")}</small>
                    </div>
                    <div class="dh-select" id="dh-set-start" style="width:160px;flex:0 0 160px">
                        <span class="dh-select-text">${t("set.start.remember")}</span><span class="dh-select-arrow">▾</span>
                        <div class="dh-select-options">
                            <div class="dh-select-option" data-start="remember">${t("set.start.remember")}</div>
                            <div class="dh-select-option" data-start="closed">${t("set.start.closed")}</div>
                            <div class="dh-select-option" data-start="min">${t("set.start.min")}</div>
                            <div class="dh-select-option" data-start="open">${t("set.start.open")}</div>
                        </div>
                    </div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.theme")}
                    </div>
                    <div class="dh-select" id="dh-set-theme" style="width:160px;flex:0 0 160px">
                        <span class="dh-select-text">Win95</span><span class="dh-select-arrow">▾</span>
                        <div class="dh-select-options">
                            <div class="dh-select-option" data-theme="win95">Win95</div>
                            <div class="dh-select-option" data-theme="xp">WinXP</div>
                            <div class="dh-select-option" data-theme="vista">Vista</div>
                            <div class="dh-select-option" data-theme="win11">Win11</div>
                            <div class="dh-select-option locked" data-theme="m3l" data-premium="1">Material 3 Light</div>
                            <div class="dh-select-option locked" data-theme="m3d" data-premium="1">Material 3 Dark</div>
                            <div class="dh-select-option locked" data-theme="macos" data-premium="1">MacOS</div>
                            <div class="dh-select-option locked" data-theme="iosold" data-premium="1">iOS old</div>
                            <div class="dh-select-option locked" data-theme="glass" data-premium="1">iOS Liquid Glass</div>
                            <div class="dh-select-option locked" data-theme="dmd" data-premium="1">Die my Darling</div>
                        </div>
                    </div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        Язык / Language
                        <small>Interface language</small>
                    </div>
                    <div class="dh-select" id="dh-set-lang" style="width:160px;flex:0 0 160px">
                        <span class="dh-select-text">Русский</span><span class="dh-select-arrow">▾</span>
                        <div class="dh-select-options">
                            <div class="dh-select-option" data-lang="ru">Русский</div>
                            <div class="dh-select-option" data-lang="en">English</div>
                        </div>
                    </div>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.cache")}
                        <small>${t("set.cacheDesc")}</small>
                    </div>
                    <input class="dh-num-input" id="dh-set-cache" type="number" min="1" max="1440" />
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.delay")}
                        <small>${t("set.delayDesc")}</small>
                    </div>
                    <input class="dh-num-input" id="dh-set-delay" type="number" min="0" max="5000" step="50" />
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.inactive")}
                        <small>${t("set.inactiveDesc")}</small>
                    </div>
                    <input class="dh-num-input" id="dh-set-inactive" type="number" min="1" max="365" />
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.notify")}
                        <small>${t("set.notifyDesc")}</small>
                    </div>
                    <input class="dh-num-input" id="dh-set-notify" type="number" min="1" max="30" />
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.lbgap")}
                        <small>${t("set.lbgapDesc")}</small>
                    </div>
                    <input class="dh-num-input" id="dh-set-lbgap" type="number" min="1" max="60" />
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.version")}
                        <small id="dh-current-version">…</small>
                    </div>
                    <button class="dh-btn" id="dh-check-update" style="padding:5px 10px;font-size:11px">${t("set.checkUpdate")}</button>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.resetPos")}
                        <small>${t("set.resetPosDesc")}</small>
                    </div>
                    <button class="dh-btn" id="dh-reset-pos" style="padding:5px 10px;font-size:11px">${t("set.resetBtn")}</button>
                </div>
                <div class="dh-setting-row">
                    <div class="dh-setting-label">
                        ${t("set.clearCache")}
                        <small>${t("set.clearCacheDesc")}</small>
                    </div>
                    <button class="dh-btn dh-btn-danger" id="dh-clear-cache" style="padding:5px 10px;font-size:11px">${t("set.clearBtn")}</button>
                </div>
                <div class="dh-setting-row" style="border-bottom:none">
                    <div class="dh-setting-label">
                        ${t("set.data")}
                        <small>${t("set.dataDesc")}</small>
                    </div>
                    <div class="dh-row" style="gap:6px">
                        <button class="dh-btn" id="dh-export" style="padding:5px 10px;font-size:11px">${t("set.exportBtn")}</button>
                        <button class="dh-btn" id="dh-import" style="padding:5px 10px;font-size:11px">${t("set.importBtn")}</button>
                    </div>
                </div>
                <div class="dh-setting-row" style="border-bottom:none">
                    <div class="dh-setting-label">
                        ${t("set.cloud")}
                        <small id="dh-cloud-status">${t("set.cloudHint")}</small>
                    </div>
                    <div class="dh-row" style="gap:6px;flex-wrap:wrap">
                        <button class="dh-btn" id="dh-cloud-save" style="padding:5px 10px;font-size:11px" title="${t("set.needTg")}">${t("set.cloudSave")}</button>
                        <button class="dh-btn" id="dh-cloud-load" style="padding:5px 10px;font-size:11px" title="${t("set.needTg")}">${t("set.cloudLoad")}</button>
                        <button class="dh-btn" id="dh-cloud-delete" style="padding:5px 10px;font-size:11px" title="${t("set.needTg")}">${t("set.cloudDelete")}</button>
                    </div>
                </div>
            </div>
        </div>
        <div class="dh-footer">
            <a class="dh-donate-link" id="dh-donate-link" href="#" style="cursor:pointer">${t("ui.donate")}</a>
            <span style="opacity:0.4;margin:0 6px">·</span>
            <a class="dh-donate-link" id="dh-license-link" href="#" style="cursor:pointer">${t("ui.license")}</a>
        </div>
        <input type="file" id="dh-import-file" accept="application/json,.json" style="display:none" />
    `;
    shadow.appendChild(modal);

    els = {
      fab,
      badge,
      badgeIcon: badge.querySelector(".dh-badge-icon"),
      badgeText: badge.querySelector(".dh-badge-text"),
      badgeSub: badge.querySelector(".dh-badge-sub"),
      modal,
      titlebar: modal.querySelector("#dh-titlebar"),
      minBtn: modal.querySelector("#dh-min-btn"),
      closeBtn: modal.querySelector("#dh-close-btn"),
      aboutBtn: modal.querySelector("#dh-about-btn"),
      bugBtn: modal.querySelector("#dh-bug-btn"),
      resetPosBtn: modal.querySelector("#dh-reset-pos"),
      tabs: [...modal.querySelectorAll(".dh-tab[data-tab]")],
      tabContents: [...modal.querySelectorAll(".dh-tab-content")],
      status: modal.querySelector("#dh-status"),
      statusSub: modal.querySelector("#dh-status-sub"),
      userInput: modal.querySelector("#dh-user-input"),
      checkBtn: modal.querySelector("#dh-check-btn"),
      manualCard: modal.querySelector("#dh-manual-card"),
      manualStatus: modal.querySelector("#dh-manual-status"),
      manualSub: modal.querySelector("#dh-manual-sub"),
      meInfo: modal.querySelector("#dh-me-info"),
      recheckBtn: modal.querySelector("#dh-recheck-btn"),
      copyBtn: modal.querySelector("#dh-copy-btn"),
      setAuto: modal.querySelector("#dh-set-auto"),
      setBadge: modal.querySelector("#dh-set-badge"),
      setShowAds: modal.querySelector("#dh-set-showads"),
      setOpen: modal.querySelector("#dh-set-open"),
      setStart: modal.querySelector("#dh-set-start"),
      setStartText: modal.querySelector("#dh-set-start .dh-select-text"),
      setStartOpts: [...modal.querySelectorAll("#dh-set-start .dh-select-option")],
      setTheme: modal.querySelector("#dh-set-theme"),
      setThemeText: modal.querySelector("#dh-set-theme .dh-select-text"),
      setThemeOpts: [...modal.querySelectorAll("#dh-set-theme .dh-select-option")],
      setLang: modal.querySelector("#dh-set-lang"),
      setLangText: modal.querySelector("#dh-set-lang .dh-select-text"),
      setLangOpts: [...modal.querySelectorAll("#dh-set-lang .dh-select-option")],
      setHearts: modal.querySelector("#dh-set-hearts"),
      heartsStatus: modal.querySelector("#dh-hearts-status"),
      setShort: modal.querySelector("#dh-set-short"),
      setSolver: modal.querySelector("#dh-set-solver"),
      setStories: modal.querySelector("#dh-set-stories"),
      setFreeSuper: modal.querySelector("#dh-set-freesuper"),
      privacyToggle: modal.querySelector("#dh-privacy-toggle"),
      privacyBody: modal.querySelector("#dh-privacy-body"),
      privacyList: modal.querySelector("#dh-privacy-list"),
      solveNow: modal.querySelector("#dh-solve-now"),
      apCount: modal.querySelector("#dh-ap-count"),
      apStart: modal.querySelector("#dh-ap-start"),
      apStop: modal.querySelector("#dh-ap-stop"),
      apStatus: modal.querySelector("#dh-ap-status"),
      lessonStatus: modal.querySelector("#dh-lesson-status"),
      setXpBoost: modal.querySelector("#dh-set-xpboost"),
      xpBoost15: modal.querySelector("#dh-xpboost-15"),
      xpBoost60: modal.querySelector("#dh-xpboost-60"),
      setStreakSaver: modal.querySelector("#dh-set-streaksaver"),
      xpAmount: modal.querySelector("#dh-xp-amount"),
      xpToggle: modal.querySelector("#dh-xp-toggle"),
      xpStatus: modal.querySelector("#dh-xp-status"),
      accs: [...modal.querySelectorAll("[data-acc]")],
      questDaily: modal.querySelector("#dh-quest-daily"),
      questLoad: modal.querySelector("#dh-quest-load"),
      questClaimAll: modal.querySelector("#dh-quest-claim-all"),
      questStatus: modal.querySelector("#dh-quest-status"),
      setAutoDaily: modal.querySelector("#dh-set-autodaily"),
      questList: modal.querySelector("#dh-quest-list"),
      gemsOnce: modal.querySelector("#dh-gems-once"),
      gemsFarm: modal.querySelector("#dh-gems-farm"),
      gemsFarmFast: modal.querySelector("#dh-gems-farm-fast"),
      gemsStop: modal.querySelector("#dh-gems-stop"),
      gemsStatus: modal.querySelector("#dh-gems-status"),
      streakDays: modal.querySelector("#dh-streak-days"),
      streakRun: modal.querySelector("#dh-streak-run"),
      streakStop: modal.querySelector("#dh-streak-stop"),
      streakStatus: modal.querySelector("#dh-streak-status"),
      lbLoad: modal.querySelector("#dh-lb-load"),
      lbJoin: modal.querySelector("#dh-lb-join"),
      lbAddAll: modal.querySelector("#dh-lb-addall"),
      lbStatus: modal.querySelector("#dh-lb-status"),
      lbList: modal.querySelector("#dh-lb-list"),
      lbTarget: modal.querySelector("#dh-lb-target"),
      lbFarm: modal.querySelector("#dh-lb-farm"),
      lbStop: modal.querySelector("#dh-lb-stop"),
      friendsSearch: modal.querySelector("#dh-friends-search"),
      friendsLoad: modal.querySelector("#dh-friends-load"),
      friendsStatus: modal.querySelector("#dh-friends-status"),
      friendsList: modal.querySelector("#dh-friends-list"),
      friendFilters: [...modal.querySelectorAll("[data-friend-filter]")],
      activitySort: modal.querySelector("#dh-activity-sort"),
      activitySortText: modal.querySelector("#dh-activity-sort .dh-select-text"),
      activitySortOpts: [...modal.querySelectorAll("#dh-activity-sort .dh-select-option")],
      friendsFiltersWrap: modal.querySelector("#dh-friends-filters"),
      unfollowAll: modal.querySelector("#dh-unfollow-all"),
      nobodyTools: modal.querySelector("#dh-nobody-tools"),
      allTools: modal.querySelector("#dh-all-tools"),
      unfollowAnyone: modal.querySelector("#dh-unfollow-anyone"),
      historyOpen: modal.querySelector("#dh-history-open"),
      historyBack: modal.querySelector("#dh-history-back"),
      historyList: modal.querySelector("#dh-history-list"),
      changesOpen: modal.querySelector("#dh-changes-open"),
      changesList: modal.querySelector("#dh-changes-list"),
      changesBadge: modal.querySelector("#dh-changes-badge"),
      setCache: modal.querySelector("#dh-set-cache"),
      setDelay: modal.querySelector("#dh-set-delay"),
      setNotify: modal.querySelector("#dh-set-notify"),
      setLbGap: modal.querySelector("#dh-set-lbgap"),
      setInactive: modal.querySelector("#dh-set-inactive"),
      scanActivity: modal.querySelector("#dh-scan-activity"),
      scanStop: modal.querySelector("#dh-scan-stop"),
      inactiveTools: modal.querySelector("#dh-inactive-tools"),
      inactiveMass: modal.querySelector("#dh-inactive-mass"),
      unfollowInactive: modal.querySelector("#dh-unfollow-inactive"),
      blockInactive: modal.querySelector("#dh-block-inactive"),
      excludeOpen: modal.querySelector("#dh-exclude-open"),
      excludeList: modal.querySelector("#dh-exclude-list"),
      excludeBadge: modal.querySelector("#dh-exclude-badge"),
      blocksOpen: modal.querySelector("#dh-blocks-open"),
      tagsOpen: modal.querySelector("#dh-tags-open"),
      tagsList: modal.querySelector("#dh-tags-list"),
      tagsBadge: modal.querySelector("#dh-tags-badge"),
      tagsBack: modal.querySelector("#dh-tags-back"),
      tagsUser: modal.querySelector("#dh-tags-user"),
      tagsForm: modal.querySelector("#dh-tags-form"),
      tagLabel: modal.querySelector("#dh-tag-label"),
      tagColor: modal.querySelector("#dh-tag-color"),
      tagNote: modal.querySelector("#dh-tag-note"),
      tagSave: modal.querySelector("#dh-tag-save"),
      blocksList: modal.querySelector("#dh-blocks-list"),
      blocksBadge: modal.querySelector("#dh-blocks-badge"),
      clearCache: modal.querySelector("#dh-clear-cache"),
      refreshPage: modal.querySelector("#dh-refresh-page"),
      exportBtn: modal.querySelector("#dh-export"),
      importBtn: modal.querySelector("#dh-import"),
      importFile: modal.querySelector("#dh-import-file"),
      cloudSave: modal.querySelector("#dh-cloud-save"),
      cloudLoad: modal.querySelector("#dh-cloud-load"),
      cloudDelete: modal.querySelector("#dh-cloud-delete"),
      cloudStatus: modal.querySelector("#dh-cloud-status"),
      licenseLink: modal.querySelector("#dh-license-link"),
      donateLink: modal.querySelector("#dh-donate-link"),
      statsToggle: modal.querySelector("#dh-stats-toggle"),
      statsBody: modal.querySelector("#dh-stats-body"),
      dashToggle: modal.querySelector("#dh-dash-toggle"),
      dashBody: modal.querySelector("#dh-dash-body"),
      accToggle: modal.querySelector("#dh-acc-toggle"),
      accListWrap: modal.querySelector("#dh-acc-list-wrap"),
      statToday: modal.querySelector("#dh-stat-today"),
      statWeek: modal.querySelector("#dh-stat-week"),
      statStreak: modal.querySelector("#dh-stat-streak"),
      statChart: modal.querySelector("#dh-stat-chart"),
      updateBanner: modal.querySelector("#dh-update-banner"),
      updateText: modal.querySelector("#dh-update-text"),
      updateBtn: modal.querySelector("#dh-update-btn"),
      checkUpdateBtn: modal.querySelector("#dh-check-update"),
      currentVersion: modal.querySelector("#dh-current-version"),
      versionChip: modal.querySelector("#dh-version-chip"),
    };

    bindEvents();
    applyTheme();
    initDrag();
    initFabDrag();
    applyWinPos();
    applyFabPos();
    uiReady = true;
    // при resize окна/открытии devtools — подтягиваем элементы в экран
    window.addEventListener("resize", () => {
      if (els.modal && els.modal.classList.contains("open")) applyWinPos();
      applyFabPos();
    });
    initUpdateCheck();
    updateCloudBlock();
  }

  // ========== Theme ==========
  function applyTheme() {
    try {
      if (!els || !els.modal) return;
    } catch { return; }
    const theme = DATA.settings.theme || "win95";
    els.modal.classList.remove(
      "dh-theme-xp", "dh-theme-vista", "dh-theme-win95",
      "dh-theme-macos", "dh-theme-iosold", "dh-theme-dmd",
      "dh-theme-win11", "dh-theme-m3l", "dh-theme-m3d", "dh-theme-glass",
    );
    els.modal.classList.add("dh-theme-" + theme);
    // уведомления тоже под тему
    const nbox = shadow.querySelector(".dh-notifs");
    if (nbox) {
      nbox.className = "dh-notifs dh-theme-" + theme;
    }
    if (els.setThemeText) {
      const labels = { xp: "WinXP", vista: "Vista", win95: "Win95", macos: "MacOS", iosold: "iOS old", dmd: "Die my Darling", win11: "Win11", m3l: "Material 3 Light", m3d: "Material 3 Dark", glass: "iOS Liquid Glass" };
      els.setThemeText.textContent = labels[theme] || "Win95";
    }
    if (els.setThemeOpts && els.setThemeOpts.length) {
      els.setThemeOpts.forEach((o) => {
        o.classList.toggle("active", o.dataset.theme === theme);
      });
    }
  }

  // ========== Защита сердец ==========
  // Страница Duolingo шлёт запрос на списание сердца при ошибке.
  // Хук ставится в page-context (не в sandbox), чтобы перехватить fetch/XHR React'а.
  const HEARTS_LS_KEY = "dh_protect_hearts";

  function syncHeartsFlag() {
    const on = !!DATA.settings.protectHearts;
    try {
      localStorage.setItem(HEARTS_LS_KEY, on ? "true" : "false");
    } catch {}
    if (els.setHearts) els.setHearts.classList.toggle("on", on);
    if (els.heartsStatus) {
      els.heartsStatus.textContent = on
        ? t("tg.heartsOn")
        : t("tg.heartsOff");
    }
  }

  // ========== Уроки: shortener + aut solver ==========
  // ⚠️ Читы, на свой страх и риск.
  const LESSON_LS_SHORT = "dh_lesson_short";
  const LESSON_LS_SOLVER = "dh_lesson_solver";
  const STORIES_LS_SHORT = "dh_stories_short";
  const FREE_SUPER_LS = "dh_free_super";

  function syncLessonFlags() {
    const shortOn = !!DATA.settings.lessonShortener;
    const solveOn = !!DATA.settings.autoSolver;
    const storiesOn = !!DATA.settings.storiesShortener;
    try {
      localStorage.setItem(LESSON_LS_SHORT, shortOn ? "true" : "false");
      localStorage.setItem(LESSON_LS_SOLVER, solveOn ? "true" : "false");
      localStorage.setItem(STORIES_LS_SHORT, storiesOn ? "true" : "false");
    } catch {}
    if (els.setShort) els.setShort.classList.toggle("on", shortOn);
    if (els.setSolver) els.setSolver.classList.toggle("on", solveOn);
    if (els.setStories) els.setStories.classList.toggle("on", storiesOn);
    if (els.lessonStatus) {
      els.lessonStatus.textContent = t("lesson.state", {
        a: shortOn ? t("lesson.onWord") : t("lesson.offWord"),
        b: solveOn ? t("lesson.onWord") : t("lesson.offWord"),
        c: storiesOn ? t("lesson.onWord") : t("lesson.offWord"),
      });
    }
  }

  function setLessonStatus(t) {
    if (els.lessonStatus) els.lessonStatus.textContent = t;
  }

  function installLessonTools() {
    if (document.getElementById("dh-lesson-hook")) return;
    const s = document.createElement("script");
    s.id = "dh-lesson-hook";
    s.textContent = `(function() {
      if (window.__dhLessonHooked) return;
      window.__dhLessonHooked = true;

      var SHORT_KEY = ${JSON.stringify(LESSON_LS_SHORT)};
      var SOLVER_KEY = ${JSON.stringify(LESSON_LS_SOLVER)};
      var STORIES_KEY = ${JSON.stringify(STORIES_LS_SHORT)};
      var SUPER_KEY = ${JSON.stringify(FREE_SUPER_LS)};

      function flag(k) {
        try { return localStorage.getItem(k) === 'true'; } catch (e) { return false; }
      }

      // ===== Lesson Shortener: подмена challenges в POST /sessions =====
      function trivialChallenge(n) {
        return {
          type: 'assist',
          id: 'dh_short',
          prompt: 'Lesson Shortener',
          correctIndex: 0,
          choices: ['OK'],
          options: [{ text: 'OK' }],
          newWords: [],
          progressUpdates: [],
          canBeSkipped: true,
          metadata: { type: 'assist', specific_type: 'assist' }
        };
      }
      function shortenLessonData(data) {
        try {
          var n = (data && data.type && data.type.indexOf('LEGENDARY') === 0) ? 2 : 1;
          data.challenges = Array.from({ length: n }, function(_, i) { return trivialChallenge(i); });
          if (data.adaptiveChallenges) data.adaptiveChallenges = [];
          if (data.adaptiveInterleavedChallenges) {
            data.adaptiveInterleavedChallenges = { challenges: [], speakOrListenReplacementIndices: [] };
          }
        } catch (e) {}
        return data;
      }

      var origFetch = window.fetch;
      window.fetch = function(resource, options) {
        var url = resource instanceof Request ? resource.url : String(resource || '');
        var method = options && options.method ? options.method : (resource instanceof Request ? resource.method : 'GET');
        method = String(method || 'GET').toUpperCase();
        var isSessionCreate =
          method === 'POST' &&
          (url.indexOf('/2023-05-23/sessions') !== -1 || url.indexOf('/2017-06-30/sessions') !== -1);

        if (isSessionCreate && flag(SHORT_KEY)) {
          return origFetch.apply(this, arguments).then(function(res) {
            return res.clone().json().then(function(data) {
              return new Response(JSON.stringify(shortenLessonData(data)), {
                status: res.status,
                statusText: res.statusText,
                headers: { 'content-type': 'application/json' }
              });
            }).catch(function() { return res; });
          });
        }

        // ===== Stories Shortener: оставляем только HEADER =====
        var isStoryGet =
          method === 'GET' &&
          url.indexOf('stories.duolingo.com/api2/stories/') !== -1;

        if (isStoryGet && flag(STORIES_KEY)) {
          return origFetch.apply(this, arguments).then(function(res) {
            return res.clone().json().then(function(data) {
              if (data && Array.isArray(data.elements)) {
                data.elements = data.elements.filter(function(el) {
                  return el.type === 'HEADER';
                });
              }
              return new Response(JSON.stringify(data), {
                status: res.status,
                statusText: res.statusText,
                headers: { 'content-type': 'application/json' }
              });
            }).catch(function() { return res; });
          });
        }

        // ===== Free Super: подмена GET /users =====
        var isUserGet =
          method === 'GET' &&
          /\\/\\d{4}-\\d{2}-\\d{2}\\/users\\/.+/.test(url) &&
          url.indexOf('/shop-items') === -1;

        if (isUserGet && flag(SUPER_KEY)) {
          return origFetch.apply(this, arguments).then(function(res) {
            return res.clone().text().then(function(text) {
              try {
                var d = JSON.parse(text);
                d.hasPlus = true;
                if (!d.trackingProperties || typeof d.trackingProperties !== 'object') d.trackingProperties = {};
                d.trackingProperties.has_item_gold_subscription = true;
                d.shopItems = Object.assign({}, d.shopItems, {
                  gold_subscription: {
                    itemName: 'gold_subscription',
                    subscriptionInfo: {
                      vendor: 'STRIPE',
                      renewing: true,
                      isFamilyPlan: true,
                      expectedExpiration: 9999999999000
                    }
                  }
                });
                return new Response(JSON.stringify(d), {
                  status: res.status,
                  statusText: res.statusText,
                  headers: { 'content-type': 'application/json' }
                });
              } catch (e) { return res; }
            }).catch(function() { return res; });
          });
        }

        return origFetch.apply(this, arguments);
      };
      window.fetch.__dhLesson = true;

      // ===== Auto Solver (полный) =====
      function delay(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
      function safeWait(ms) { return ms + Math.floor(Math.random() * 120); }

      function findReactProps(dom) {
        if (!dom) return null;
        var keys = Object.keys(dom);
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          if (key.indexOf('__reactFiber$') === 0 || key.indexOf('__reactInternalInstance$') === 0) {
            var fiber = dom[key];
            var hops = 0;
            while (fiber && hops < 100) {
              var props = fiber.memoizedProps || fiber.pendingProps;
              if (props && props.currentChallenge) return props.currentChallenge;
              fiber = fiber.return;
              hops++;
            }
          }
        }
        return null;
      }

      function findChallengeRoot() {
        return document.querySelector('[data-test="challenge"]') ||
          document.querySelector('._3yE3H') ||
          document.querySelector('[class*="challenge"]') ||
          document.querySelector('main');
      }

      function getSol() {
        return findReactProps(findChallengeRoot()) || window.sol;
      }

      function setInputValue(el, value) {
        if (!el) return false;
        try {
          var isTa = el.tagName === 'TEXTAREA';
          var proto = isTa ? window.HTMLTextAreaElement : window.HTMLInputElement;
          var setter = Object.getOwnPropertyDescriptor(proto.prototype, 'value').set;
          setter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        } catch (e) {
          el.value = value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
      }

      function typeCE(el, value) {
        try {
          var setter = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent').set;
          setter.call(el, value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (e) {
          if (el) { el.textContent = value; el.dispatchEvent(new Event('input', { bubbles: true })); }
        }
      }

      function clickBySolText(text) {
        if (text == null) return false;
        var t = String(text).trim().toLowerCase();
        var nodes = document.querySelectorAll('[data-test="challenge-choice"], [data-test*="challenge-tap-token"], [role="button"], button, span');
        for (var i = 0; i < nodes.length; i++) {
          var v = (nodes[i].textContent || '').trim().toLowerCase();
          if (v === t) { nodes[i].click(); return true; }
        }
        return false;
      }

      function clickNext() {
        var inStory = location.hostname.indexOf('stories.duolingo.com') !== -1 ||
          location.pathname.indexOf('/stories') !== -1 ||
          !!document.querySelector('[data-test="stories-choice"]') ||
          !!document.querySelector('[data-test="story-start"]') ||
          !!document.querySelector('[data-test="stories-player-continue"]') ||
          !!document.querySelector('[data-test="stories-player-done"]');
        if (inStory) {
          try {
            var node = document.getElementsByClassName('_2neC7')[0];
            if (node) {
              var keys = Object.keys(node);
              for (var i = 0; i < keys.length; i++) {
                if (keys[i].indexOf('__reactFiber$') === 0) {
                  var fn = node[keys[i]] && node[keys[i]].return && node[keys[i]].return.memoizedProps && node[keys[i]].return.memoizedProps.continueStory;
                  if (typeof fn === 'function') { fn(); return; }
                }
              }
            }
          } catch (e) {}
        }
        var next = document.querySelector('[data-test="player-next"]') ||
          document.querySelector('[data-test="stories-player-continue"]') ||
          document.querySelector('[data-test="stories-player-done"]');
        if (!next) return;
        var disabled = next.getAttribute('aria-disabled') === 'true' || next.disabled;
        if (!disabled) next.click();
      }

      function determineType(sol) {
        try {
          var t = sol && sol.type;
          if (!t) return null;
          if (t === 'speak' || t === 'listenSpeak') return 'Speak';
          if (t === 'listenMatch') return 'ListenMatch';

          var isStory = location.hostname.indexOf('stories.duolingo.com') !== -1 ||
            location.pathname.indexOf('/stories') !== -1 ||
            !!document.querySelector('[data-test="stories-choice"]') ||
            !!document.querySelector('[data-test="story-start"]');
          var tl = String(t).toLowerCase();
          if (isStory || tl === 'arrange' || tl === 'multiple-choice' || tl === 'multiple_choice' ||
              tl === 'point-to-phrase' || tl === 'point_to_phrase' || tl === 'gap-fill' || tl === 'gap_fill') {
            if (tl === 'arrange') return 'StoryArrange';
            if (tl === 'multiple-choice' || tl === 'multiple_choice' || tl === 'select-phrases') return 'StoryMulti';
            if (tl === 'point-to-phrase' || tl === 'point_to_phrase') return 'StoryPoint';
            if (tl === 'gap-fill' || tl === 'gap_fill') return 'StoryGap';
            if (tl === 'match') return 'Pairs';
          }

          if (t === 'typeCloze') return 'TypeCloze';
          if (t === 'typeClozeTable') return 'TypeClozeTable';
          if (t === 'tapClozeTable') return 'TapClozeTable';
          if (t === 'typeCompleteTable') return 'TypeCompleteTable';
          if (t === 'tapCompleteTable') return 'TapCompleteTable';
          if (t === 'patternTapComplete') return 'PatternTap';
          if (t === 'syllableTap') return 'SyllableTap';
          if (t === 'syllableListenTap') return 'SyllableTap';
          if (t === 'listenTap') return 'ListenTap';
          if (t === 'listen') return 'ListenType';
          if (t === 'translate') return 'Translate';
          if (t === 'completeReverseTranslation') return 'CompleteReverse';
          if (t === 'judge') return 'Judge';
          if (t === 'dialogue' || t === 'characterIntro' || t === 'selectTranscription') return 'Dialogue';
          if (t === 'characterMatch' || t === 'match') return 'Pairs';
          if (t === 'select' || t === 'characterSelect' || t === 'form' ||
              t === 'readComprehension' || t === 'listenComprehension' || t === 'selectPronunciation') {
            return 'SelectCard';
          }
          if (t === 'orderTapComplete') return 'OrderTap';
          if (t === 'assist' || t === 'characterSelect') return 'Choice';
          if (document.querySelectorAll('[data-test*="challenge-partialReverseTranslate"]').length) return 'PartialReverse';
          if (document.querySelectorAll('[data-test="challenge challenge-characterWrite"]').length) return 'CharWrite';
          if (document.querySelectorAll('[data-test*="challenge-name"]').length &&
              document.querySelectorAll('[data-test="challenge-choice"]').length) return 'Name';
          if (document.querySelectorAll('[data-test="challenge-choice"]').length) {
            if (document.querySelectorAll('[data-test="challenge-text-input"]').length) return 'ChoiceInput';
            return 'Choice';
          }
          if (document.querySelectorAll('[data-test*="challenge-tap-token"]').length) {
            if (sol.pairs) return 'Pairs';
            if (sol.correctTokens) return 'TokensRun';
            if (sol.correctIndices) return 'IndicesRun';
          }
          if (document.querySelectorAll('[data-test="challenge-tap-token-text"]').length) return 'FillGap';
          if (document.querySelector('textarea[data-test="challenge-translate-input"]')) return 'Translate';
          if (document.querySelectorAll('[data-test="challenge-text-input"]').length) return 'TextInput';
          if (document.querySelector('[data-test="daily-quest-progress-slide"]') ||
              document.querySelector('[data-test="streak-slide"]') ||
              document.querySelector('[data-test="leaderboard-slide"]')) return 'Slide';
          return null;
        } catch (e) { return null; }
      }

      async function handleType(type, sol) {
        var ch = sol || {};
        switch (type) {
          case 'Slide':
            clickNext();
            return;

          case 'Choice':
          case 'SelectCard':
          case 'Judge':
          case 'Dialogue': {
            if (typeof ch.correctIndex === 'number') {
              var btns = document.querySelectorAll('[data-test="challenge-choice"]');
              if (btns[ch.correctIndex]) { btns[ch.correctIndex].click(); return; }
              if (ch.choices && ch.choices[ch.correctIndex] != null) clickBySolText(ch.choices[ch.correctIndex]);
            }
            if (ch.correctSolutions && ch.correctSolutions[0]) clickBySolText(ch.correctSolutions[0]);
            return;
          }

          case 'Name': {
            if (ch.articles && ch.correctSolutions && ch.correctSolutions[0]) {
              var solStr = ch.correctSolutions[0];
              var art = ch.articles.find(function(a) { return solStr.indexOf(a) === 0; });
              if (art !== undefined) {
                var idx = ch.articles.indexOf(art);
                var rest = solStr.substring(art.length).trim();
                var el = document.querySelector('[data-test="challenge-choice"]:nth-child(' + (idx + 1) + ')');
                if (el) el.click();
                var input = document.querySelector('[data-test="challenge-text-input"]');
                if (input) setInputValue(input, rest);
              }
            }
            return;
          }

          case 'ChoiceInput': {
            if (typeof ch.correctIndex === 'number') {
              var cb = document.querySelectorAll('[data-test="challenge-choice"]');
              if (cb[ch.correctIndex]) cb[ch.correctIndex].click();
            }
            if (ch.correctSolutions && ch.correctSolutions[0]) {
              var ti = document.querySelector('[data-test="challenge-text-input"]');
              if (ti) setInputValue(ti, ch.correctSolutions[0]);
            }
            return;
          }

          case 'Translate':
          case 'ListenType':
          case 'TextInput': {
            var answer = (ch.correctSolutions && ch.correctSolutions[0]) || ch.prompt || '';
            var ta = document.querySelector('textarea[data-test="challenge-translate-input"]') ||
              document.querySelector('[data-test="challenge-translate-input"]') ||
              document.querySelector('textarea') ||
              document.querySelector('[data-test="challenge-text-input"]') ||
              document.querySelector('input[type="text"]');
            if (ta) setInputValue(ta, answer);
            else clickBySolText(answer);
            return;
          }

          case 'CompleteReverse': {
            if (ch.correctSolutions && ch.correctSolutions[0]) {
              var ce = document.querySelector('[contenteditable="true"]');
              if (ce) typeCE(ce, ch.correctSolutions[0]);
              else {
                var inp = document.querySelector('[data-test="challenge-text-input"]') || document.querySelector('textarea');
                if (inp) setInputValue(inp, ch.correctSolutions[0]);
              }
            }
            return;
          }

          case 'PartialReverse': {
            var ce2 = document.querySelector('[contenteditable="true"]');
            var text = '';
            if (ch.displayTokens) {
              text = ch.displayTokens.filter(function(t) { return t.isBlank; }).map(function(t) { return t.text; }).join('').trim();
            }
            if (!text && ch.correctSolutions) text = ch.correctSolutions[0];
            if (ce2) typeCE(ce2, text);
            return;
          }

          case 'Pairs': {
            var buttons = document.querySelectorAll('[data-test*="challenge-tap-token"]:not(span)');
            var texts = document.querySelectorAll('[data-test="challenge-tap-token-text"]');
            if (!buttons.length) return;
            var pairs = ch.pairs || [];
            for (var p = 0; p < pairs.length; p++) {
              var pair = pairs[p];
              for (var i = 0; i < buttons.length; i++) {
                if (buttons[i].disabled) continue;
                var txt = (texts[i] ? texts[i].innerText : buttons[i].textContent || '').toLowerCase().trim();
                var ok = txt === String(pair.transliteration || '').toLowerCase().trim() ||
                  txt === String(pair.character || '').toLowerCase().trim() ||
                  txt === String(pair.learningToken || '').toLowerCase().trim() ||
                  txt === String(pair.fromToken || '').toLowerCase().trim() ||
                  txt === String(pair[0] || '').toLowerCase().trim() ||
                  txt === String(pair[1] || '').toLowerCase().trim() ||
                  txt === String(pair.from || '').toLowerCase().trim() ||
                  txt === String(pair.to || '').toLowerCase().trim();
                if (ok) {
                  buttons[i].click();
                  await delay(safeWait(40));
                  break;
                }
              }
            }
            return;
          }

          case 'TokensRun': {
            var all = document.querySelectorAll('[data-test$="challenge-tap-token"]');
            var used = [];
            var toClick = [];
            var cts = ch.correctTokens || [];
            for (var c = 0; c < cts.length; c++) {
              var token = cts[c];
              var matches = Array.prototype.filter.call(all, function(el) {
                return el.textContent.trim() === String(token).trim();
              });
              if (matches.length) {
                var n = used.filter(function(u) { return u.textContent.trim() === String(token).trim(); }).length;
                var el2 = matches[n] || matches[0];
                if (!el2.disabled) { toClick.push(el2); used.push(el2); }
              }
            }
            for (var k = 0; k < toClick.length; k++) {
              toClick[k].click();
              await delay(safeWait(35));
            }
            return;
          }

          case 'IndicesRun': {
            if (!ch.correctIndices) return;
            var bank = document.querySelector('div[data-test="word-bank"]') || document.querySelector('.eSgkc');
            if (!bank) return;
            var bb = Array.prototype.slice.call(bank.querySelectorAll('button[data-test*="challenge-tap-token"]:not(span)'));
            for (var ii = 0; ii < ch.correctIndices.length; ii++) {
              var ix = ch.correctIndices[ii];
              if (ix >= 0 && ix < bb.length && !bb[ix].disabled) {
                bb[ix].click();
                await delay(safeWait(35));
              }
            }
            return;
          }

          case 'OrderTap': {
            var blanks = (ch.displayTokens || []).filter(function(t) { return t.isBlank; });
            if (!blanks.length) return;
            var choicesData = ch.choices || [];
            var usedIdx = {};
            for (var b = 0; b < blanks.length; b++) {
              var want = blanks[b].text;
              for (var ci = 0; ci < choicesData.length; ci++) {
                if (usedIdx[ci]) continue;
                var ct = typeof choicesData[ci] === 'object' ? choicesData[ci].text : choicesData[ci];
                if (String(ct).trim() === String(want).trim()) {
                  usedIdx[ci] = true;
                  clickBySolText(want);
                  await delay(safeWait(35));
                  break;
                }
              }
            }
            return;
          }

          case 'TapCompleteTable':
          case 'TypeCompleteTable':
          case 'TapClozeTable':
          case 'TypeClozeTable': {
            var rows = (ch.displayTableTokens || []).slice(1);
            var trs = document.querySelectorAll('tbody tr');
            var wordBank = document.querySelector('div[data-test="word-bank"]');
            var wbBtns = wordBank ? wordBank.querySelectorAll('button[data-test*="challenge-tap-token"]') : [];
            var usedWb = {};
            for (var r = 0; r < rows.length && r < trs.length; r++) {
              var cell = rows[r][1] || [];
              var blankTok = cell.find ? cell.find(function(t) { return t.isBlank; }) : null;
              if (!blankTok) continue;
              var answerText = blankTok.text;
              if (type === 'TypeCompleteTable' || type === 'TypeClozeTable') {
                var tin = trs[r].querySelector('input, textarea');
                if (tin) { setInputValue(tin, answerText); continue; }
              }
              var clicked = false;
              var rowBtns = trs[r].querySelectorAll('button[data-test*="challenge-tap-token"]');
              for (var rb = 0; rb < rowBtns.length; rb++) {
                var te = rowBtns[rb].querySelector('[data-test="challenge-tap-token-text"]');
                if (te && te.innerText.trim() === answerText && !rowBtns[rb].disabled) {
                  rowBtns[rb].click(); clicked = true;
                  await delay(safeWait(35));
                  break;
                }
              }
              if (!clicked && wbBtns.length) {
                for (var w = 0; w < wbBtns.length; w++) {
                  if (usedWb[w]) continue;
                  var te2 = wbBtns[w].querySelector('[data-test="challenge-tap-token-text"]');
                  if (te2 && te2.innerText.trim() === answerText && !wbBtns[w].disabled) {
                    wbBtns[w].click(); usedWb[w] = true;
                    await delay(safeWait(35));
                    break;
                  }
                }
              }
            }
            return;
          }

          case 'TypeCloze': {
            if (ch.correctSolutions && ch.correctSolutions[0]) {
              var tin2 = document.querySelector('[data-test="challenge-text-input"]') || document.querySelector('input[type="text"]') || document.querySelector('textarea');
              if (tin2) setInputValue(tin2, ch.correctSolutions[0]);
            }
            return;
          }

          case 'PatternTap':
          case 'SyllableTap':
          case 'ListenTap':
          case 'FillGap': {
            if (ch.correctTokens && ch.correctTokens.length) {
              for (var s = 0; s < ch.correctTokens.length; s++) clickBySolText(ch.correctTokens[s]);
              return;
            }
            if (ch.displayTokens) {
              var isb = ch.displayTokens.filter(function(t) { return t.isBlank; });
              for (var d = 0; d < isb.length; d++) clickBySolText(isb[d].text);
            }
            return;
          }

          case 'StoryArrange': {
            if (ch.phraseOrder) {
              var chs = document.querySelectorAll('[data-test="stories-choice"], [data-test="challenge-choice"]');
              for (var ph = 0; ph < ch.phraseOrder.length; ph++) {
                if (chs[ch.phraseOrder[ph]]) chs[ch.phraseOrder[ph]].click();
              }
            }
            return;
          }

          case 'StoryMulti':
          case 'StoryPoint':
          case 'StoryGap': {
            if (typeof ch.correctAnswerIndex === 'number') {
              var sc = document.querySelectorAll('[data-test="stories-choice"], [data-test="challenge-choice"]');
              if (sc[ch.correctAnswerIndex]) sc[ch.correctAnswerIndex].click();
            } else if (ch.correctSolutions && ch.correctSolutions[0]) {
              clickBySolText(ch.correctSolutions[0]);
            } else if (typeof ch.correctIndex === 'number') {
              var sc2 = document.querySelectorAll('[data-test="challenge-choice"]');
              if (sc2[ch.correctIndex]) sc2[ch.correctIndex].click();
            }
            return;
          }

          case 'CharWrite': {
            clickNext();
            return;
          }

          case 'Speak':
          case 'ListenMatch': {
            // пропускаем голосовые
            clickNext();
            return;
          }
        }
      }

      async function solveOnce(force) {
        if (!flag(SOLVER_KEY) && !force) return false;

        // пропуск модалок / слайдов
        var skips = [
          '[data-test="practice-hub-ad-no-thanks-button"]',
          '[data-test="plus-no-thanks"]',
          '[data-test="story-start"]',
          '[data-test="player-next"]'
        ];
        for (var si = 0; si < skips.length; si++) {
          var sk = document.querySelector(skips[si]);
          if (sk && skips[si] !== '[data-test="player-next"]') sk.click();
        }

        var root = findChallengeRoot();
        if (!root) {
          clickNext();
          return false;
        }
        window.sol = findReactProps(root);
        if (!window.sol) {
          clickNext();
          return false;
        }
        var type = determineType(window.sol);
        if (!type) {
          clickNext();
          return false;
        }
        try {
          await handleType(type, window.sol);
          // после выбора ответа — «Проверить», затем «Далее»
          await new Promise(function(r) { setTimeout(r, 350); });
          clickNext(); // «Проверить»
          await new Promise(function(r) { setTimeout(r, 550); });
          clickNext(); // «Далее»
          return true;
        } catch (e) {
          return false;
        }
      }

      window.__dhSolveOnce = function(force) {
        return solveOnce(!!force);
      };

      setInterval(function() {
        if (!flag(SOLVER_KEY)) return;
        var p = location.pathname;
        if (p.indexOf('/lesson') !== 0 && p.indexOf('/practice') !== 0 && p.indexOf('/stories') !== 0) return;
        solveOnce(false);
      }, 650);

      document.addEventListener('dh-solve-now', function() {
        try { window.__dhSolveOnce(true); } catch (e) {}
      });
    })();`;
    (document.documentElement || document.body).appendChild(s);
    s.remove();
    syncLessonFlags();
  }

  function solveNow() {
    // вызов в page-context
    try {
      const s = document.createElement("script");
      s.textContent = "try { window.__dhSolveOnce && window.__dhSolveOnce(true); } catch(e){}";
      document.documentElement.appendChild(s);
      s.remove();
    } catch {}
    // и напрямую, если видим page window
    try {
      if (typeof unsafeWindow !== "undefined" && unsafeWindow.__dhSolveOnce) {
        unsafeWindow.__dhSolveOnce(true);
      }
    } catch {}
    setLessonStatus(t("lesson.solveSent"));
    showToast(t("lesson.solveTry"));
  }

  // ========== Автопрактика ==========
  const AP_KEY = "dh_autopractice";

  function apState() {
    try {
      return JSON.parse(sessionStorage.getItem(AP_KEY) || "null");
    } catch {
      return null;
    }
  }

  function apSave(s) {
    try {
      if (s) sessionStorage.setItem(AP_KEY, JSON.stringify(s));
      else sessionStorage.removeItem(AP_KEY);
    } catch {}
  }

  function setApRunning(running) {
    if (els.apStart) els.apStart.disabled = running;
    if (els.apStop) els.apStop.disabled = !running;
    // блокируем тумблеры уроков
    const toggles = [els.setShort, els.setSolver, els.setStories];
    for (const t of toggles) {
      if (!t) continue;
      t.style.opacity = running ? "0.5" : "";
      t.style.pointerEvents = running ? "none" : "";
    }
  }

  function setApStatus(t) {
    if (els.apStatus) els.apStatus.textContent = t;
  }

  function startAutoPractice(count) {
    const st = apState();
    if (st && st.active) {
      showToast(t("ap.running"));
      return;
    }
    const prevShort = !!DATA.settings.lessonShortener;
    const prevSolver = !!DATA.settings.autoSolver;
    // включаем короткие уроки + солвер для цикла
    DATA.settings.lessonShortener = true;
    DATA.settings.autoSolver = true;
    saveData();
    syncLessonFlags();
    apSave({
      active: true,
      target: count,
      done: 0,
      prevShort,
      prevSolver,
    });
    setApRunning(true);
    setApStatus(t("ap.progress", { done: 0, target: count }));
    showToast(t("ap.start", { n: count }));
    if (location.pathname.indexOf("/practice") !== 0) {
      location.assign("/practice");
    } else {
      resumeAutoPractice();
    }
  }

  function stopAutoPractice(completed) {
    const st = apState();
    apSave(null);
    setApRunning(false);
    // восстанавливаем короткие уроки и солвер
    if (st && typeof st.prevShort === "boolean") {
      DATA.settings.lessonShortener = st.prevShort;
    }
    if (st && typeof st.prevSolver === "boolean") {
      DATA.settings.autoSolver = st.prevSolver;
    }
    saveData();
    syncLessonFlags();
    if (completed) {
      setApStatus(t("ap.done", { n: st ? st.done : 0 }));
      showToast(t("ap.doneToast"));
    } else {
      setApStatus(t("ap.stopped"));
      showToast(t("ap.stopToast"));
    }
  }

  function resumeAutoPractice() {
    const st = apState();
    if (!st || !st.active) return;
    setApRunning(true);
    setApStatus(t("ap.progress", { done: st.done, target: st.target }));
    // ждём появления challenge или конца сессии
    let waited = 0;
    const iv = setInterval(() => {
      waited += 600;
      const st2 = apState();
      if (!st2 || !st2.active) {
        clearInterval(iv);
        return;
      }
      // конец сессии?
      const done =
        document.querySelector('[data-test="session-over"]') ||
        document.querySelector('[data-test="session-complete-slide"]') ||
        document.querySelector('[data-test="session-complete"]');
      if (done) {
        clearInterval(iv);
        st2.done++;
        apSave(st2);
        if (st2.done >= st2.target) {
          stopAutoPractice(true);
          return;
        }
        setApStatus(t("ap.progress", { done: st2.done, target: st2.target }));
        setTimeout(() => {
          if (apState() && apState().active) location.assign("/practice");
        }, 900);
        return;
      }
      // если challenge есть — солвер и так работает через свой interval
      if (waited > 120000) {
        clearInterval(iv);
        stopAutoPractice(false);
        setApStatus(t("ap.timeout"));
      }
    }, 600);
  }

  function installHeartsHook() {
    if (document.getElementById("dh-hearts-hook")) return;
    const s = document.createElement("script");
    s.id = "dh-hearts-hook";
    s.textContent = `(function() {
      if (window.__dhHeartsHooked) return;
      window.__dhHeartsHooked = true;
      var KEY = ${JSON.stringify(HEARTS_LS_KEY)};
      function active() {
        try { return localStorage.getItem(KEY) === 'true'; } catch (e) { return true; }
      }
      function isHeartLoss(url) {
        if (!url) return false;
        var u = String(url).toLowerCase();
        return (
          u.indexOf('remove-heart') !== -1 ||
          u.indexOf('remove_heart') !== -1 ||
          u.indexOf('removeheart') !== -1 ||
          u.indexOf('remove-hearts') !== -1
        );
      }
      function fakeOk() {
        try {
          document.dispatchEvent(new CustomEvent('dh-heart-blocked'));
        } catch (e) {}
        var expected = null;
        try { expected = localStorage.getItem('dh_hearts_expected'); } catch (e) {}
        var body = { ok: true };
        if (expected != null && expected !== '') {
          var n = parseInt(expected, 10);
          if (!isNaN(n)) {
            body.hearts = n;
            body.maxHearts = n;
            body.health = { hearts: n, maxHearts: n };
          }
        }
        return Promise.resolve(new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        }));
      }

      // fetch
      var origFetch = window.fetch;
      window.fetch = function(resource, options) {
        var url = resource instanceof Request ? resource.url : String(resource || '');
        if (active() && isHeartLoss(url)) return fakeOk();
        return origFetch.apply(this, arguments);
      };
      window.fetch.__dhHearts = true;

      // XHR fallback
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url) {
        this.__dhHeartLoss = active() && isHeartLoss(url);
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function() {
        if (this.__dhHeartLoss) {
          try {
            document.dispatchEvent(new CustomEvent('dh-heart-blocked'));
            Object.defineProperty(this, 'readyState', { configurable: true, value: 4 });
            Object.defineProperty(this, 'status', { configurable: true, value: 200 });
            Object.defineProperty(this, 'responseText', { configurable: true, value: '{}' });
            Object.defineProperty(this, 'response', { configurable: true, value: '{}' });
            if (typeof this.onreadystatechange === 'function') this.onreadystatechange();
            if (typeof this.onload === 'function') this.onload();
            return;
          } catch (e) {}
        }
        return origSend.apply(this, arguments);
      };
    })();`;
    (document.documentElement || document.body).appendChild(s);
    s.remove();
    syncHeartsFlag();
  }

  /** Сервер vs экран: подтягиваем реальные сердца в UI после блокировки/урока. */
  async function fetchServerHearts() {
    const myId = getMyId();
    if (!myId) return null;
    try {
      const data = await apiGet(
        `${API.users}/${myId}?fields=health&_=${Date.now()}`,
      );
      const h = data && data.health;
      if (!h) return null;
      const server = {
        hearts: Number(h.hearts),
        maxHearts: Number(h.maxHearts != null ? h.maxHearts : 5),
      };
      if (Number.isFinite(server.hearts)) {
        try {
          localStorage.setItem("dh_hearts_expected", String(server.hearts));
        } catch {}
      }
      return server;
    } catch {
      return null;
    }
  }

  let lastServerHearts = null;
  let heartNumElsCache = null;

  function getHeartNumEls() {
    // кэш на короткое время — React иногда пересоздаёт DOM
    if (heartNumElsCache && heartNumElsCache.ts && Date.now() - heartNumElsCache.ts < 3000) {
      const live = heartNumElsCache.list.filter((el) => el.isConnected);
      if (live.length) {
        heartNumElsCache.list = live;
        return live;
      }
    }
    const list = findHeartCountEls();
    heartNumElsCache = { list, ts: Date.now() };
    return list;
  }

  async function fixHeartsUi({ silent = false, forceFetch = false } = {}) {
    if (!DATA.settings.protectHearts) return;
    let server = lastServerHearts;
    if (!server || forceFetch) {
      server = await fetchServerHearts();
      if (server && Number.isFinite(server.hearts)) lastServerHearts = server;
    }
    if (!server || !Number.isFinite(server.hearts)) return;

    const elsH = getHeartNumEls();
    const maxH = Math.max(server.maxHearts, server.hearts, 5);
    let patched = 0;
    for (const el of elsH) {
      const cur = Number((el.textContent || "").trim());
      if (!Number.isFinite(cur)) continue;
      if (cur < 0 || cur > maxH + 5) continue;
      if (cur !== server.hearts) {
        el.textContent = String(server.hearts);
        patched++;
      }
    }
    if (patched && !silent) {
      showToast(t("heart.synced", { n: server.hearts }));
    }
    return { server: server.hearts, patched };
  }

  let heartsLessonTimer = null;
  let heartsRaf = 0;
  let heartsMo = null;
  let heartsRafLoop = false;

  function startHeartsWatch() {
    stopHeartsWatch();
    if (!DATA.settings.protectHearts) return;

    heartsLessonTimer = setInterval(() => {
      fixHeartsUi({ silent: true });
    }, 500);

    if (!heartsMo) {
      heartsMo = new MutationObserver(() => {
        if (!DATA.settings.protectHearts) return;
        if (heartsRaf) return;
        heartsRaf = requestAnimationFrame(() => {
          heartsRaf = 0;
          fixHeartsUi({ silent: true });
        });
      });
      heartsMo.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    // жёсткий режим: каждый кадр держим цифру = серверу
    heartsRafLoop = true;
    const tick = () => {
      if (!heartsRafLoop) return;
      fixHeartsUi({ silent: true });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function stopHeartsWatch() {
    heartsRafLoop = false;
    if (heartsLessonTimer) {
      clearInterval(heartsLessonTimer);
      heartsLessonTimer = null;
    }
    if (heartsRaf) {
      cancelAnimationFrame(heartsRaf);
      heartsRaf = 0;
    }
  }

  function watchHeartsUi() {
    document.addEventListener("dh-heart-blocked", () => {
      setTimeout(() => fixHeartsUi({ silent: true }), 80);
      setTimeout(() => fixHeartsUi({ silent: true }), 400);
    });

    const sync = () => {
      const onLesson = /^\/lesson/.test(location.pathname);
      if (onLesson) {
        fetchServerHearts().then((s) => {
          if (s) lastServerHearts = s;
          startHeartsWatch();
          fixHeartsUi({ silent: true });
        });
      } else {
        stopHeartsWatch();
        setTimeout(() => fixHeartsUi({ silent: true, forceFetch: true }), 400);
      }
    };
    window.addEventListener("popstate", sync);
    const origPush = history.pushState;
    history.pushState = function () {
      origPush.apply(this, arguments);
      sync();
    };
    if (/^\/lesson/.test(location.pathname)) sync();
  }

  function findHeartCountEls() {
    const out = [];
    const seen = new Set();
    const push = (el) => {
      if (el && el.nodeType === 1 && !seen.has(el)) {
        seen.add(el);
        out.push(el);
      }
    };
    const isNum = (el) => /^\d+$/.test(((el && el.textContent) || "").trim());

    // 1) img/svg с hearts в src/классе + сосед-цифра (основной кейс Duolingo)
    document
      .querySelectorAll('img[src*="hearts/"], img[src*="/hearts"], img[src*="heart"]')
      .forEach((img) => {
        const wrap = img.parentElement;
        if (!wrap) return;
        wrap.querySelectorAll("span,div,strong,b,p").forEach((n) => {
          if (isNum(n) && n.childElementCount === 0) push(n);
        });
        [img.previousElementSibling, img.nextElementSibling].forEach((n) => {
          if (isNum(n) && n.childElementCount === 0) push(n);
        });
        if (isNum(wrap) && wrap.childElementCount <= 2) {
          // на wrap-контейнере сразу текст «4» рядом с картинкой
          Array.from(wrap.childNodes).forEach((n) => {
            if (n.nodeType === 3 && /^\d+$/.test(n.textContent.trim())) {
              // заменяем текстовый узел через родителя — проще найти span
            }
          });
          wrap.querySelectorAll("*").forEach((n) => {
            if (isNum(n) && n.childElementCount === 0) push(n);
          });
        }
      });

    // 2) heart-контейнеры по классам/атрибутам
    document
      .querySelectorAll(
        '[data-test*="heart" i],[data-testid*="heart" i],[aria-label*="heart" i],[class*="heart" i],[class*="Heart"]',
      )
      .forEach((el) => {
        if (isNum(el) && el.childElementCount === 0) push(el);
        el.querySelectorAll("span,div,strong,b,p").forEach((n) => {
          if (isNum(n) && n.childElementCount === 0) push(n);
        });
        [el.previousElementSibling, el.nextElementSibling].forEach((n) => {
          if (isNum(n) && n.childElementCount === 0) push(n);
        });
      });

    // 3) svg-heart и цифры рядом
    document.querySelectorAll("svg").forEach((svg) => {
      const label = (
        (svg.getAttribute("aria-label") || "") +
        " " +
        (svg.getAttribute("class") || "") +
        " " +
        (svg.getAttribute("data-test") || "")
      ).toLowerCase();
      const isHeart =
        label.includes("heart") || (svg.innerHTML || "").toLowerCase().includes("heart");
      if (!isHeart) return;
      let box = svg.parentElement;
      for (let i = 0; i < 3 && box; i++) {
        box.querySelectorAll("span,div,strong,b,p").forEach((n) => {
          if (isNum(n) && n.childElementCount === 0) push(n);
        });
        const prev = box.previousElementSibling;
        const next = box.nextElementSibling;
        if (isNum(prev) && prev.childElementCount === 0) push(prev);
        if (isNum(next) && next.childElementCount === 0) push(next);
        box = box.parentElement;
      }
    });

    return out;
  }

  // ========== Theme end ==========

  // ========== Квесты (goals-api) ==========
  // ⚠️ Инъекция прогресса — чит, на свой страх и риск.
  const GOALS_API = "https://goals-api.duolingo.com";

  function goalHeaders() {
    const jwt = getToken();
    const myId = getMyId() || "";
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

  function goalsFetch(method, path, data) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method,
        url: GOALS_API + path,
        headers: goalHeaders(),
        data: data ? JSON.stringify(data) : undefined,
        timeout: 15000,
        onload(resp) {
          let body = null;
          try {
            body = JSON.parse(resp.responseText || "null");
          } catch {}
          resolve({ status: resp.status, body, raw: resp.responseText });
        },
        onerror() {
          resolve({ status: 0, body: null, raw: "" });
        },
        ontimeout() {
          resolve({ status: 0, body: null, raw: "" });
        },
      });
    });
  }

  function questTimestamp(goalId) {
    const m = String(goalId || "").match(/^(\d{4})_(\d{2})_monthly/);
    if (m) {
      return new Date(
        Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, 15, 12, 0, 0),
      ).toISOString();
    }
    return new Date().toISOString();
  }

  function setQuestStatus(text) {
    if (els.questStatus) els.questStatus.textContent = text;
  }

  async function fetchQuestData() {
    const myId = getMyId();
    if (!myId) throw new Error(t("f.notLoggedIn"));
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const [schemaR, progR] = await Promise.all([
      goalsFetch("GET", `/schema?ui_language=en&_=${Date.now()}`),
      goalsFetch(
        "GET",
        `/users/${myId}/progress?timezone=${encodeURIComponent(tz)}&ui_language=en`,
      ),
    ]);
    if (schemaR.status !== 200 || progR.status !== 200) {
      throw new Error("goals-api: " + (schemaR.status || progR.status));
    }
    return { schema: schemaR.body, progressRes: progR.body, tz, myId };
  }

  async function postGoalBatch(metricUpdates, timestamp, tz, myId) {
    return goalsFetch("POST", `/users/${myId}/progress/batch`, {
      metric_updates: metricUpdates,
      timezone: tz,
      timestamp: timestamp || new Date().toISOString(),
    });
  }

  /** Инъекция всех незакрытых квестов выбранного типа одной кнопкой. */
  async function runQuestsByKind(kind, label, btn) {
    if (btn) btn.disabled = true;
    setQuestStatus(t("quest.loading", { label }));
    try {
      const { schema, progressRes, tz, myId } = await fetchQuestData();
      const earned = new Set(
        (progressRes.badges && progressRes.badges.earned) || [],
      );
      const progressMap =
        (progressRes.goals && progressRes.goals.progress) || progressRes.progress || {};
      const matchKind = (g) => {
        const id = String(g.goalId || "").toLowerCase();
        if (/^\d{4}_\d{2}_/.test(id) || id.includes("monthly")) return false;
        if (id.includes("challenge") && !id.includes("weekly_challenge")) return false;
        switch (kind) {
          case "daily":
            return (
              id.includes("daily_quest") &&
              !id.includes("weekly") &&
              !id.includes("friends_quest") &&
              !id.includes("family_quest")
            );
          case "weekly":
            return id.includes("weekly_quest") || id.includes("weekly_challenge");
          case "friends":
            return id.includes("friends_quest") && !id.includes("weekly");
          case "family":
            return id.includes("family_quest") && !id.includes("weekly");
          default:
            return false;
        }
      };
      const goals = (Array.isArray(schema.goals) ? schema.goals : []).filter(matchKind);
      // собираем уникальные метрики незакрытых целей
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
      if (!updates.length) {
        setQuestStatus(t("quest.readyEmpty", { label }));
        showToast(t("quest.nothing", { label }));
        return;
      }
      updates.push({ metric: "QUESTS", quantity: 1 });
      setQuestStatus(t("quest.inject", { label, n: updates.length }));
      const ts = new Date().toISOString();
      await postGoalBatch(updates, ts, tz, myId);
      await new Promise((r) => setTimeout(r, 800));
      await postGoalBatch(updates, ts, tz, myId);
      setQuestStatus(t("quest.ready", { label, n: updates.length }));
      showToast(t("quest.metrics", { label, n: updates.length }));
    } catch (e) {
      setQuestStatus(t("f.error", { msg: e && e.message }));
      showToast(e && e.message ? e.message : t("quest.error"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // var — чтобы resetLiveCaches не падал на старте (TDZ у let)
  var questCache = null;

  async function runDailyQuests() {
    return runQuestsByKind("daily", "Daily", els.questDaily);
  }

  function renderMonthlyList(items) {
    if (!els.questList) return;
    els.questList.innerHTML = "";
    if (!items.length) {
      els.questList.innerHTML =
        `<div class="dh-muted">${t("quest.monthlyEmpty")}</div>`;
      return;
    }
    const grid = document.createElement("div");
    grid.className = "dh-shop-grid";
    for (const it of items) {
      const pct = Math.min(100, Math.round((it.progress / Math.max(1, it.target)) * 100));
      const emoji = questEmoji(it.metric);
      const card = document.createElement("div");
      card.className = "dh-shop-card";
      card.innerHTML = `
        <div class="icon">${emoji}</div>
        <div class="name">${it.title}</div>
        <div class="desc">${it.progress} / ${it.target} · ${it.metric}</div>
        <div style="width:100%;height:4px;background:rgba(0,0,0,0.1);border-radius:2px;overflow:hidden;flex-shrink:0">
          <div style="width:${pct}%;height:100%;background:#58CC02;border-radius:2px"></div>
        </div>
        <button class="dh-btn">${t("quest.claim")}</button>`;
      const b = card.querySelector("button");
      b.addEventListener("click", async () => {
        b.disabled = true;
        b.textContent = "…";
        const ok = await claimMonthlyOne(it);
        b.textContent = ok ? t("quest.claimed") : t("check.error");
        if (ok) {
          showToast("✓ " + it.title);
          setTimeout(() => loadMonthlyQuests(), 900);
        } else {
          setTimeout(() => {
            b.disabled = false;
            b.textContent = t("quest.claim");
          }, 2500);
        }
      });
      grid.appendChild(card);
    }
    els.questList.appendChild(grid);
  }

  /** Эмодзи для метрики квеста. */
  function questEmoji(metric) {
    const m = String(metric).toUpperCase();
    if (m === "XP") return "⚡";
    if (m === "LESSONS") return "📚";
    if (m === "QUESTS") return "📜";
    if (m === "PERFECT_LESSONS") return "⭐";
    if (m === "NINETY_ACCURACY_LESSONS") return "🎯";
    if (m === "STREAK") return "🔥";
    return "🏆";
  }

  function buildMonthlyItems(schema, progressRes) {
    const progress = (progressRes.goals && progressRes.goals.progress) || progressRes.progress || {};
    const earned = new Set((progressRes.badges && progressRes.badges.earned) || []);
    const schemaMap = new Map();
    (schema.goals || []).forEach((g) => {
      const m = (g.goalId || "").match(/^(\d{4}_\d{2})_monthly/);
      if (!m) return;
      const key = m[1];
      const ex = schemaMap.get(key);
      if (
        !ex ||
        (g.category && g.category.includes("CHALLENGE") && !(ex.category && ex.category.includes("CHALLENGE")))
      ) {
        schemaMap.set(key, g);
      }
    });

    const monthKeys = [];
    Object.keys(progress).forEach((k) => {
      const m = k.match(/^(\d{4}_\d{2})_monthly/);
      if (m) monthKeys.push(m[1]);
    });
    schemaMap.forEach((_, key) => {
      if (!monthKeys.includes(key)) monthKeys.push(key);
    });
    const uniq = [...new Set(monthKeys)].sort().reverse();
    const now = new Date();
    const curYM =
      now.getFullYear() +
      "_" +
      String(now.getMonth() + 1).padStart(2, "0");

    const items = [];
    uniq.forEach((ym) => {
      const schemaGoal = schemaMap.get(ym);
      const progressKey = Object.keys(progress).find((k) =>
        k.startsWith(ym + "_monthly"),
      );
      const rawProg = progressKey ? progress[progressKey] : undefined;
      let cur =
        typeof rawProg === "number"
          ? rawProg
          : (rawProg && rawProg.progress) || 0;
      const tgt = (schemaGoal && schemaGoal.threshold) || 1;
      const isEarned = schemaGoal
        ? earned.has(schemaGoal.badgeId) || earned.has(schemaGoal.goalId)
        : false;
      if (isEarned) return;
      const remaining = Math.max(0, tgt - cur);
      if (remaining <= 0 && ym === curYM) return;
      const [yr, mo] = ym.split("_");
      const monthLabel = new Date(parseInt(yr, 10), parseInt(mo, 10) - 1, 1)
        .toLocaleString("default", { month: "long", year: "numeric" });
      const title =
        (schemaGoal && schemaGoal.title && (schemaGoal.title.uiString || schemaGoal.title)) ||
        "Monthly — " + monthLabel;
      const metric = (schemaGoal && schemaGoal.metric) || "XP";
      // XP-челленджи не закрываются инъекцией — показываем только рабочие QUESTS
      if (metric !== "QUESTS") return;
      items.push({
        ym,
        progressKey: progressKey || ym + "_monthly_challenge",
        title: String(title),
        progress: cur,
        target: tgt,
        metric,
        amount: remaining > 0 ? remaining : tgt,
        isCurrent: ym === curYM,
      });
    });
    return items;
  }

  var monthlyCache = null;

  async function loadMonthlyQuests() {
    const btn = els.questLoad;
    if (btn) btn.disabled = true;
    setQuestStatus(t("quest.claimLoad"));
    try {
      const data = await fetchQuestData();
      const items = buildMonthlyItems(data.schema, data.progressRes);
      monthlyCache = { ...data, items };
      renderMonthlyList(items);
      setQuestStatus(t("quest.monthlyCount", { n: items.length }));
    } catch (e) {
      setQuestStatus(t("f.error", { msg: e && e.message }));
      showToast(e && e.message ? e.message : t("quest.errorMonthly"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function claimMonthlyOne(item) {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const myId = getMyId();
    const ts = questTimestamp(item.progressKey || item.ym);
    // как в daily-бруте: большой quantity + QUESTS, иначе XP-квесты не закрываются
    const updates = [
      { metric: item.metric, quantity: Math.max(Number(item.amount) || 1, 2000) },
      { metric: "QUESTS", quantity: 1 },
    ];
    // Duolingo иногда требует второй вызов для выдачи бейджа
    const r1 = await postGoalBatch(updates, ts, tz, myId);
    if (r1.status !== 200) return false;
    await new Promise((r) => setTimeout(r, 800));
    const r2 = await postGoalBatch(updates, ts, tz, myId);
    return r2.status === 200;
  }

  async function claimAllMonthly() {
    const btn = els.questClaimAll;
    if (btn) btn.disabled = true;
    try {
      if (!monthlyCache || !monthlyCache.items) {
        await loadMonthlyQuests();
      }
      const items = (monthlyCache && monthlyCache.items) || [];
      if (!items.length) {
        showToast(t("quest.nothingShort"));
        setQuestStatus(t("quest.nothingShort"));
        return;
      }
      let ok = 0;
      for (let i = 0; i < items.length; i++) {
        setQuestStatus(t("quest.claimProgress", { i: i + 1, n: items.length }));
        if (await claimMonthlyOne(items[i])) ok++;
        await new Promise((r) => setTimeout(r, 400));
      }
      setQuestStatus(t("quest.claimedCount", { ok, n: items.length }));
      showToast(t("quest.claimedToast", { n: ok }));
      await loadMonthlyQuests();
    } catch (e) {
      setQuestStatus(t("f.error", { msg: e && e.message }));
      showToast(e && e.message ? e.message : t("check.error"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // языки аккаунта (fromLanguage/learningLanguage) — общий хелпер для фармов
  async function getMeLanguages() {
    const myId = getMyId();
    if (!myId) return { fromLanguage: "en", learningLanguage: "en" };
    try {
      const u = await apiGet(
        `${API.users}/${myId}?fields=fromLanguage,learningLanguage`,
      );
      return {
        fromLanguage: u.fromLanguage || "en",
        learningLanguage: u.learningLanguage || "en",
      };
    } catch {
      return { fromLanguage: "en", learningLanguage: "en" };
    }
  }

  // ========== Gems (алмазы) ==========
  // ⚠️ Сбор rewardBundles — чит, на свой страх и риск.
  let gemsRunning = false;
  // «+N» в статусе — реальный прирост баланса; сумма попыток бывает завышена повторами
  const signedNum = (v) => (v > 0 ? "+" : "") + v;

  function setGemsStatus(text) {
    if (els.gemsStatus) els.gemsStatus.textContent = text;
  }

  function gemsFetch(method, url, data) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        data: data ? JSON.stringify(data) : undefined,
        timeout: 15000,
        onload(resp) {
          let body = null;
          try {
            body = JSON.parse(resp.responseText || "null");
          } catch {}
          resolve({ status: resp.status, body });
        },
        onerror() {
          resolve({ status: 0, body: null });
        },
        ontimeout() {
          resolve({ status: 0, body: null });
        },
      });
    });
  }

  async function getGemCount() {
    const myId = getMyId();
    if (!myId) return null;
    const res = await gemsFetch(
      "GET",
      `https://www.duolingo.com/2023-05-23/users/${myId}?fields=gemsConfig`,
    );
    if (res.status !== 200 || !res.body) return null;
    const g =
      res.body.gemsConfig && res.body.gemsConfig.gems != null
        ? res.body.gemsConfig.gems
        : null;
    return g;
  }

  async function fetchGemRewards() {
    const myId = getMyId();
    if (!myId) return [];
    const res = await gemsFetch(
      "GET",
      `https://www.duolingo.com/2023-05-23/users/${myId}?fields=rewardBundles{rewards}`,
    );
    if (res.status !== 200 || !res.body) return [];
    const bundles = res.body.rewardBundles || [];
    const out = [];
    for (const bundle of bundles) {
      for (const reward of bundle.rewards || []) {
        const rid = reward.id || "";
        if (reward.consumed) continue;
        if (
          rid.startsWith("SKILL_COMPLETION-") ||
          rid.startsWith("SKILL_COMPLETION_BALANCED-")
        ) {
          out.push({ id: rid, amount: reward.amount || 0 });
        }
      }
    }
    return out;
  }

  async function claimGemReward(rewardId) {
    const myId = getMyId();
    if (!myId) return false;
    const langs = await getMeLanguages();
    const res = await gemsFetch(
      "PATCH",
      `https://www.duolingo.com/2023-05-23/users/${myId}/rewards/${rewardId}`,
      {
        consumed: true,
        fromLanguage: langs.fromLanguage,
        learningLanguage: langs.learningLanguage,
      },
    );
    return res.status >= 200 && res.status < 300;
  }

  async function claimGemsOnce() {
    const btn = els.gemsOnce;
    if (btn) btn.disabled = true;
    setGemsStatus(t("gems.search"));
    try {
      const balanceBefore = await getGemCount();
      const rewards = await fetchGemRewards();
      if (!rewards.length) {
        setGemsStatus(t("gems.none"));
        showToast(t("gems.noneToast"));
        return;
      }
      let ok = 0;
      let amounts = 0;
      const seen = new Set();
      for (const r of rewards) {
        if (seen.has(r.id)) continue;
        seen.add(r.id);
        if (await claimGemReward(r.id)) {
          ok++;
          amounts += r.amount || 0;
        }
      }
      const gems = await getGemCount();
      const gained = gems != null && balanceBefore != null ? gems - balanceBefore : amounts;
      setGemsStatus(
        t("gems.collected", {
          ok,
          total: seen.size,
          gained: signedNum(gained),
          balance: gems != null ? gems : "—",
        }),
      );
      showToast(t("gems.toast", { n: ok }));
    } catch (e) {
      setGemsStatus(t("f.error", { msg: e && e.message }));
      showToast(t("gems.error"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function farmGems() {
    if (gemsRunning) return;
    gemsRunning = true;
    if (els.gemsFarm) els.gemsFarm.disabled = true;
    if (els.gemsOnce) els.gemsOnce.disabled = true;
    let total = 0;
    let rounds = 0;
    const seen = new Set();
    setGemsStatus(t("gems.farm"));
    const balanceBefore = await getGemCount();
    try {
      while (gemsRunning) {
        const rewards = (await fetchGemRewards()).filter((r) => !seen.has(r.id));
        if (!rewards.length) {
          rounds++;
          if (rounds >= 4) break;
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        rounds = 0;
        for (const r of rewards) {
          if (!gemsRunning) break;
          seen.add(r.id);
          if (await claimGemReward(r.id)) {
            total += r.amount || 0;
            setGemsStatus(t("gems.farmPlus", { n: total }));
          }
          await new Promise((r2) => setTimeout(r2, 150));
        }
      }
      const gems = await getGemCount();
      const gained = gems != null && balanceBefore != null ? gems - balanceBefore : total;
      setGemsStatus(t("gems.farmStop", { n: signedNum(gained), balance: gems != null ? gems : "—" }));
      showToast(gained ? t("gems.farmDone", { n: gained }) : t("gems.farmEnd"));
    } finally {
      gemsRunning = false;
      if (els.gemsFarm) els.gemsFarm.disabled = false;
      if (els.gemsOnce) els.gemsOnce.disabled = false;
    }
  }

  function stopGemsFarm() {
    gemsRunning = false;
    showToast(t("gems.farmStopped"));
  }

  /** Фарм гемов в 8 потоков — быстрее, но рискованнее. */
  async function farmGemsFast() {
    if (gemsRunning) return;
    gemsRunning = true;
    if (els.gemsFarm) els.gemsFarm.disabled = true;
    if (els.gemsFarmFast) els.gemsFarmFast.disabled = true;
    if (els.gemsOnce) els.gemsOnce.disabled = true;
    let total = 0;
    let rounds = 0;
    const THREADS = 8;
    const seen = new Set();
    setGemsStatus(t("gems.farm8"));
    const balanceBefore = await getGemCount();
    try {
      while (gemsRunning) {
        const rewards = (await fetchGemRewards()).filter((r) => !seen.has(r.id));
        if (!rewards.length) {
          rounds++;
          if (rounds >= 4) break;
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        rounds = 0;
        // разбиваем на пачки по THREADS
        for (let i = 0; i < rewards.length && gemsRunning; i += THREADS) {
          const batch = rewards.slice(i, i + THREADS);
          batch.forEach((r) => seen.add(r.id));
          const results = await Promise.all(
            batch.map((r) => claimGemReward(r.id).then((ok) => (ok ? r.amount || 0 : 0))),
          );
          total += results.reduce((a, b) => a + b, 0);
          setGemsStatus(t("gems.farm8Plus", { n: total }));
        }
        // небольшая пауза между пачками
        if (gemsRunning) await new Promise((r) => setTimeout(r, 250));
      }
      const gems = await getGemCount();
      const gained = gems != null && balanceBefore != null ? gems - balanceBefore : total;
      setGemsStatus(t("gems.farm8Stop", { n: signedNum(gained), balance: gems != null ? gems : "—" }));
      showToast(gained ? t("gems.farmDone", { n: gained }) : t("gems.farmEnd"));
    } finally {
      gemsRunning = false;
      if (els.gemsFarm) els.gemsFarm.disabled = false;
      if (els.gemsFarmFast) els.gemsFarmFast.disabled = false;
      if (els.gemsOnce) els.gemsOnce.disabled = false;
    }
  }

  // ========== Streak ==========
  // ⚠️ Накрутка дней серии — чит, на свой страх и риск.
  let streakRunning = false;

  function setStreakStatus(t) {
    if (els.streakStatus) els.streakStatus.textContent = t;
  }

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

  async function getUserStreakInfo() {
    const myId = getMyId();
    if (!myId) throw new Error(t("f.notLoggedIn"));
    const u = await apiGet(
      `${API.users}/${myId}?fields=timezone,streakData,fromLanguage,learningLanguage`,
    );
    return {
      myId,
      timezone: u.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      startDate:
        u.streakData && u.streakData.currentStreak
          ? u.streakData.currentStreak.startDate
          : null,
      fromLanguage: u.fromLanguage || "en",
      learningLanguage: u.learningLanguage || "en",
    };
  }

  function sessionRequest(method, url, payload) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers: {
          "Content-Type": "application/json",
          accept: "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        data: payload ? JSON.stringify(payload) : undefined,
        timeout: 20000,
        onload(resp) {
          let body = null;
          try {
            body = JSON.parse(resp.responseText || "null");
          } catch {}
          resolve({ status: resp.status, body });
        },
        onerror() {
          resolve({ status: 0, body: null });
        },
        ontimeout() {
          resolve({ status: 0, body: null });
        },
      });
    });
  }

  async function runStreakFarm() {
    if (streakRunning) return;
    const days = Math.max(
      1,
      Math.min(365, parseInt(els.streakDays && els.streakDays.value, 10) || 7),
    );
    streakRunning = true;
    if (els.streakRun) els.streakRun.disabled = true;
    setStreakStatus(t("stk.prep"));

    try {
      const info = await getUserStreakInfo();
      const tz = info.timezone;
      let base;
      if (info.startDate && /^\d{4}-\d{2}-\d{2}$/.test(info.startDate)) {
        const [y, m, d] = info.startDate.split("-").map(Number);
        base = { year: y, month: m, day: d };
      } else {
        const p = tzParts(tz, new Date());
        base = { year: +p.year, month: +p.month, day: +p.day };
      }

      let saved = 0;
      for (let i = 0; i < days && streakRunning; i++) {
        setStreakStatus(t("stk.day", { i: i + 1, n: days, ok: saved }));

        const sr = await sessionRequest("POST", `https://www.duolingo.com/2017-06-30/sessions`, {
          challengeTypes: CHALLENGE_TYPES,
          fromLanguage: info.fromLanguage,
          isFinalLevel: false,
          isV2: true,
          juicy: true,
          learningLanguage: info.learningLanguage,
          smartTipsVersion: 2,
          type: "GLOBAL_PRACTICE",
        });
        if (sr.status !== 200 || !sr.body || !sr.body.id) {
          setStreakStatus(t("stk.sessionErr", { code: sr.status }));
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }

        const endSecs = wallClockToSeconds(
          tz,
          base.year,
          base.month,
          base.day - 1 - i,
          12,
          0,
          0,
        );
        const pr = await sessionRequest(
          "PUT",
          `https://www.duolingo.com/2017-06-30/sessions/${sr.body.id}`,
          {
            ...sr.body,
            heartsLeft: 5,
            startTime: endSecs - 1,
            endTime: endSecs,
            enableBonusPoints: false,
            failed: false,
            maxInLessonStreak: 9,
            shouldLearnThings: true,
          },
        );
        if (pr.status === 200) {
          saved++;
          setStreakStatus(t("stk.partial", { ok: saved, n: days }));
        }
        await new Promise((r) => setTimeout(r, 400 + Math.floor(Math.random() * 400)));
      }
      setStreakStatus(t("stk.done", { ok: saved }));
      showToast(saved ? t("stk.toast", { n: saved }) : t("stk.failToast"));
      if (saved > 0) logFarmDays(saved);
    } catch (e) {
      setStreakStatus(t("f.error", { msg: e && e.message }));
      showToast(t("stk.error"), true);
    } finally {
      streakRunning = false;
      if (els.streakRun) els.streakRun.disabled = false;
    }
  }

  function stopStreakFarm() {
    streakRunning = false;
    showToast(t("stk.stopped"));
  }

  // ========== УЧЁТ НАКРУТКИ (журнал для дайджеста бота) ==========
  // Всё, что XP/дни даёт автоматика «Инструментов», копится здесь и
  // уезжает в бота со следующим sync-stats (устойчиво к обрывам сети).
  function farmLog() {
    DATA.farmLog = DATA.farmLog || { xp: [], days: [] };
    return DATA.farmLog;
  }

  function logFarmXp(amount) {
    const n = Math.round(Number(amount) || 0);
    if (n <= 0) return;
    farmLog().xp.push({ amount: n, ts: Date.now() });
    saveData();
  }

  function logFarmDays(days) {
    const n = Math.round(Number(days) || 0);
    if (n <= 0) return;
    farmLog().days.push({ days: n, ts: Date.now() });
    saveData();
  }

  function fetchTotalXpNow() {
    return new Promise((resolve) => {
      const myId = getMyId();
      if (!myId) {
        resolve(null);
        return;
      }
      GM_xmlhttpRequest({
        method: "GET",
        url: "https://www.duolingo.com/2017-06-30/users/" + myId + "?fields=totalXp",
        headers: { accept: "application/json" },
        timeout: 10000,
        onload(r) {
          try {
            const j = JSON.parse(r.responseText || "{}");
            const v = j.totalXp != null ? j.totalXp : (j.body && j.body.totalXp);
            resolve(v == null ? null : Number(v));
          } catch (e) {
            resolve(null);
          }
        },
        onerror() { resolve(null); },
        ontimeout() { resolve(null); },
      });
    });
  }

  // Сессии «Уроков» (солвер/шортенеры/автопрактика) — XP за них считаем
  // накруткой: пользователь в них почти не участвует.
  // «Не терять стрик»: в бота значение шлём только после локальной смены тумблера
  let pendingStreakSaverPush = false;
  let pendingAutoDailyPush = false;
  let streakSaverLocalTs = 0;
  let streakSaverLocked = false;
  let lessonXpBaseline = null;
  let lessonXpLogged = false;
  function installFarmXpWatcher() {
    setInterval(async () => {
      try {
        const toolsOn =
          !!DATA.settings.lessonShortener ||
          !!DATA.settings.autoSolver ||
          !!DATA.settings.storiesShortener;
        // во время фарма лиги учёт идёт по счёту лиги — не дублируем
        if (!toolsOn || lbRunning) {
          lessonXpBaseline = null;
          lessonXpLogged = false;
          return;
        }
        const done =
          document.querySelector('[data-test="session-over"]') ||
          document.querySelector('[data-test="session-complete-slide"]') ||
          document.querySelector('[data-test="session-complete"]');
        if (!done) {
          lessonXpLogged = false;
          if (lessonXpBaseline === null) lessonXpBaseline = await fetchTotalXpNow();
          return;
        }
        if (lessonXpLogged) return;
        lessonXpLogged = true;
        const nowXp = await fetchTotalXpNow();
        if (lessonXpBaseline != null && nowXp != null && nowXp > lessonXpBaseline) {
          logFarmXp(nowXp - lessonXpBaseline);
        }
        lessonXpBaseline = null;
      } catch (e) {}
    }, 5000);
  }

  // ========== League ==========
  // ⚠️ Автофарм до места — чит.
  // Duolingo может держать игрока в одной из двух лиг (обычная недельная
  // 7d9f5dd1… / турнирная Quarterfinals 4b668ba6…) — опрашиваем обе.
  const LB_IDS = [
    "7d9f5dd1-8423-491a-91f2-2532052038ce",
    "4b668ba6-288d-4b78-81a3-7b213175ae2c",
  ];
  const LB_HOST = "https://duolingo-leaderboards-prod.duolingo.com/leaderboards";
  const LEAGUE_TIERS = [
    "Bronze","Silver","Gold","Sapphire","Ruby",
    "Emerald","Amethyst","Pearl","Obsidian","Diamond",
  ];
  let lbRunning = false;
  let lbCohortId = null;

  function setLbStatus(t) {
    if (els.lbStatus) els.lbStatus.textContent = t;
  }

  function lbFetch(method, url, data) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        data: data ? JSON.stringify(data) : undefined,
        timeout: 15000,
        onload(resp) {
          let body = null;
          try {
            body = JSON.parse(resp.responseText || "null");
          } catch {}
          resolve({ status: resp.status, body });
        },
        onerror() {
          resolve({ status: 0, body: null });
        },
        ontimeout() {
          resolve({ status: 0, body: null });
        },
      });
    });
  }

  async function fetchLeaderboard() {
    const myId = getMyId();
    if (!myId) throw new Error(t("f.notLoggedIn"));
    // опрашиваем все известные лиги, берём ту, где есть живой рейтинг
    for (const lbId of LB_IDS) {
      const res = await lbFetch(
        "GET",
        `${LB_HOST}/${lbId}/users/${myId}?client_unlocked=true&get_reactions=true&_=${Date.now()}`,
      );
      if (res.status !== 200 || !res.body) continue;
      const raw = Array.isArray(res.body) ? res.body[0] : res.body;
      if (!raw || !raw.active || !raw.active.cohort || !raw.active.cohort.rankings) continue;
      const merged = Object.assign({}, raw.active);
      if (raw.user_id != null) merged.user_id = raw.user_id;
      if (raw.score != null) merged.score = raw.score;
      if (raw.tier != null) merged.tier = raw.tier;
      if (raw.is_demoted != null) merged.is_demoted = raw.is_demoted;
      if (raw.is_promoted != null) merged.is_promoted = raw.is_promoted;
      if (merged.cohort && merged.cohort.cohort_id) lbCohortId = merged.cohort.cohort_id;
      return merged;
    }
    return null;
  }

  function renderLeaderboard(data) {
    if (!els.lbList) return;
    els.lbList.innerHTML = "";
    const rankings = ((data && data.cohort && data.cohort.rankings) || []).slice();
    if (!rankings.length) {
      els.lbList.innerHTML = `<div class="dh-muted">${t("lb.noData")}</div>`;
      return;
    }
    const myId = String(getMyId() || "");
    // турнирные лиги (Quarterfinals…) имеют своё имя в cohort.league_id
    const cohortLeague = data && data.cohort && data.cohort.league_id;
    const tierName =
      cohortLeague ||
      (data && typeof data.tier === "number" && LEAGUE_TIERS[data.tier]
        ? LEAGUE_TIERS[data.tier]
        : "League");
    const myRankIdx = rankings.findIndex((u) => String(u.user_id) === myId);
    const myScore = myRankIdx >= 0 ? rankings[myRankIdx].score : 0;

    rankings.forEach((u, i) => {
      const row = document.createElement("div");
      const me = String(u.user_id) === myId;
      row.className = "dh-lb-row" + (me ? " me" : "");
      const gap = Number(u.score || 0) - myScore;
      const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "";
      const rankTxt = medal || (i + 1);
      let gapHtml = "";
      if (me) {
        gapHtml = `<span class="gap">${t("lb.you")}</span>`;
      } else {
        const g = gap > 0 ? "+" + gap : String(gap);
        const cls = gap > 0 ? "up" : gap < 0 ? "down" : "";
        gapHtml = `<span class="gap ${cls}">${g}</span>`;
      }
      row.innerHTML = `
        <span class="rank">${rankTxt}</span>
        <span class="name">${u.display_name || u.name || u.username || u.user_id}</span>
        <span class="score">${Number(u.score || 0)}</span>
        ${gapHtml}
        <span class="lb-acts">${leagueActionsHtml(u.user_id)}</span>`;
      els.lbList.appendChild(row);
      bindLeagueRowActions(row);
    });

    const prom = rankings.slice(0, 10).some((u) => String(u.user_id) === myId);
    setLbStatus(
      t("lb.summary", {
        tier: tierName,
        rank: myRankIdx >= 0 ? myRankIdx + 1 : "—",
        xp: myScore,
      }) +
        (data && data.is_promoted ? t("lb.promo") : "") +
        (data && data.is_demoted ? t("lb.demo") : ""),
    );
    updateAddAllBtn();
  }

  // ========== ЛИГА: заявки в друзья ==========
  // Социальные связи для статусов строк: обновляются при открытии «Лиги»
  // и по кнопке «Таблица», дальше читаются из кеша.
  let leagueSocial = { following: null, followers: null, at: 0, loading: false };
  let lastLbData = null;   // последний ответ fetchLeaderboard
  let lastLbUsers = null;  // Map: username / display_name (lower) → userId
  let lbUsersLoading = false;
  let lbUsersLastTry = 0;
  let lbSiteRefresh = null; // назначается хуком страницы (injectGaps)

  async function refreshLeagueSocial(force) {
    // без force — не чаще одного запроса в минуту (защита от тесного цикла и лишней сети);
    // force — явное обновление после действий пользователя, паузу игнорируем
    if (leagueSocial.loading) return null;
    if (!force && Date.now() - (leagueSocial.at || 0) < 60000) return null;
    leagueSocial.loading = true;
    leagueSocial.at = Date.now();
    try {
      const me = await getMe();
      if (!me || !me.id) {
        leagueSocial.loading = false;
        return null;
      }
      const [following, followers] = await Promise.all([
        fetchUserList(me.id, "following"),
        fetchUserList(me.id, "followers"),
      ]);
      leagueSocial = {
        following: new Set(following.map((u) => String(u.userId))),
        followers: new Set(followers.map((u) => String(u.userId))),
        at: Date.now(),
        loading: false,
      };
    } catch (e) {
      leagueSocial.loading = false;
      return null;
    }
    return leagueSocial;
  }

  // Освежение статусов при возврате во вкладку / на странице профиля.
  // Сам refreshLeagueSocial не чаще раза в минуту — сеть не молотится.
  function refreshLeagueSocialIfStale(force) {
    try {
      refreshLeagueSocial(force).then((r) => {
        if (!r) return;
        try { if (lbSiteRefresh) lbSiteRefresh(); } catch (e) {}
        try {
          if (lastLbData && els.lbList && els.lbList.children.length) {
            renderLeaderboard(lastLbData);
          }
        } catch (e) {}
      });
    } catch (e) {}
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshLeagueSocialIfStale();
  });

  function leagueStateOf(id) {
    id = String(id);
    if (!leagueSocial.following) return "unknown";
    if (!leagueSocial.following.has(id)) return "none";
    return leagueSocial.followers.has(id) ? "mutual" : "oneway";
  }

  function leagueNameOf(id) {
    id = String(id);
    const rws = (lastLbData && lastLbData.cohort && lastLbData.cohort.rankings) || [];
    for (const r of rws) {
      if (String(r.user_id) === id) return r.display_name || r.name || r.username || id;
    }
    return id;
  }

  // Кнопки состояния строки: ➕ заявка / ❌ не подписаны + ✕ / ✅ взаимно.
  // Иконки — те же, что во вкладке «Друзья» (❌ Не подписаны / ✅ Взаимно).
  function leagueActionsHtml(id) {
    id = String(id);
    const myId = String(getMyId() || "");
    if (myId && myId === id) return ""; // свою строку не трогаем
    const st = leagueStateOf(id);
    if (st === "unknown") return ""; // статусы ещё не подтянуты
    if (st === "mutual") {
      return '<button type="button" class="dh-btn dh-lb-state" data-lb-unf="' + id + '" title="' + t("friends.fMutual") + '">✅</button>';
    }
    if (st === "oneway") {
      // один крестик: состояние «не подписаны» и действие отписки
      return '<button type="button" class="dh-btn dh-btn-danger dh-lb-state" data-lb-unf="' + id + '" title="' + t("lb.unfTitle") + '">✕</button>';
    }
    return '<button type="button" class="dh-btn dh-lb-state" data-lb-add="' + id + '" title="' + t("lb.addTitle") + '">➕</button>';
  }

  // клики по кнопкам строк — и в панели, и на сайте
  function bindLeagueRowActions(scope) {
    scope.addEventListener("click", async (e) => {
      const addBtn = e.target.closest("[data-lb-add]");
      const unfBtn = e.target.closest("[data-lb-unf]");
      if (!addBtn && !unfBtn) return;
      // строка сайта — это <a>, не даём клику перейти по ссылке
      e.preventDefault();
      e.stopPropagation();
      const btn = addBtn || unfBtn;
      const id = String(btn.getAttribute(addBtn ? "data-lb-add" : "data-lb-unf"));
      btn.disabled = true;
      try {
        if (addBtn) await leagueFollowOne(id);
        else await leagueUnfollowOne(id);
      } finally {
        btn.disabled = false;
      }
      if (lastLbData) renderLeaderboard(lastLbData);
      if (lbSiteRefresh) {
        try { lbSiteRefresh(); } catch (e2) {}
      }
    });
  }

  async function leagueFollowOne(id) {
    const name = leagueNameOf(id);
    const ok = await followUser(id);
    if (!ok) {
      showToast(t("lb.sendFail"), true);
      return false;
    }
    if (leagueSocial.following) leagueSocial.following.add(String(id));
    logAction({ type: "follow", ids: [String(id)], name });
    showToast(t("lb.sent"));
    return true;
  }

  async function leagueUnfollowOne(id) {
    const name = leagueNameOf(id);
    const okGo = await showConfirm(t("lb.unfAsk", { u: name }), t("lb.unfTitle"));
    if (!okGo) return false;
    const ok = await unfollowUser(id);
    if (!ok) {
      showToast(t("lb.sendFail"), true);
      return false;
    }
    if (leagueSocial.following) leagueSocial.following.delete(String(id));
    if (leagueSocial.followers) leagueSocial.followers.delete(String(id));
    logAction({ type: "unfollow", ids: [String(id)], name });
    showToast(t("lb.unfDone"));
    return true;
  }

  // Модалка с несколькими кнопками (выбор: от кого отписаться).
  function showChoice(message, title, choices) {
    return new Promise((resolve) => {
      if (!shadow) {
        resolve(null);
        return;
      }
      const theme = DATA.settings.theme || "win95";
      const overlay = document.createElement("div");
      overlay.className = "dh-confirm-overlay dh-theme-" + theme;
      overlay.innerHTML = `
        <div class="dh-confirm-box">
          <div class="dh-confirm-title"></div>
          <div class="dh-confirm-body"></div>
          <div class="dh-confirm-actions"></div>
        </div>
      `;
      overlay.querySelector(".dh-confirm-title").textContent = title || "";
      overlay.querySelector(".dh-confirm-body").textContent = message;
      const acts = overlay.querySelector(".dh-confirm-actions");
      const done = (val) => {
        overlay.remove();
        resolve(val);
      };
      for (const c of choices) {
        const b = document.createElement("button");
        b.className = "dh-btn" + (c.danger ? " dh-btn-danger" : "");
        b.textContent = c.label;
        b.addEventListener("click", () => done(c.id));
        acts.appendChild(b);
      }
      const cancel = document.createElement("button");
      cancel.className = "dh-btn";
      cancel.textContent = t("ui.cancel");
      cancel.addEventListener("click", () => done(null));
      acts.appendChild(cancel);
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) done(null);
      });
      shadow.appendChild(overlay);
    });
  }

  // Режим кнопки «Добавить всех» / «Отписаться от всех» считается по состоянию:
  // есть кого добавлять → добавление; добавлять некого, но есть подписанные → отписка.
  function updateAddAllBtn() {
    const btn = els.lbAddAll;
    if (!btn) return;
    const rankings = (lastLbData && lastLbData.cohort && lastLbData.cohort.rankings) || [];
    const myId = String(getMyId() || "");
    let canAdd = 0;
    let canUnf = 0;
    if (rankings.length && leagueSocial.following) {
      for (const u of rankings) {
        if (String(u.user_id) === myId) continue;
        const st = leagueStateOf(u.user_id);
        if (st === "none") canAdd++;
        else if (st !== "unknown") canUnf++;
      }
    }
    if (canAdd) {
      btn.disabled = false;
      btn.textContent = t("lb.massAdd") + " (" + canAdd + ")";
      btn.classList.remove("dh-btn-danger");
    } else if (canUnf) {
      btn.disabled = false;
      btn.textContent = t("lb.massUnf") + " (" + canUnf + ")";
      btn.classList.add("dh-btn-danger");
    } else {
      btn.disabled = true;
      btn.textContent = t("lb.massAdd");
      btn.classList.remove("dh-btn-danger");
    }
  }

  async function onLeagueMass() {
    const rankings = ((lastLbData && lastLbData.cohort && lastLbData.cohort.rankings) || []).slice();
    const myId = String(getMyId() || "");
    if (!rankings.length || !leagueSocial.following) {
      showToast(t("lb.needTable"), true);
      return;
    }
    const mine = rankings.filter((u) => String(u.user_id) !== myId);
    const toAdd = mine.filter((u) => leagueStateOf(u.user_id) === "none");
    const toUnfAll = mine.filter((u) => {
      const st = leagueStateOf(u.user_id);
      return st === "oneway" || st === "mutual";
    });
    const toUnfNonf = mine.filter((u) => leagueStateOf(u.user_id) === "oneway");
    const delay = Math.max(150, DATA.settings.requestDelay || 350);

    if (toAdd.length) {
      const okGo = await showConfirm(t("lb.massAddAsk", { n: toAdd.length }), t("lb.massAdd"));
      if (!okGo) return;
      const ids = [];
      let ok = 0;
      for (let i = 0; i < toAdd.length; i++) {
        setLbStatus(t("lb.massProgress", { i: i + 1, n: toAdd.length }));
        const success = await followUser(toAdd[i].user_id);
        if (success) {
          ok++;
          ids.push(String(toAdd[i].user_id));
          if (leagueSocial.following) leagueSocial.following.add(String(toAdd[i].user_id));
        }
        await new Promise((r) => setTimeout(r, delay + Math.floor(Math.random() * 250)));
      }
      logAction({ type: "follow_mass", ids, name: t("lb.massAdd") + " (" + ok + ")" });
      if (lastLbData) renderLeaderboard(lastLbData);
      setLbStatus(t("lb.massDone", { ok, n: toAdd.length }));
      showToast(t("lb.massDone", { ok, n: toAdd.length }));
      return;
    }

    if (!toUnfAll.length) {
      showToast(t("lb.massAddNone"));
      return;
    }
    // выбор: отписаться от всех из лиги или только от неподписанных
    const choice = await showChoice(t("lb.massUnfAsk"), t("lb.massUnf"), [
      { id: "all", label: t("lb.massUnfAll") + " (" + toUnfAll.length + ")", danger: true },
      { id: "nonf", label: t("lb.massUnfNonf") + " (" + toUnfNonf.length + ")", danger: true },
    ]);
    if (!choice) return;
    const targets = choice === "all" ? toUnfAll : toUnfNonf;
    if (!targets.length) {
      showToast(t("lb.massUnfNone"));
      return;
    }
    const ids = [];
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setLbStatus(t("lb.massProgress", { i: i + 1, n: targets.length }));
      const success = await unfollowUser(targets[i].user_id);
      if (success) {
        ok++;
        ids.push(String(targets[i].user_id));
        if (leagueSocial.following) leagueSocial.following.delete(String(targets[i].user_id));
        if (leagueSocial.followers) leagueSocial.followers.delete(String(targets[i].user_id));
      }
      await new Promise((r) => setTimeout(r, delay + Math.floor(Math.random() * 250)));
    }
    logAction({ type: "unfollow_mass", ids, name: t("lb.massUnf") + " (" + ok + ")" });
    if (lastLbData) renderLeaderboard(lastLbData);
    setLbStatus(t("lb.massDone", { ok, n: targets.length }));
    showToast(t("lb.massDone", { ok, n: targets.length }));
  }

  // Карта username / display_name → userId из последних данных лиги (для кнопок на сайте)
  async function ensureLbUsers() {
    if (lastLbUsers) return lastLbUsers;
    if (lbUsersLoading) return null;
    // защита от тесного цикла: повтор не чаще раза в минуту
    if (Date.now() - lbUsersLastTry < 60000) return null;
    lbUsersLoading = true;
    lbUsersLastTry = Date.now();
    try {
      const data = lastLbData || (await fetchLeaderboard());
      // НЕ переносим данные в lastLbData: иначе «Лига» показывала бы
      // таблицу без нажатия «Таблица»
      const map = new Map();
      const rws = (data && data.cohort && data.cohort.rankings) || [];
      for (const r of rws) {
        const id = String(r.user_id);
        if (r.username) map.set(String(r.username).toLowerCase(), id);
        const dn = r.display_name || r.name;
        if (dn) map.set(String(dn).toLowerCase(), id);
      }
      lastLbUsers = map;
    } catch (e) {
      /* кеш остаётся пустым */
    } finally {
      lbUsersLoading = false;
    }
    return lastLbUsers;
  }

  // ID участника из строки лидерборда на сайте (ссылка ведёт на профиль)
  function leagueIdForRow(el) {
    const href = el.getAttribute("href") || "";
    let m = href.match(/\/profile\/(\d+)/);
    if (m) return m[1];
    m = href.match(/\/profile\/([^/?#]+)/);
    const byHref = m ? decodeURIComponent(m[1]).toLowerCase() : "";
    if (lastLbUsers) {
      if (byHref && lastLbUsers.has(byHref)) return lastLbUsers.get(byHref);
      const key = (el.textContent || "").trim().toLowerCase();
      if (key && lastLbUsers.has(key)) return lastLbUsers.get(key);
      // имя внутри строки (текст склеен со счётом) — ищем вхождение
      for (const [k, v] of lastLbUsers) {
        if (k && key.indexOf(k) !== -1) return v;
      }
      if (byHref) return null;
    }
    return null;
  }

  // Кнопки заявок на странице сайта; состояние — из кеша, видны постоянно
  function injectLeagueActions(rows) {
    if (!leagueSocial.following) {
      if (!leagueSocial.loading) {
        // перерисовываем только при успехе — иначе получится тесный цикл
        refreshLeagueSocial().then((r) => {
          try { if (r && lbSiteRefresh) lbSiteRefresh(); } catch (e) {}
        });
      }
      return;
    }
    if (!lastLbUsers) {
      ensureLbUsers().then((m) => {
        try { if (m && lbSiteRefresh) lbSiteRefresh(); } catch (e) {}
      });
      return;
    }
    const myId = String(getMyId() || "");
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i];
      const id = String(leagueIdForRow(el) || "");
      const old = el.querySelector(".dh-lb-act");
      if (!id || id === myId) {
        if (old) old.remove();
        continue;
      }
      const st = leagueStateOf(id);
      // идемпотентно: пока состояние прежнее — DOM не трогаем
      if (old && old.getAttribute("data-lb-st") === st) continue;
      if (old) old.remove();
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "dh-lb-act";
      chip.setAttribute("data-lb-st", st);
      chip.textContent = st === "mutual" ? "✅" : st === "oneway" ? "✕" : "➕";
      chip.title = st === "mutual" ? t("friends.fMutual") : st === "oneway" ? t("lb.unfTitle") : t("lb.addTitle");
      chip.setAttribute(st === "none" ? "data-lb-add" : "data-lb-unf", id);
      // стиль один в один с бейджем разрыва (кнопка дополнительно наследует шрифт)
      chip.style.cssText =
        "margin-left:8px;padding:1px 6px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;vertical-align:middle;cursor:pointer;border:none;font-family:inherit;line-height:inherit;" +
        (st === "oneway"
          ? "background:rgba(192,57,43,0.12);color:#B02A1E;"
          : "background:rgba(88,204,2,0.15);color:#1F7A1F;");
      bindLeagueRowActions(chip);
      el.appendChild(chip);
    }
  }

  async function loadLeague() {
    const btn = els.lbLoad;
    if (btn) btn.disabled = true;
    setLbStatus(t("lb.loading"));
    try {
      const data = await fetchLeaderboard();
      if (!data) {
        setLbStatus(t("lb.noLeague"));
        els.lbList.innerHTML =
          `<div class="dh-muted">${t("lb.notIn")}</div>`;
        lastLbData = null;
        updateAddAllBtn();
        return;
      }
      lastLbData = data;
      // статусы подписок: подтягиваем при загрузке таблицы (внутри — пауза 60с)
      await refreshLeagueSocial(true);
      renderLeaderboard(data);
    } catch (e) {
      setLbStatus(t("f.error", { msg: e && e.message }));
      showToast(t("lb.error"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function joinLeague() {
    const btn = els.lbJoin;
    if (btn) btn.disabled = true;
    setLbStatus(t("lb.joining"));
    try {
      const myId = getMyId();
      // если social выключен — временно включаем
      let wasPrivate = false;
      try {
        const pr = await lbFetch(
          "GET",
          `https://www.duolingo.com/2023-05-23/users/${myId}/privacy-settings?fields=privacySettings`,
        );
        if (pr.status === 200 && pr.body) {
          const soc = (pr.body.privacySettings || []).find(
            (s) => s.id === "disable_social",
          );
          wasPrivate = soc ? !!soc.enabled : false;
        }
      } catch {}
      if (wasPrivate) {
        await lbFetch(
          "PATCH",
          `https://www.duolingo.com/2023-05-23/users/${myId}/privacy-settings?fields=privacySettings`,
          { DISABLE_SOCIAL: false },
        );
        await new Promise((r) => setTimeout(r, 2000));
      }

      // лёгкий XP, чтобы попасть в лигу
      await sessionRequest("POST", "https://www.duolingo.com/2017-06-30/sessions", {
        challengeTypes: [],
        fromLanguage: "en",
        learningLanguage: "en",
        type: "GLOBAL_PRACTICE",
      }).catch(() => {});

      if (wasPrivate) {
        await lbFetch(
          "PATCH",
          `https://www.duolingo.com/2023-05-23/users/${myId}/privacy-settings?fields=privacySettings`,
          { DISABLE_SOCIAL: true },
        );
      }
      setLbStatus(t("lb.checkTable"));
      showToast(t("lb.joinSent"));
      await loadLeague();
    } catch (e) {
      setLbStatus(t("f.error", { msg: e && e.message }));
      showToast(t("lb.joinFailed"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function farmLeague() {
    if (lbRunning) return;
    const targetRank = Math.max(
      1,
      Math.min(100, parseInt(els.lbTarget && els.lbTarget.value, 10) || 3),
    );
    lbRunning = true;
    if (els.lbFarm) els.lbFarm.disabled = true;
    setLbStatus(t("lb.farmTo", { n: targetRank }));

    try {
      let lastScore = null; // счёт до прогона — разница и есть накрученный XP
      let joins = 0;
      let fails = 0;
      while (lbRunning) {
        const data = await fetchLeaderboard();
        if (!data) {
          if (joins < 3) {
            joins++;
            setLbStatus(t("lb.noLeagueJoin"));
            await joinLeague();
            await new Promise((r) => setTimeout(r, 3000));
            continue;
          }
          setLbStatus(t("lb.joinMiss"));
          break;
        }
        fails = 0;
        const rankings = data.cohort.rankings || [];
        const myId = String(getMyId() || "");
        const meIdx = rankings.findIndex((u) => String(u.user_id) === myId);
        const me = meIdx >= 0 ? rankings[meIdx] : null;
        const myRank = meIdx + 1;
        // цель — обогнать того, кто сейчас на целевом месте (+50 XP)
        const targetPerson = rankings[targetRank - 1] || null;
        const myScore = me ? Number(me.score || 0) : 0;
        if (lastScore !== null && myScore > lastScore) {
          logFarmXp(myScore - lastScore);
        }
        lastScore = myScore;
        const targetScore =
          targetPerson && String(targetPerson.user_id) !== myId
            ? Number(targetPerson.score || 0) + 50
            : myScore + 50;

        renderLeaderboard(data);
        if (me && (myScore >= targetScore || (myRank > 0 && myRank <= targetRank))) {
          setLbStatus(t("lb.goal", { n: myRank }));
          showToast(t("lb.goalToast", { n: myRank }));
          break;
        }

        setLbStatus(
          t("lb.farmProgress", { rank: myRank || "—", target: targetScore, score: myScore }),
        );
        // накрутка XP через stories
        const langs = await getMeLanguages();
        const res = await new Promise((resolve) => {
          GM_xmlhttpRequest({
            method: "POST",
            url: "https://stories.duolingo.com/api2/stories/fr-en-le-passeport/complete",
            headers: {
              "Content-Type": "application/json",
              accept: "application/json",
              authorization: "Bearer " + (getToken() || ""),
            },
            data: JSON.stringify({
              awardXp: true,
              completedBonusChallenge: true,
              fromLanguage: "fr",
              learningLanguage: "en",
              hasXpBoost: false,
              isLegendaryMode: true,
            }),
            timeout: 20000,
            onload(r) {
              resolve({ status: r.status });
            },
            onerror() {
              resolve({ status: 0 });
            },
            ontimeout() {
              resolve({ status: 0 });
            },
          });
        });
        if (res.status !== 200) {
          fails++;
          if (fails >= 5) {
            setLbStatus(t("lb.tooManyErrors"));
            break;
          }
          await new Promise((r) => setTimeout(r, 2500));
        }
        await new Promise((r) => setTimeout(r, 500 + Math.floor(Math.random() * 500)));
      }
    } catch (e) {
      setLbStatus(t("f.error", { msg: e && e.message }));
    } finally {
      lbRunning = false;
      if (els.lbFarm) els.lbFarm.disabled = false;
    }
  }

  function stopLeagueFarm() {
    lbRunning = false;
    showToast(t("lb.farmStopped"));
  }

  // ========== Список друзей ==========
  var friendsCache = null;

  function resetLiveCaches() {
    friendsCache = null;
    monthlyCache = null;
    questCache = null;
  }

  /** Метки стартового состояния (нужны и в syncSwitches, и в bindEvents). */
  const startLabels = {
    remember: t("set.start.remember"),
    closed: t("set.start.closed"),
    min: t("set.start.min"),
    open: t("set.start.open"),
  };

  /** Синхронизирует тумблеры и числовые поля с DATA.settings. */
  function syncSwitches() {
    if (!els || !els.setAuto) return;
    els.setAuto.classList.toggle("on", !!DATA.settings.autoCheck);
    els.setBadge.classList.toggle("on", !!DATA.settings.showBadge);
    if (els.setStartText) {
      els.setStartText.textContent =
        startLabels[DATA.settings.startState] || startLabels.remember;
    }
    if (els.setLangText) {
      els.setLangText.textContent = uiLang() === "en" ? "English" : "Русский";
    }
    if (els.setCache) els.setCache.value = DATA.settings.cacheMinutes;
    if (els.setDelay) els.setDelay.value = DATA.settings.requestDelay;
    if (els.setNotify) els.setNotify.value = DATA.settings.notifyHideSec || 5;
    if (els.setLbGap) els.setLbGap.value = DATA.settings.lbGapRefresh || 2;
    if (els.setInactive) els.setInactive.value = DATA.settings.inactiveDays;
    if (els.setFreeSuper) els.setFreeSuper.classList.toggle("on", !!DATA.settings.freeSuper);
    if (els.setStreakSaver) els.setStreakSaver.classList.toggle("on", !!DATA.settings.streakSaver);
    if (els.setAutoDaily) els.setAutoDaily.classList.toggle("on", !!DATA.settings.autoDailyQuest);
    if (els.setShowAds) els.setShowAds.classList.toggle("on", DATA.settings.showAds !== false);
  }

  /** Обновляет UI после смены аккаунта (тема, позиция, списки). */
  /** Список аккаунтов в блоке «Мой аккаунт». */
  function renderAccounts() {
    const box = shadow && shadow.querySelector("#dh-acc-list");
    if (!box) return;
    const store = DATA._store || { accounts: {} };
    const accounts = store.accounts || {};
    const curId = DATA._accountId || currentAccountId();
    const ids = Object.keys(accounts).filter((k) => k !== "anon");
    box.innerHTML = "";
    if (!ids.length) {
      box.innerHTML = `<div class="dh-muted">${t("acc.noSaved")}</div>`;
      return;
    }
    for (const id of ids) {
      const a = accounts[id];
      const name = a.label || (a.me && a.me.username) || a.username || id;
      const isCur = id === curId;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:8px;padding:5px 0";
      row.innerHTML = `
        <div style="flex:1;min-width:0;${isCur ? "font-weight:700" : ""}">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px">${name}${isCur ? " ✓" : ""} <span style="opacity:0.5;font-weight:400;font-size:10px">· id: ${id}</span></div>
          ${isCur ? '<div id="dh-tg-link-status" style="font-size:10px;opacity:0.7;margin-top:1px"></div>' : ""}
        </div>
        ${isCur
          ? '<button class="dh-btn" id="dh-tg-link-btn" style="padding:3px 10px;font-size:10px;flex-shrink:0">…</button>'
          : `<button class="dh-btn" data-switch="${id}" style="padding:3px 10px;font-size:10px;flex-shrink:0">${t("acc.switchBtn")}</button>`}`;
      const b = row.querySelector("[data-switch]");
      if (b) {
        b.addEventListener("click", () => switchToAccount(id));
      }
      box.appendChild(row);

      // обработчик кнопки Telegram — только у активного профиля
      if (isCur) {
        const linkBtn = row.querySelector("#dh-tg-link-btn");
        const linkStatus = row.querySelector("#dh-tg-link-status");
        if (linkBtn) {
          linkBtn.addEventListener("click", () => {
            if (linkBtn.dataset.mode === "unlink") {
              unlinkTelegram(id, linkBtn, linkStatus);
            } else {
              startTelegramLink(linkBtn, linkStatus);
            }
          });
        }
        checkLinkStatus(id, linkBtn, linkStatus);
      }
    }
    renderDashboard();
  }

  // ========== Приватность ==========
  // ========== Приватность ==========
  const PRIVACY_SETTINGS = [
    { id: "disable_social", label: t("priv.disable_social"), desc: t("priv.disable_social.desc") },
    { id: "disable_leaderboards", label: t("priv.disable_leaderboards"), desc: t("priv.disable_leaderboards.desc") },
    { id: "disable_friends_quests", label: t("priv.disable_friends_quests"), desc: t("priv.disable_friends_quests.desc") },
    { id: "disable_shared_streak", label: t("priv.disable_shared_streak"), desc: t("priv.disable_shared_streak.desc") },
    { id: "disable_kudos", label: t("priv.disable_kudos"), desc: t("priv.disable_kudos.desc") },
    { id: "disable_clubs", label: t("priv.disable_clubs"), desc: t("priv.disable_clubs.desc") },
    { id: "disable_personalized_ads", label: t("priv.disable_personalized_ads"), desc: t("priv.disable_personalized_ads.desc") },
    { id: "disable_third_party_tracking", label: t("priv.disable_third_party_tracking"), desc: t("priv.disable_third_party_tracking.desc") },
    { id: "disable_stream", label: t("priv.disable_stream"), desc: t("priv.disable_stream.desc") },
    { id: "disable_profile_country", label: t("priv.disable_profile_country"), desc: t("priv.disable_profile_country.desc") },
    { id: "disable_mature_words", label: t("priv.disable_mature_words"), desc: t("priv.disable_mature_words.desc") },
    { id: "disable_feed_card_public_visibility", label: t("priv.disable_feed_card_public_visibility"), desc: t("priv.disable_feed_card_public_visibility.desc") },
  ];

  async function loadPrivacyStatus() {
    const myId = getMyId();
    if (!myId || !els.privacyList) return;
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "GET",
          url: `https://www.duolingo.com/2023-05-23/users/${myId}/privacy-settings?fields=privacySettings`,
          headers: { accept: "application/json" },
          timeout: 10000,
          onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      const list = (res && (res.privacySettings || (res.body && res.body.privacySettings))) || [];
      const map = {};
      if (Array.isArray(list)) {
        for (const x of list) map[x.id] = !!x.enabled;
      }
      DATA.privacySnapshot = map;
      renderPrivacyList(map);
    } catch {
      els.privacyList.innerHTML = `<div class="dh-muted">${t("priv.loadError")}</div>`;
    }
  }

  function renderPrivacyList(stateMap) {
    if (!els.privacyList) return;
    els.privacyList.innerHTML = "";
    for (const item of PRIVACY_SETTINGS) {
      const isOn = !!stateMap[item.id];
      const row = document.createElement("div");
      row.className = "dh-setting-row";
      row.style.borderBottom = "none";
      row.style.padding = "3px 0";
      row.innerHTML = `
        <div class="dh-setting-label" style="min-width:0">
          <div style="font-size:11px">${item.label}</div>
          <small>${item.desc}</small>
        </div>
        <div class="dh-switch${isOn ? " on" : ""}" data-privacy="${item.id}"></div>`;
      const sw = row.querySelector("[data-privacy]");
      if (sw) {
        sw.addEventListener("click", async () => {
          const currentlyOn = sw.classList.contains("on");
          const newVal = !currentlyOn;
          sw.style.opacity = "0.5";
          const ok = await setPrivacyValue(item.id, newVal);
          sw.style.opacity = "";
          if (ok) {
            sw.classList.toggle("on", newVal);
            showToast(item.label + (newVal ? t("priv.on") : t("priv.off")));
          } else {
            showToast(t("priv.saveError", { label: item.label }), true);
          }
        });
      }
      els.privacyList.appendChild(row);
    }
  }

  async function setPrivacyValue(settingId, enabled) {
    const myId = getMyId();
    if (!myId) return false;
    try {
      const status = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "PATCH",
          url: `https://www.duolingo.com/2023-05-23/users/${myId}/privacy-settings?fields=privacySettings`,
          headers: { accept: "application/json", "content-type": "application/json" },
          data: JSON.stringify({ [settingId.toUpperCase()]: enabled }),
          timeout: 10000,
          onload(r) { resolve(r.status); },
          onerror() { resolve(0); },
          ontimeout() { resolve(0); },
        });
      });
      return status === 200 || status === 201;
    } catch {
      return false;
    }
  }

  // ========== Статистика аккаунта ==========
  // бан по профилю: сервер отвечает «403 banned» — скрипт гасится
  let accessBlocked = false;
  function markAccessBlocked() {
    if (accessBlocked) return;
    accessBlocked = true;
    try {
      for (const k of [
        "dh_protect_hearts", "dh_lesson_short", "dh_lesson_solver",
        "dh_stories_short", "dh_free_super", "dh_fake_xpboost",
      ]) {
        localStorage.removeItem(k);
      }
      sessionStorage.removeItem("dh_autopractice");
    } catch {}
    try {
      if (els && els.fab) els.fab.style.display = "none";
      if (els && els.badge) els.badge.style.display = "none";
    } catch {}
    try {
      const bn = document.createElement("div");
      bn.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#b3402f;color:#fff;font:600 13px/1.4 sans-serif;text-align:center;padding:8px 12px;";
      bn.textContent = "🚫 Duolingo Helper: доступ закрыт — аккаунт забанен";
      document.documentElement.appendChild(bn);
    } catch {}
  }

  // ========== РЕКЛАМА (модалка снизу, контент с сервера) ==========
  let adRotateTimer = 0;

  function hideAdBar() {
    try {
      clearInterval(adRotateTimer);
      adRotateTimer = 0;
      // плашка может жить в Shadow DOM панели — document.getElementById её не видит
      const hosts = [
        document.getElementById(HOST_ID),
        document.documentElement,
      ].filter(Boolean);
      for (const h of hosts) {
        const scopes = [h.shadowRoot, h];
        for (const s of scopes) {
          if (!s || !s.querySelector) continue;
          const n = s.querySelector("#dh-adbar");
          if (n) n.remove();
        }
      }
    } catch {}
  }

  function maybeShowAd() {
    if (accessBlocked) return;
    // тумблер «Показывать рекламу» выключен — не мешаем
    if (DATA.settings && DATA.settings.showAds === false) return;
    const myId = getMyId();
    if (!myId) return;
    GM_xmlhttpRequest({
      method: "GET",
      url: BOT_API + "/api/ads?duolingoUserId=" + encodeURIComponent(myId) + "&lang=" + encodeURIComponent(uiLang()),
      timeout: 8000,
      onload(r) {
        try {
          if (r.status === 403) {
            const bd = JSON.parse(r.responseText || "null");
            if (bd && bd.error === "banned") markAccessBlocked();
            return;
          }
          const d = JSON.parse(r.responseText || "null");
          const ads = (d && d.ads) || [];
          if (!ads.length) return;
          renderAdBar(ads, !!(d && d.rotate), Number(d && d.rotateSec) || 10);
        } catch {}
      },
    });
  }

  function countAdImpression(id) {
    if (!id) return;
    GM_xmlhttpRequest({
      method: "POST",
      url: BOT_API + "/api/ads/impression",
      headers: { "content-type": "application/json" },
      data: JSON.stringify({ id: Number(id) }),
      timeout: 5000,
    });
  }

  function renderAdBar(ads, rotate, rotateSec) {
    hideAdBar();
    const host = document.getElementById(HOST_ID) || document.documentElement;
    const shadowRoot = host.shadowRoot || host;
    const bar = document.createElement("div");
    bar.id = "dh-adbar";
    bar.className = "dh-adbar dh-theme-" + ((DATA.settings && DATA.settings.theme) || "win95");
    bar.innerHTML = `
      <div class="dh-ad-img"></div>
      <div class="dh-ad-body">
        <div class="dh-ad-title"></div>
        <div class="dh-ad-desc"></div>
      </div>
      <div class="dh-ad-actions">
        <a class="dh-ad-link" target="_blank" rel="noopener"></a>
        <button class="dh-ad-x" data-ad="skip">✕</button>
      </div>
      <button class="dh-ad-snooze" data-ad="snooze"></button>`;

    let idx = 0;
    function showAd(i) {
      const ad = ads[i];
      if (!ad) return;
      const imgBox = bar.querySelector(".dh-ad-img");
      if (ad.imageDataUrl) {
        imgBox.innerHTML = "";
        const img = document.createElement("img");
        img.alt = "";
        img.src = ad.imageDataUrl;
        imgBox.appendChild(img);
      } else {
        imgBox.innerHTML = "";
      }
      bar.querySelector(".dh-ad-title").textContent = String(ad.title || "");
      bar.querySelector(".dh-ad-desc").textContent = String(ad.desc || "");
      const link = bar.querySelector(".dh-ad-link");
      link.textContent = String(ad.linkLabel || t("ad.open"));
      link.href = ad.id ? BOT_API + "/api/ads/go?id=" + Number(ad.id) : String(ad.link || "#");
      countAdImpression(ad.id);
    }

    const skipBtn = bar.querySelector('[data-ad="skip"]');
    const snoozeBtn = bar.querySelector('[data-ad="snooze"]');
    skipBtn.title = t("ad.skip");
    snoozeBtn.textContent = t("ad.snooze");
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-ad]");
      if (!b) return;
      if (b.dataset.ad === "skip") {
        hideAdBar();
        return;
      }
      if (b.dataset.ad === "snooze") {
        hideAdBar();
        GM_xmlhttpRequest({
          method: "POST",
          url: BOT_API + "/api/ads/snooze",
          headers: { "content-type": "application/json" },
          data: JSON.stringify({ duolingoUserId: myIdSafe() }),
          timeout: 5000,
        });
      }
    });
    if (shadowRoot !== document.documentElement) shadowRoot.appendChild(bar);
    else document.documentElement.appendChild(bar);

    showAd(0);
    // автосмена креативов внутри плашки
    if (rotate && ads.length > 1) {
      const sec = Math.max(3, Math.min(300, rotateSec || 10));
      adRotateTimer = setInterval(() => {
        if (!bar.isConnected) {
          clearInterval(adRotateTimer);
          adRotateTimer = 0;
          return;
        }
        idx = (idx + 1) % ads.length;
        showAd(idx);
      }, sec * 1000);
    }
  }

  function myIdSafe() {
    try {
      return getMyId() || "";
    } catch {
      return "";
    }
  }

  // экранирование для вставки в innerHTML (валюта/сумма)
  function escHtml(s) {
    return String(s == null ? "" : s)
      .split(String.fromCharCode(38)).join(String.fromCharCode(38) + "amp;")
      .split("<").join(String.fromCharCode(38) + "lt;")
      .split(">").join(String.fromCharCode(38) + "gt;")
      .split(String.fromCharCode(34)).join(String.fromCharCode(38) + "quot;");
  }

  async function collectStats() {
    const myId = getMyId();
    if (!myId) return;
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "GET",
          url: `https://www.duolingo.com/2017-06-30/users/${myId}?fields=totalXp,streak,streakData`,
          headers: { accept: "application/json" },
          timeout: 10000,
          onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      if (!res) return;
      const totalXp = res.totalXp ?? (res.body && res.body.totalXp) ?? null;
      const streak = res.streak ?? (res.body && res.body.streak) ?? null;
      if (totalXp === null) return;

      const stats = DATA.stats || { xpLog: [], leagueLog: [], lastSnapshot: null };
      const now = Date.now();
      const today = localDateStr(new Date(now));
      const last = stats.lastSnapshot;

      // хвост прошлого дня, ошибочно записанный на сегодня:
      // XP за сегодня есть, а серия сегодня не продлена — значит это вчерашние XP
      try {
        const sd = res.streakData || (res.body && res.body.streakData) || null;
        const lastExt = sd && sd.currentStreak && sd.currentStreak.lastExtendedDate;
        const tEntry = stats.xpLog.find((e) => e.date === today);
        if (tEntry && tEntry.xp > 0 && lastExt && lastExt < today) {
          const yd = new Date(now);
          yd.setDate(yd.getDate() - 1);
          const yDate = localDateStr(yd);
          const yEntry = stats.xpLog.find((e) => e.date === yDate);
          if (yEntry) yEntry.xp += tEntry.xp;
          else stats.xpLog.push({ date: yDate, xp: tEntry.xp });
          tEntry.xp = 0;
        }
      } catch {}

      // записываем XP за день (накапливаем разницу)
      if (last && last.totalXp != null) {
        const delta = Math.max(0, totalXp - last.totalXp);
        // разрыв через полночь — хвост прошлого дня, а не «сегодня»
        const lastDate = localDateStr(new Date(last.ts));
        const targetDate = lastDate !== today ? lastDate : today;
        const existing = stats.xpLog.find((e) => e.date === targetDate);
        if (existing) {
          existing.xp = Math.max(0, existing.xp + delta);
        } else if (delta > 0) {
          stats.xpLog.push({ date: targetDate, xp: delta });
        }
        // обрезаем до 90 дней
        const cutoff = localDateStr(new Date(now - 90 * 86400000));
        stats.xpLog = stats.xpLog.filter((e) => e.date >= cutoff);
      }
      // запись за сегодня нужна всегда (даже нулевая) — уходит в бота и
      // перетирает устаревшее значение прошлой логики
      if (!stats.xpLog.find((e) => e.date === today)) stats.xpLog.push({ date: today, xp: 0 });

      stats.lastSnapshot = { ts: now, totalXp, streak: streak ?? (last && last.streak) };
      DATA.stats = stats;
      saveData();
      if (typeof renderStats === "function") renderStats();
      // ник нужен боту уже в первой синхронизации; имя чужого слота не отправляем
      if (!DATA.me || String(DATA.me.id) !== myId || !DATA.me.username) { try { await getMe(true); } catch {} }
      // синхронизируем xpLog с сервером бота
      try {
        const sentXp = farmLog().xp.slice();
        const sentDays = farmLog().days.slice();
        GM_xmlhttpRequest({
          method: "POST",
          url: BOT_API + "/api/sync-stats",
          headers: { "content-type": "application/json" },
          data: JSON.stringify({
            duolingoUserId: myId,
            duolingoUsername: (DATA.me && String(DATA.me.id) === myId && DATA.me.username) || "",
            xpLog: stats.xpLog,
            totalXp,
            streak,
            excludeList: DATA.excludeList || [],
            scriptVersion: (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || "",
            build: BUILD_KIND,
            farmXp: sentXp,
            farmDays: sentDays,
            lang: uiLang(),
            streakSaver: pendingStreakSaverPush ? !!DATA.settings.streakSaver : undefined,
            autoDailyQuest: pendingAutoDailyPush ? !!DATA.settings.autoDailyQuest : undefined,
            // снимок настроек — для аналитики в админке (темы, тумблеры, привычки)
            settings: {
              theme: DATA.settings.theme || "win95",
              lang: uiLang(),
              startState: DATA.settings.startState || "remember",
              activitySort: DATA.settings.activitySort || "xp_desc",
              protectHearts: !!DATA.settings.protectHearts,
              lessonShortener: !!DATA.settings.lessonShortener,
              storiesShortener: !!DATA.settings.storiesShortener,
              freeSuper: !!DATA.settings.freeSuper,
              autoSolver: !!DATA.settings.autoSolver,
              fakeXpBoost: !!DATA.settings.fakeXpBoost,
              streakSaver: !!DATA.settings.streakSaver,
              autoDailyQuest: !!DATA.settings.autoDailyQuest,
              autoCheck: !!DATA.settings.autoCheck,
              showBadge: !!DATA.settings.showBadge,
            },
          }),
          timeout: 5000,
          onload(r) {
            if (r.status === 403) {
              try {
                const bd = JSON.parse(r.responseText || "null");
                if (bd && bd.error === "banned") markAccessBlocked();
              } catch {}
            }
            // действия бота → в историю (undo там), события подписок → в «Изменения»
            try {
              const d = JSON.parse(r.responseText || "null");
              if (d && Array.isArray(d.pendingActions)) mergeBotActions(d.pendingActions);
              if (d && Array.isArray(d.pendingChanges)) mergeBotChanges(d.pendingChanges);
              if (d && d.ok) pendingStreakSaverPush = false;
              if (d && d.ok) pendingAutoDailyPush = false;
              if (
                d &&
                typeof d.streakSaver === "boolean" &&
                Date.now() - streakSaverLocalTs > 30000 &&
                !!DATA.settings.streakSaver !== d.streakSaver
              ) {
                DATA.settings.streakSaver = d.streakSaver;
                saveData();
                if (els.setStreakSaver) els.setStreakSaver.classList.toggle("on", d.streakSaver);
              }
              if (
                d &&
                typeof d.autoDailyQuest === "boolean" &&
                !pendingAutoDailyPush &&
                !!DATA.settings.autoDailyQuest !== d.autoDailyQuest
              ) {
                DATA.settings.autoDailyQuest = d.autoDailyQuest;
                saveData();
                if (els.setAutoDaily) els.setAutoDaily.classList.toggle("on", d.autoDailyQuest);
              }
              // точные дни от бота (снимки «итога дня») — показываем те же цифры, что и в тг
              if (Array.isArray(d.days) && d.days.length) {
                for (const e of d.days) {
                  if (!e || !e.date) continue;
                  const v = Number(e.xp);
                  if (!Number.isFinite(v)) continue;
                  const ex = stats.xpLog.find((x) => x.date === e.date);
                  if (ex) ex.xp = v;
                  else stats.xpLog.push({ date: e.date, xp: v });
                }
                saveData();
                if (typeof renderStats === "function") renderStats();
              }
              // сервер принял журнал накруток — убираем только отправленное
              const fl = farmLog();
              fl.xp = fl.xp.filter((e) => sentXp.indexOf(e) === -1);
              fl.days = fl.days.filter((e) => sentDays.indexOf(e) === -1);
              saveData();
            } catch {}
          },
          onerror() {},
          ontimeout() {},
        });
      } catch {}
    } catch {}
  }

  function renderStats() {
    const stats = DATA.stats || { xpLog: [], leagueLog: [], lastSnapshot: null };
    const today = localDateStr();

    // сегодня / неделя
    const todayXp = stats.xpLog.find((e) => e.date === today);
    const weekAgo = localDateStr(new Date(Date.now() - 7 * 86400000));
    const weekXp = stats.xpLog.filter((e) => e.date >= weekAgo).reduce((s, e) => s + (e.xp || 0), 0);
    const streak = (stats.lastSnapshot && stats.lastSnapshot.streak) ?? "—";

    if (els.statToday) els.statToday.textContent = "+" + fmtNum(todayXp ? todayXp.xp : 0);
    if (els.statWeek) els.statWeek.textContent = "+" + fmtNum(weekXp);
    if (els.statStreak) els.statStreak.textContent = streak;

    // график 7 дней
    if (els.statChart) {
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = localDateStr(new Date(Date.now() - i * 86400000));
        const entry = stats.xpLog.find((e) => e.date === d);
        days.push({ date: d, xp: entry ? entry.xp : 0 });
      }
      const maxXp = Math.max(1, ...days.map((d) => d.xp));
      els.statChart.innerHTML = days.map((d) => {
        const pct = Math.round((d.xp / maxXp) * 100);
        const label = d.date.slice(8, 10);
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:2px">
          <div style="width:100%;height:${Math.max(3, pct * 0.3)}px;background:#58CC02;border-radius:2px 2px 0 0;opacity:${d.xp > 0 ? 1 : 0.2}"></div>
          <div style="font-size:8px;opacity:0.5">${label}</div>
        </div>`;
      }).join("");
    }

  }

  /** Линковка Telegram: генерация кода и показ ссылки. */
  async function startTelegramLink(btn, statusEl) {
    const myId = getMyId();
    if (!myId) { showToast(t("tglink.noAccount"), true); return; }
    const jwt = getToken();
    console.log("[TG-LINK] getToken() =", jwt ? "YES len=" + jwt.length : "NULL");
    btn.disabled = true;
    btn.textContent = "…";
    try {
      if (!DATA.me || String(DATA.me.id) !== myId || !DATA.me.username) { try { await getMe(true); } catch {} }
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "POST",
          url: BOT_API + "/api/link-code",
          headers: { "content-type": "application/json" },
          data: JSON.stringify({ duolingoUserId: myId, duolingoUsername: (DATA.me && String(DATA.me.id) === myId && DATA.me.username) || "", jwt: jwt }),
          timeout: 10000,
          onload(r) {
            if (r.status === 403) {
              try {
                const bd = JSON.parse(r.responseText || "null");
                if (bd && bd.error === "banned") markAccessBlocked();
              } catch {}
            }
            try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); }
          },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      if (!res || !res.deepLink) {
        btn.disabled = false;
        btn.textContent = t("tglink.linkBtn");
        if (statusEl) statusEl.textContent = t("tglink.serverDown");
        showToast(t("tglink.serverDownToast"), true);
        return;
      }
      // показываем ссылку и начинаем поллинг статуса
      if (statusEl) {
        statusEl.innerHTML =
          `<a href="${res.deepLink}" target="_blank" style="color:#58cc02;text-decoration:underline">${t("tglink.clickLink")}</a>`;
      }
      btn.textContent = t("tglink.waiting");
      showToast(t("tglink.openTg"));
      // поллинг статуса
      pollLinkStatus(myId, btn, statusEl);
    } catch {
      btn.disabled = false;
      btn.textContent = t("tglink.linkBtn");
      showToast(t("tglink.codeError"), true);
    }
  }

  /** Разовая проверка статуса привязки Telegram. */
  async function checkLinkStatus(duoId, btn, statusEl) {
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "GET",
          url: BOT_API + "/api/link-status?duolingoUserId=" + encodeURIComponent(duoId),
          timeout: 10000,
          onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve({ net: true }); } },
          onerror() { resolve({ net: true }); },
          ontimeout() { resolve({ net: true }); },
        });
      });
      if (res && res.net) {
        // сервер недоступен — не показываем ложное «не привязано»
        if (btn) {
          btn.textContent = t("tglink.linkBtn");
          btn.disabled = true;
          btn.dataset.mode = "link";
          btn.classList.remove("dh-btn-danger");
        }
        if (statusEl) statusEl.textContent = t("tglink.netError");
        return;
      }
      if (res && res.linked) {
        if (btn) {
          btn.textContent = t("tglink.unlinkBtn");
          btn.disabled = false;
          btn.dataset.mode = "unlink";
          btn.classList.add("dh-btn-danger");
        }
        if (statusEl) statusEl.textContent = t("tglink.linkedStatus", { u: res.tgUsername || "telegram" }) + (res.tgUserId ? " · id: " + res.tgUserId : "");
      } else {
        if (btn) {
          btn.textContent = t("tglink.linkedBtn");
          btn.disabled = false;
          btn.dataset.mode = "link";
          btn.classList.remove("dh-btn-danger");
        }
        if (statusEl) statusEl.textContent = "";
      }
    } catch {
      if (btn) { btn.textContent = t("tglink.linkedBtn"); btn.disabled = false; btn.dataset.mode = "link"; }
    }
  }

  /** Отвязка Telegram. */
  async function unlinkTelegram(duoId, btn, statusEl) {
    const ok = await showConfirm(
      t("tglink.unlinkConfirm"),
      t("tglink.unlinkTitle"),
    );
    if (!ok) return;
    btn.disabled = true;
    btn.textContent = "…";
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "POST",
          url: BOT_API + "/api/unlink",
          headers: { "content-type": "application/json" },
          data: JSON.stringify({ duolingoUserId: duoId }),
          timeout: 10000,
          onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      if (res && res.ok) {
        btn.textContent = t("tglink.linkedBtn");
        btn.disabled = false;
        btn.dataset.mode = "link";
        btn.classList.remove("dh-btn-danger");
        if (statusEl) statusEl.textContent = "";
        showToast(t("tglink.unlinkedToast"));
      } else {
        btn.textContent = t("tglink.unlinkBtn");
        btn.disabled = false;
        showToast(t("tglink.unlinkError"), true);
      }
    } catch {
      btn.textContent = t("tglink.unlinkBtn");
      btn.disabled = false;
      showToast(t("tglink.unlinkError"), true);
    }
  }

  /** Поллинг статуса привязки Telegram. */
  function pollLinkStatus(duoId, btn, statusEl, attempts) {
    attempts = attempts || 0;
    if (attempts > 60) {
      if (btn) { btn.textContent = t("tglink.linkBtn"); btn.disabled = false; }
      if (statusEl) statusEl.textContent = t("tglink.timeout");
      return;
    }
    setTimeout(async () => {
      try {
        const res = await new Promise((resolve) => {
          GM_xmlhttpRequest({
            method: "GET",
            url: BOT_API + "/api/link-status?duolingoUserId=" + encodeURIComponent(duoId),
            timeout: 10000,
            onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
            onerror() { resolve(null); },
            ontimeout() { resolve(null); },
          });
        });
        if (res && res.linked) {
          if (btn) {
            btn.textContent = t("tglink.unlinkBtn");
            btn.disabled = false;
            btn.dataset.mode = "unlink";
            btn.classList.add("dh-btn-danger");
          }
          if (statusEl) statusEl.textContent = t("tglink.linkedStatus", { u: res.tgUsername || "telegram" }) + (res.tgUserId ? " · id: " + res.tgUserId : "");
          showToast(t("tglink.linkedToast"));
          return;
        }
      } catch {}
      pollLinkStatus(duoId, btn, statusEl, attempts + 1);
    }, 3000);
  }

  /** Дашборд аккаунтов: карточки с информацией и удалением. */
  function renderDashboard() {
    const box = shadow && shadow.querySelector("#dh-acc-dashboard");
    if (!box) return;
    const store = DATA._store || { accounts: {} };
    const accounts = store.accounts || {};
    const curId = DATA._accountId || currentAccountId();
    const ids = Object.keys(accounts).filter((k) => k !== "anon");
    box.innerHTML = "";
    if (!ids.length) {
      box.innerHTML = `<div class="dh-muted">${t("acc.noAccounts")}</div>`;
      return;
    }
    for (const id of ids) {
      const a = accounts[id];
      const label = a.label || "";
      const name = label || (a.me && a.me.username) || a.username || "—";
      const displayName = (a.me && a.me.name) || "";
      const isCur = id === curId;
      const updated = a.updatedAt ? fmtTime(a.updatedAt) : "—";
      const hasJwt = !!a.jwt;
      // цветовая полоса: зелёная = активен (JWT есть и обновлён недавно), жёлтая = есть JWT но давно, красная = нет JWT
      const age = a.updatedAt ? (Date.now() - a.updatedAt) / 86400000 : 999;
      const statusColor = !hasJwt ? "#c0392b" : age < 7 ? "#58CC02" : age < 30 ? "#f39c12" : "#c0392b";
      const statusText = !hasJwt ? t("acc.noJwt") : age < 7 ? t("acc.active") : age < 30 ? t("acc.longAgo") : t("acc.inactive");

      const card = document.createElement("div");
      card.className = "dh-shop-card";
      card.style.height = "auto";
      card.style.padding = "0";
      card.style.alignItems = "flex-start";
      card.style.textAlign = "left";
      card.style.flexDirection = "column";
      card.style.overflow = "hidden";
      card.innerHTML = `
        <div style="width:100%;height:3px;background:${statusColor};flex-shrink:0"></div>
        <div style="width:100%;padding:10px;display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;align-items:center;gap:8px;width:100%">
            <div style="width:34px;height:34px;border-radius:50%;background:${isCur ? "#58CC02" : "#888"};color:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;flex-shrink:0">
              ${name.charAt(0).toUpperCase()}
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${name}${isCur ? " ✓" : ""}</div>
              ${displayName && displayName !== name ? `<div style="font-size:10px;opacity:0.6">${displayName}</div>` : ""}
            </div>
            ${isCur ? "" : `<button class="dh-btn dh-btn-danger" data-del="${id}" style="padding:3px 8px;font-size:10px;flex-shrink:0">✕</button>`}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;width:100%">
            <div style="flex:1;min-width:55px;background:rgba(128,128,128,0.08);border-radius:6px;padding:4px 6px">
              <div style="font-size:9px;opacity:0.6">🔥 Streak</div>
              <div style="font-size:13px;font-weight:700" data-streak="${id}">…</div>
            </div>
            <div style="flex:1;min-width:55px;background:rgba(128,128,128,0.08);border-radius:6px;padding:4px 6px">
              <div style="font-size:9px;opacity:0.6">⚡ XP</div>
              <div style="font-size:13px;font-weight:700" data-xp="${id}">…</div>
            </div>
            <div style="flex:1;min-width:55px;background:rgba(128,128,128,0.08);border-radius:6px;padding:4px 6px">
              <div style="font-size:9px;opacity:0.6">${t("acc.updated")}</div>
              <div style="font-size:10px;font-weight:600">${updated}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;width:100%;flex-wrap:wrap">
            <div style="font-size:9px;opacity:0.6;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">ID: ${id} · JWT: ${hasJwt ? "✓" : "✗"} · ${statusText}</div>
            <button class="dh-btn" data-open="${id}" style="padding:3px 8px;font-size:10px;flex-shrink:0" title="${t("acc.openProfile")}">👤</button>
            <button class="dh-btn" data-rename="${id}" style="padding:3px 8px;font-size:10px;flex-shrink:0" title="${t("acc.rename")}">✏</button>
            <button class="dh-btn" data-export="${id}" style="padding:3px 8px;font-size:10px;flex-shrink:0" title="${t("acc.exportHtml")}">📥</button>
            <button class="dh-btn" data-refresh="${id}" style="padding:3px 8px;font-size:10px;flex-shrink:0" title="${t("acc.refresh")}">🔄</button>
          </div>
        </div>`;
      box.appendChild(card);
      // подгрузка streak / XP
      loadAccountStats(id, card);
      // кнопки
      card.querySelector("[data-open]")?.addEventListener("click", () => {
        window.open("https://www.duolingo.com/profile/" + name, "_blank");
      });
      card.querySelector("[data-rename]")?.addEventListener("click", async () => {
        const newLabel = await showPromptPrompt(t("acc.labelPrompt"), a.label || name);
        if (newLabel === null) return;
        const store2 = DATA._store || {};
        if (!store2.accounts[id]) return;
        store2.accounts[id].label = newLabel.trim() || undefined;
        GM_setValue(STORAGE_KEY, JSON.stringify(store2));
        renderAccounts();
        showToast(t("acc.labelUpdated"));
      });
      card.querySelector("[data-refresh]")?.addEventListener("click", (e) => {
        e.target.textContent = "…";
        loadAccountStats(id, card, true);
      });
      card.querySelector("[data-export]")?.addEventListener("click", async (e) => {
        e.target.textContent = "…";
        await exportVocabHtml(id, name);
        e.target.textContent = "📥";
      });
      const delBtn = card.querySelector("[data-del]");
      if (delBtn) {
        delBtn.addEventListener("click", async () => {
          const ok = await showConfirm(
            t("acc.deleteConfirm", { name, id }),
            t("acc.deleteTitle"),
          );
          if (!ok) return;
          delete store.accounts[id];
          DATA._store = store;
          GM_setValue(STORAGE_KEY, JSON.stringify(store));
          renderAccounts();
          showToast(t("acc.deleted"));
        });
      }
    }
  }

  /** Загружает streak / XP аккаунта в карточку дашборда. */
  async function loadAccountStats(id, card, force) {
    const streakEl = card.querySelector(`[data-streak="${id}"]`);
    const xpEl = card.querySelector(`[data-xp="${id}"]`);
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "GET",
          url: `https://www.duolingo.com/2017-06-30/users/${id}?fields=streak,totalXp`,
          headers: { accept: "application/json" },
          timeout: 10000,
          onload(r) {
            try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); }
          },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      if (!res) throw new Error("no data");
      const streak = res.streak ?? (res.body && res.body.streak) ?? "—";
      const xp = res.totalXp ?? (res.body && res.body.totalXp) ?? "—";
      if (streakEl) streakEl.textContent = streak;
      if (xpEl) xpEl.textContent = typeof xp === "number" ? fmtNum(xp) : xp;
    } catch {
      if (streakEl) streakEl.textContent = "—";
      if (xpEl) xpEl.textContent = "—";
    }
  }

  /** HTML-экспорт словаря и прогресса аккаунта. */
  /** HTML-экспорт статистики и прогресса аккаунта. */
  async function exportVocabHtml(accId, accName) {
    showToast(t("acc.loadingData"));
    const fetchJson = (url) => new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "GET", url,
        headers: { accept: "application/json" },
        timeout: 15000,
        onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
        onerror() { resolve(null); },
        ontimeout() { resolve(null); },
      });
    });
    const d = await fetchJson("https://www.duolingo.com/2017-06-30/users/" + accId + "?fields=totalXp,streak,name,username") || {};
    const totalXp = d.totalXp ?? 0;
    const streak = d.streak ?? 0;
    const displayName = d.name || accName || "";
    const username = d.username || "";
    const today = new Date().toLocaleDateString("ru", { day: "numeric", month: "long", year: "numeric" });

    const html = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t("exp.title")} · ${displayName}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Segoe UI',system-ui,sans-serif; background:#F3F3F3; color:#1A1A1A; }
  .page { max-width:700px; margin:0 auto; padding:32px 20px 60px; }
  .header { text-align:center; margin-bottom:32px; }
  .header h1 { font-size:28px; font-weight:800; color:#58CC02; margin-bottom:4px; }
  .header .sub { font-size:14px; color:#888; }
  .section { background:#fff; border-radius:12px; padding:24px; margin-bottom:20px; box-shadow:0 1px 4px rgba(0,0,0,0.06); }
  .section h2 { font-size:18px; font-weight:700; margin-bottom:16px; }
  .stats-grid { display:flex; gap:12px; }
  .stat-box { flex:1; background:#F8F8F8; border-radius:10px; padding:20px 16px; text-align:center; }
  .stat-box .value { font-size:32px; font-weight:800; color:#58CC02; }
  .stat-box .label { font-size:12px; color:#888; margin-top:6px; }
  .footer { text-align:center; font-size:11px; color:#AAA; margin-top:32px; }
  .save-btn { display:inline-block; margin:24px auto 0; padding:12px 32px; background:#58CC02; color:#fff; border:none; border-radius:10px; font-size:15px; font-weight:700; cursor:pointer; }
  .save-btn:hover { background:#4CAF00; }
  .print-btn { display:inline-block; margin:24px auto 0 8px; padding:12px 32px; background:#E5E5E5; color:#333; border:none; border-radius:10px; font-size:15px; font-weight:700; cursor:pointer; }
  .print-btn:hover { background:#D0D0D0; }
  .center { text-align:center; }
</style>
</head>
<body>
<div class="page">
  <div class="header">
    <h1>${t("exp.h1")}</h1>
    <div class="sub">${displayName}${username ? " · @" + username : ""} · ${today}</div>
  </div>
  <div class="section">
    <h2>${t("exp.h2")}</h2>
    <div class="stats-grid">
      <div class="stat-box">
        <div class="value">${fmtNum(totalXp)}</div>
        <div class="label">${t("exp.totalXp")}</div>
      </div>
      <div class="stat-box">
        <div class="value">🔥 ${streak}</div>
        <div class="label">${t("exp.streak")}</div>
      </div>
    </div>
  </div>
  <div class="center">
    <button class="save-btn" onclick="savePage()">${t("exp.save")}</button>
    <button class="print-btn" onclick="window.print()">${t("exp.print")}</button>
  </div>
  <div class="footer">
    ${t("exp.footer")}
  </div>
</div>
<script>
function savePage() {
  var blob = new Blob(['<!DOCTYPE html>\\n' + document.documentElement.outerHTML], { type: 'text/html' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'duolingo-stats-${(username || accName || "export").replace(/[^a-zA-Z0-9_-]/g, "")}-${new Date().toISOString().slice(0, 10)}.html';
  a.click();
  setTimeout(function() { URL.revokeObjectURL(a.href); }, 1000);
}
</script>
</body>
</html>`;

    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    showToast(t("ui.statsOpened"));
  }

  /** Переключение на другой аккаунт (JWT swap + reload). */
  async function switchToAccount(id) {
    const store = DATA._store || {};
    const acc = (store.accounts || {})[id];
    if (!acc) { showToast(t("acc.notFound"), true); return; }
    if (!acc.jwt) {
      showToast(t("acc.noJwtAccount"), true);
      return;
    }
    const ok = await showConfirm(
      t("acc.switchConfirm", { name: ((acc.me && acc.me.username) || acc.username || id) }),
      t("acc.switchTitle"),
    );
    if (!ok) return;
    saveToSlot(DATA._accountId || currentAccountId());
    // подменяем JWT cookie
    try {
      document.cookie = "jwt_token=" + encodeURIComponent(acc.jwt) + "; path=/; domain=.duolingo.com; max-age=31536000; secure; samesite=none";
      localStorage.setItem("jwt_token", acc.jwt);
    } catch {}
    showToast(t("acc.switching"));
    location.reload();
  }

  var uiReady = false;

  function refreshUiForAccount() {
    if (!uiReady) return;
    try {
      applyTheme();
      applyWinPos();
      applyFabPos();
      syncPageFlags();
      if (typeof syncSwitches === "function") syncSwitches();
      if (typeof syncHeartsFlag === "function") syncHeartsFlag();
      if (typeof syncLessonFlags === "function") syncLessonFlags();
      if (typeof updateChangesBadge === "function") updateChangesBadge();
      if (typeof updateListBadges === "function") updateListBadges();
      if (typeof updateTagsBadge === "function") updateTagsBadge();
      if (typeof renderFriends === "function" && els.friendsList) {
        renderFriends();
      }
      if (typeof renderAccounts === "function") renderAccounts();
      if (typeof renderStats === "function") renderStats();
      if (typeof collectStats === "function") collectStats();
      if (typeof loadPrivacyStatus === "function") loadPrivacyStatus();
      if (typeof updateCloudBlock === "function") updateCloudBlock();
    } catch (e) {
      console.warn("[DuoHelper] refreshUiForAccount", e);
    }
  }

  /** Синхронизирует page-context флаги (localStorage) с настройками аккаунта. */
  function syncPageFlags() {
    try {
      const s = DATA.settings || {};
      localStorage.setItem("dh_protect_hearts", s.protectHearts ? "true" : "false");
      localStorage.setItem("dh_lesson_short", s.lessonShortener ? "true" : "false");
      localStorage.setItem("dh_stories_short", s.storiesShortener ? "true" : "false");
      localStorage.setItem("dh_free_super", s.freeSuper ? "true" : "false");
      localStorage.setItem("dh_lesson_solver", s.autoSolver ? "true" : "false");
      localStorage.setItem("dh_fake_xpboost", s.fakeXpBoost ? "true" : "false");
      localStorage.setItem("dh_xpboost_mins", String(s.xpBoostMins || 15));
    } catch {}
    if (els.setFreeSuper) els.setFreeSuper.classList.toggle("on", !!DATA.settings.freeSuper);
  }
  let friendFilter = "all";

  function setFriendsStatus(text, onClear) {
    if (!els.friendsStatus) return;
    if (!onClear) {
      els.friendsStatus.textContent = text;
      els.friendsStatus.style.cssText = "";
      return;
    }
    els.friendsStatus.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px";
    els.friendsStatus.innerHTML =
      `<span>${text}</span><button class="dh-btn dh-btn-ghost" id="dh-clear-list" style="padding:2px 8px;font-size:10px;text-decoration:underline;background:none;border:none;cursor:pointer;color:inherit;opacity:0.7">${t("hist.clear")}</button>`;
    const btn = els.friendsStatus.querySelector("#dh-clear-list");
    if (btn) btn.addEventListener("click", onClear);
  }

  function openUserProfile(username, userId) {
    const u = username || "";
    if (u) {
      window.open(
        "https://www.duolingo.com/profile/" + encodeURIComponent(u),
        "_blank",
      );
    }
  }

  function wireProfileRow(row, user) {
    row.style.cursor = "pointer";
    row.addEventListener("click", (e) => {
      if (e.target && e.target.closest && e.target.closest("button")) return;
      openUserProfile(user && user.username, user && user.userId);
    });
  }

  /**
   * Обновляет устаревшее имя/ник записи (исключения, блок-лист) из свежих
   * кешей — друзья и метки видят актуальные ники после смены имени.
   * Возвращает true, если запись изменилась.
   */
  function refreshUserRef(entry) {
    if (!entry || !entry.userId) return false;
    const id = String(entry.userId);
    let username = "";
    let name = "";
    try {
      const rows = (friendsCache && friendsCache.rows) || [];
      const r = rows.find((x) => String(x.userId) === id);
      if (r) {
        username = r.username || "";
        name = r.displayName || r.name || "";
      }
    } catch {}
    if (!username) {
      try {
        const t = (DATA.userTags || {})[id];
        if (t && !t.deleted) {
          username = t.username || "";
          name = name || t.name || "";
        }
      } catch {}
    }
    let changed = false;
    if (username && String(entry.username || "") !== username) {
      entry.username = username;
      changed = true;
    }
    if (name && String(entry.name || "") !== name) {
      entry.name = name;
      changed = true;
    }
    return changed;
  }

  async function unfollowUser(targetId) {
    const myId = getMyId();
    if (!myId || !targetId) return false;
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "DELETE",
        url: `https://www.duolingo.com/2017-06-30/friends/users/${myId}/follow/${targetId}`,
        headers: {
          accept: "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        timeout: 15000,
        onload(resp) {
          resolve(resp.status === 200 || resp.status === 201 || resp.status === 204);
        },
        onerror() {
          resolve(false);
        },
        ontimeout() {
          resolve(false);
        },
      });
    });
  }

  async function followUser(targetId) {
    const myId = getMyId();
    if (!myId || !targetId) return false;
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "POST",
        url: `https://www.duolingo.com/2017-06-30/friends/users/${myId}/follow/${targetId}`,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        data: JSON.stringify({ component: "profile_header_button" }),
        timeout: 15000,
        onload(resp) {
          resolve(resp.status === 200 || resp.status === 201);
        },
        onerror() {
          resolve(false);
        },
        ontimeout() {
          resolve(false);
        },
      });
    });
  }

  function logAction(entry) {
    const item = {
      id: "a" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      ts: Date.now(),
      undone: false,
      ...entry,
    };
    DATA.actionLog = DATA.actionLog || [];
    DATA.actionLog.unshift(item);
    // держим последние 200
    if (DATA.actionLog.length > 200) DATA.actionLog.length = 200;
    saveData();
    return item;
  }

  /** Действия, сделанные ботом, — в историю, чтобы работал откат (Вернуть). */
  function mergeBotActions(list) {
    if (!Array.isArray(list) || !list.length) return;
    DATA.actionLog = DATA.actionLog || [];
    let changed = false;
    for (const p of list) {
      if (!p || !p.type || !Array.isArray(p.ids)) continue;
      // дедуп по ts: одно действие приходит один раз
      if (DATA.actionLog.some((a) => a.ts === p.ts && a.type === p.type)) continue;
      DATA.actionLog.unshift({
        id: "b" + p.ts,
        ts: p.ts,
        undone: false,
        type: p.type,
        ids: p.ids,
        name: p.name || "",
        via: "bot",
      });
      changed = true;
    }
    if (changed) {
      if (DATA.actionLog.length > 200) DATA.actionLog.length = 200;
      saveData();
      if (typeof renderHistory === "function") renderHistory();
    }
  }

  /** Единая запись в «Изменения» с дедупом: одно событие — одна строка за сутки. */
  function addChangeEntry(entry) {
    DATA.friendChanges = DATA.friendChanges || [];
    const ts = entry.ts || Date.now();
    const dup = DATA.friendChanges.some(
      (c) =>
        c.kind === entry.kind &&
        String(c.userId) === String(entry.userId) &&
        Math.abs((c.ts || 0) - ts) < 24 * 60 * 60 * 1000,
    );
    if (dup) return false;
    DATA.friendChanges.unshift({ ...entry, ts, seen: false });
    if (DATA.friendChanges.length > 300) DATA.friendChanges.length = 300;
    DATA.friendChangesUnread = (DATA.friendChangesUnread || 0) + 1;
    return true;
  }

  /** События подписок, замеченные ботом, — в «Изменения» (с дедупом). */
  function mergeBotChanges(list) {
    if (!Array.isArray(list) || !list.length) return;
    let changed = false;
    for (const p of list) {
      if (!p || !p.kind || !p.userId) continue;
      // подписка изменилась — кеш плашки с этим человеком больше не актуален
      if (p.kind === "followed_me" || p.kind === "unfollowed_me") {
        invalidateFollowCache(p.username, p.userId);
      }
      const ok = addChangeEntry({
        ts: p.ts || Date.now(),
        kind: p.kind,
        dir: p.kind === "unfollowed_me" ? "minus" : "plus",
        userId: String(p.userId),
        username: p.username || "",
        name: p.name || p.username || String(p.userId),
        via: "bot",
      });
      if (ok) changed = true;
    }
    if (changed) {
      saveData();
      if (typeof renderChanges === "function") renderChanges();
    }
  }

  function isExcluded(userId) {
    const id = String(userId);
    return (DATA.excludeList || []).some((x) => String(x.userId) === id);
  }

  function addExclude(user) {
    DATA.excludeList = DATA.excludeList || [];
    const id = String(user.userId);
    if (!isExcluded(id)) {
      DATA.excludeList.unshift({
        userId: id,
        username: user.username || "",
        name: user.name || user.username || id,
        ts: Date.now(),
      });
      saveData();
    }
  }

  function removeExclude(userId) {
    const id = String(userId);
    DATA.excludeList = (DATA.excludeList || []).filter(
      (x) => String(x.userId) !== id,
    );
    saveData();
  }

  function getTag(userId) {
    if (!userId) return null;
    const t = (DATA.userTags || {})[String(userId)];
    return t && !t.deleted ? t : null;
  }

  function findTagByUser(userId, username) {
    const byId = getTag(userId);
    if (byId && !byId.deleted) return byId;
    const uname = String(username || "").toLowerCase().replace(/^@/, "");
    if (!uname) return null;
    const tags = DATA.userTags || {};
    for (const key of Object.keys(tags)) {
      const t = tags[key];
      if (
        t &&
        !t.deleted &&
        t.username &&
        String(t.username).toLowerCase().replace(/^@/, "") === uname
      ) {
        return t;
      }
    }
    return null;
  }

  function setTag(userId, patch) {
    if (!userId) return;
    DATA.userTags = DATA.userTags || {};
    const id = String(userId);
    const prev = DATA.userTags[id] || {};
    const now = Date.now();
    const next = { ...prev, ...patch, updatedAt: now };
    if (!next.label && !next.note) {
      // tombstone — помечаем удалённым, чтобы мерж не воскресил тег
      next.deleted = true;
      next.deletedAt = now;
      DATA.userTags[id] = next;
    } else {
      delete next.deleted;
      delete next.deletedAt;
      DATA.userTags[id] = next;
    }
    saveData();
    if (els.tagsBadge) updateTagsBadge();
  }

  /** Сохраняет метку по userId (или username), не плодя дубликаты ключей. */
  function upsertTag(user, patch) {
    if (!user) return;
    DATA.userTags = DATA.userTags || {};
    const uid = user.userId ? String(user.userId) : "";
    const uname = String(user.username || "").toLowerCase().replace(/^@/, "");
    // ищем существующий ключ
    let key = uid;
    if (!getTag(key) && uname) {
      const keys = Object.keys(DATA.userTags);
      for (const k of keys) {
        const t = DATA.userTags[k];
        if (
          (uid && String(k) === uid) ||
          (t &&
            t.username &&
            String(t.username).toLowerCase().replace(/^@/, "") === uname)
        ) {
          key = k;
          break;
        }
      }
    }
    if (!key) key = uname || uid;
    setTag(key, {
      ...patch,
      username: user.username || (getTag(key) && getTag(key).username) || uname,
      name: user.name || (getTag(key) && getTag(key).name) || uname,
    });
    // удаляем дубль по username, если он отличается от key
    if (uname && uname !== key && DATA.userTags[uname] && uid) {
      delete DATA.userTags[uname];
      saveData();
    }
  }

  function tagListUsers() {
    // строим индекс username -> displayName из кешей
    const nameMap = {};
    try {
      const rows = (friendsCache && friendsCache.rows) || [];
      for (const r of rows) {
        const un = (r.username || "").toLowerCase();
        const dn = r.displayName || r.name || "";
        if (un && dn && dn.toLowerCase() !== un) nameMap[un] = dn;
      }
    } catch {}
    // также из followCache (theirName)
    try {
      const fc = DATA.followCache || {};
      for (const key of Object.keys(fc)) {
        const entry = fc[key];
        if (entry && entry.theirName) {
          const un = key.toLowerCase();
          const dn = entry.theirName;
          if (un && dn && dn.toLowerCase() !== un && !nameMap[un]) nameMap[un] = dn;
        }
      }
    } catch {}
    return Object.entries(DATA.userTags || {}).filter(([, t]) => !t.deleted).map(([userId, t]) => {
      const uname = t.username || "";
      // если name совпадает с username — ищем реальное имя в кеше
      let name = t.name || uname || userId;
      if (uname && name.toLowerCase().replace(/^@/, "") === uname.toLowerCase().replace(/^@/, "")) {
        const real = nameMap[uname.toLowerCase().replace(/^@/, "")];
        if (real) name = real;
      }
      return {
        userId,
        username: uname,
        name,
        label: t.label || "",
        color: t.color || "#58cc02",
        note: t.note || "",
      };
    });
  }

  function updateTagsBadge() {
    if (!els.tagsBadge) return;
    const n = Object.values(DATA.userTags || {}).filter((t) => !t.deleted).length;
    if (n > 0) {
      els.tagsBadge.style.display = "inline";
      els.tagsBadge.textContent = "(" + (n > 99 ? "99+" : n) + ")";
    } else {
      els.tagsBadge.style.display = "none";
      els.tagsBadge.textContent = "";
    }
  }

  function isBlocked(userId) {
    const id = String(userId);
    return (DATA.blockList || []).some((x) => String(x.userId) === id);
  }

  function addBlock(user) {
    DATA.blockList = DATA.blockList || [];
    const id = String(user.userId);
    if (!isBlocked(id)) {
      DATA.blockList.unshift({
        userId: id,
        username: user.username || "",
        name: user.name || user.username || id,
        ts: Date.now(),
      });
      saveData();
    }
  }

  function removeBlock(userId) {
    const id = String(userId);
    DATA.blockList = (DATA.blockList || []).filter(
      (x) => String(x.userId) !== id,
    );
    saveData();
  }

  function updateListBadges() {
    if (els.excludeBadge) {
      const n = (DATA.excludeList || []).length;
      if (n > 0) {
        els.excludeBadge.style.display = "inline";
        els.excludeBadge.textContent = "(" + (n > 99 ? "99+" : n) + ")";
      } else {
        els.excludeBadge.style.display = "none";
        els.excludeBadge.textContent = "";
      }
    }
    if (els.blocksBadge) {
      const n = (DATA.blockList || []).length;
      if (n > 0) {
        els.blocksBadge.style.display = "inline";
        els.blocksBadge.textContent = "(" + (n > 99 ? "99+" : n) + ")";
      } else {
        els.blocksBadge.style.display = "none";
        els.blocksBadge.textContent = "";
      }
    }
  }

  function renderExclusions() {
    if (!els.excludeList) return;
    const list = DATA.excludeList || [];
    // имена могли смениться — обновляем из свежих кешей
    let dirty = false;
    for (const u of list) {
      if (refreshUserRef(u)) dirty = true;
    }
    if (dirty) saveData();
    els.excludeList.innerHTML = "";
    updateListBadges();
    if (!list.length) {
      els.excludeList.innerHTML = `<div class="dh-muted">${t("excl.empty")}</div>`;
      setFriendsStatus(t("excl.count", { n: 0 }));
      return;
    }
    for (const u of list) {
      const row = document.createElement("div");
      row.className = "dh-setting-row";
      row.style.borderBottom = "none";
      row.style.padding = "5px 2px";
      row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            🛡 ${u.name || u.username || u.userId}
          </div>
          <small>${u.username ? "@" + u.username : ""}</small>
        </div>`;
      wireProfileRow(row, u);
      const b = document.createElement("button");
      b.className = "dh-btn";
      b.style.cssText = "padding:4px 8px;font-size:11px;flex-shrink:0";
      b.textContent = t("excl.remove");
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        removeExclude(u.userId);
        renderExclusions();
        showToast(t("excl.removed"));
      });
      row.appendChild(b);
      els.excludeList.appendChild(row);
    }
    setFriendsStatus(t("excl.count", { n: list.length }));
  }

  function renderBlockList() {
    if (!els.blocksList) return;
    const list = DATA.blockList || [];
    let dirty = false;
    for (const u of list) {
      if (refreshUserRef(u)) dirty = true;
    }
    if (dirty) saveData();
    els.blocksList.innerHTML = "";
    updateListBadges();
    if (!list.length) {
      els.blocksList.innerHTML = `<div class="dh-muted">${t("blocks.empty")}</div>`;
      setFriendsStatus(t("blocks.count", { n: 0 }));
      return;
    }
    for (const u of list) {
      const row = document.createElement("div");
      row.className = "dh-setting-row";
      row.style.borderBottom = "none";
      row.style.padding = "5px 2px";
      row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            🚫 ${u.name || u.username || u.userId}
          </div>
          <small>${u.username ? "@" + u.username : ""} · ${fmtTime(u.ts)}</small>
        </div>`;
      wireProfileRow(row, u);
      const b = document.createElement("button");
      b.className = "dh-btn";
      b.style.cssText = "padding:4px 8px;font-size:11px;flex-shrink:0";
      b.textContent = t("blocks.unblock");
      b.addEventListener("click", async (e) => {
        e.stopPropagation();
        b.disabled = true;
        b.textContent = "…";
        const ok = await unblockUser(u.userId);
        if (ok) {
          removeBlock(u.userId);
          renderBlockList();
          showToast(t("blocks.unblocked", { u: u.name || u.username || u.userId }));
        } else {
          b.disabled = false;
          b.textContent = t("blocks.unblock");
          showToast(t("blocks.unblockFailed"), true);
        }
      });
      row.appendChild(b);
      els.blocksList.appendChild(row);
    }
    setFriendsStatus(t("blocks.count", { n: list.length }));
  }

  function hideFriendsSubViews() {
    if (els.friendsList) els.friendsList.style.display = "none";
    if (els.historyList) els.historyList.style.display = "none";
    if (els.changesList) els.changesList.style.display = "none";
    if (els.excludeList) els.excludeList.style.display = "none";
    if (els.blocksList) els.blocksList.style.display = "none";
    if (els.friendsFiltersWrap) els.friendsFiltersWrap.style.display = "none";
    if (els.historyOpen) els.historyOpen.style.display = "none";
    if (els.changesOpen) els.changesOpen.style.display = "none";
    if (els.excludeOpen) els.excludeOpen.style.display = "none";
    if (els.blocksOpen) els.blocksOpen.style.display = "none";
    if (els.inactiveTools) els.inactiveTools.style.display = "none";
    if (els.nobodyTools) els.nobodyTools.style.display = "none";
    if (els.allTools) els.allTools.style.display = "none";
    if (els.activitySort) els.activitySort.style.display = "none";
    if (els.historyBack) els.historyBack.style.display = "";
    updateListBadges();
  }

  function showExcludeView() {
    hideFriendsSubViews();
    if (els.excludeList) els.excludeList.style.display = "flex";
    renderExclusions();
  }

  function showBlocksView() {
    hideFriendsSubViews();
    if (els.blocksList) els.blocksList.style.display = "flex";
    renderBlockList();
  }

  function renderHistory() {
    if (!els.historyList) return;
    const log = DATA.actionLog || [];
    els.historyList.innerHTML = "";
    if (!log.length) {
      els.historyList.innerHTML =
        `<div class="dh-muted">${t("hist.empty")}</div>`;
      return;
    }
    for (const item of log) {
      const row = document.createElement("div");
      row.className = "dh-setting-row";
      row.style.borderBottom = "none";
      row.style.padding = "5px 2px";
      const when = fmtTime(item.ts);
      const massLabel = (fallback) =>
        item.name
          ? item.name.charAt(0).toUpperCase() + item.name.slice(1)
          : `${fallback} (${(item.ids || []).length})`;
      const label =
        item.type === "unfollow_mass"
          ? massLabel(t("hist.unfNonf")) + " ❌"
          : item.type === "block_mass"
            ? massLabel(t("hist.blockInactive"))
            : item.type === "unfollow"
              ? t("hist.unfOne", { u: item.name || item.userId })
              : item.type === "block"
                ? t("hist.blockOne", { u: item.name || item.userId })
                : item.type || t("hist.action");
      row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${item.undone ? "↩ " : ""}${label}
          </div>
          <small>${when}</small>
        </div>`;
      if (item.userId || item.username) {
        wireProfileRow(row, item);
      }
      if (!item.undone) {
        const b = document.createElement("button");
        b.className = "dh-btn";
        b.style.cssText = "padding:4px 8px;font-size:11px;flex-shrink:0";
        b.textContent = t("hist.undo");
        b.addEventListener("click", async (e) => {
          e.stopPropagation();
          b.disabled = true;
          b.textContent = "…";
          const ok = await undoAction(item);
          if (ok) {
            showToast(t("hist.undone"));
            renderHistory();
          } else {
            b.disabled = false;
            b.textContent = t("hist.undo");
            showToast(t("hist.undoFailed"), true);
          }
        });
        row.appendChild(b);
      }
      els.historyList.appendChild(row);
    }
  }

  async function undoAction(item) {
    try {
      if (item.type === "unfollow") {
        const ok = await followUser(item.userId);
        if (!ok) return false;
        item.undone = true;
        saveData();
        return true;
      }
      if (item.type === "block") {
        const ok = await unblockUser(item.userId);
        if (!ok) return false;
        removeBlock(item.userId);
        item.undone = true;
        saveData();
        return true;
      }
      if (item.type === "unfollow_mass") {
        let ok = 0;
        for (const id of item.ids || []) {
          if (await followUser(id)) ok++;
          await new Promise((r) => setTimeout(r, 250));
        }
        item.undone = true;
        saveData();
        return ok > 0;
      }
      if (item.type === "block_mass") {
        let ok = 0;
        for (const id of item.ids || []) {
          if (await unblockUser(id)) {
            ok++;
            removeBlock(id);
          }
          await new Promise((r) => setTimeout(r, 250));
        }
        item.undone = true;
        saveData();
        return ok > 0;
      }
    } catch {}
    return false;
  }

  function showFriendsView() {
    if (els.friendsList) els.friendsList.style.display = "flex";
    if (els.historyList) els.historyList.style.display = "none";
    if (els.changesList) els.changesList.style.display = "none";
    if (els.excludeList) els.excludeList.style.display = "none";
    if (els.blocksList) els.blocksList.style.display = "none";
    if (els.friendsFiltersWrap) els.friendsFiltersWrap.style.display = "flex";
    if (els.historyOpen) els.historyOpen.style.display = "";
    if (els.changesOpen) els.changesOpen.style.display = "";
    if (els.excludeOpen) els.excludeOpen.style.display = "";
    if (els.blocksOpen) els.blocksOpen.style.display = "";
    if (els.historyBack) els.historyBack.style.display = "none";
    if (els.inactiveTools) {
      els.inactiveTools.style.display =
        friendFilter === "activity" ? "flex" : "none";
    }
    if (els.inactiveMass) {
      els.inactiveMass.style.display =
        friendFilter === "activity" ? "flex" : "none";
    }
    if (els.nobodyTools) {
      els.nobodyTools.style.display = friendFilter === "nobody" ? "flex" : "none";
    }
    if (els.allTools) {
      els.allTools.style.display = friendFilter === "all" ? "flex" : "none";
    }
    if (els.activitySort) {
      els.activitySort.style.display = friendFilter === "activity" ? "flex" : "none";
    if (friendFilter === "activity") syncActivitySortState();
    }
    updateListBadges();
    renderFriends();
  }

  function showHistoryView() {
    if (els.friendsList) els.friendsList.style.display = "none";
    if (els.historyList) els.historyList.style.display = "flex";
    if (els.changesList) els.changesList.style.display = "none";
    if (els.excludeList) els.excludeList.style.display = "none";
    if (els.blocksList) els.blocksList.style.display = "none";
    if (els.friendsFiltersWrap) els.friendsFiltersWrap.style.display = "none";
    if (els.historyOpen) els.historyOpen.style.display = "none";
    if (els.changesOpen) els.changesOpen.style.display = "none";
    if (els.excludeOpen) els.excludeOpen.style.display = "none";
    if (els.blocksOpen) els.blocksOpen.style.display = "none";
    if (els.inactiveTools) els.inactiveTools.style.display = "none";
    if (els.nobodyTools) els.nobodyTools.style.display = "none";
    if (els.allTools) els.allTools.style.display = "none";
    if (els.activitySort) els.activitySort.style.display = "none";
    if (els.historyBack) els.historyBack.style.display = "";
    updateListBadges();
    renderHistory();
    setFriendsStatus(t("hist.title"), async () => {
      const ok = await showConfirm(t("hist.clearConfirm"), t("friends.history"));
      if (!ok) return;
      DATA.actionLog = [];
      saveData();
      renderHistory();
      showToast(t("hist.cleared"));
    });
  }

  function updateChangesBadge() {
    if (!els.changesBadge) return;
    const n = DATA.friendChangesUnread || 0;
    if (n > 0) {
      els.changesBadge.style.display = "inline-block";
      els.changesBadge.textContent = n > 99 ? "99+" : String(n);
    } else {
      els.changesBadge.style.display = "none";
      els.changesBadge.textContent = "";
    }
  }

  function renderChanges() {
    if (!els.changesList) return;
    const changes = DATA.friendChanges || [];
    els.changesList.innerHTML = "";
    if (!changes.length) {
      els.changesList.innerHTML =
        `<div class="dh-muted">${t("chg.empty")}</div>`;
      return;
    }
    for (const c of changes) {
      const row = document.createElement("div");
      row.className = "dh-setting-row" + (c.seen ? "" : " dh-change-new");
      row.style.borderBottom = "none";
      row.style.padding = "5px 2px";
      const sign = c.dir === "plus" ? "+" : "−";
      const label =
        c.kind === "unfollowed_me"
          ? t("chg.unfollowedYou")
          : c.kind === "followed_me"
            ? t("chg.followedYou")
            : c.kind === "i_unfollowed"
              ? t("chg.youUnfollowed")
              : c.kind === "i_blocked"
                ? t("chg.youBlocked")
                : c.kind === "i_followed"
                  ? t("chg.youFollowed")
                  : c.kind === "renamed_user"
                    ? `username: ${c.from || "?"} → ${c.to || "?"}`
                    : c.kind === "renamed_name"
                      ? t("chg.rename", { from: c.from || "?", to: c.to || "?" })
                      : c.kind || "";
      row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${sign} ${c.name || c.username || c.userId} · ${label}
          </div>
          <small>${fmtTime(c.ts)}</small>
        </div>`;
      row.style.cursor = "pointer";
      // наведение — снять «новизну» строки
      row.addEventListener("mouseenter", () => {
        if (!c.seen) {
          c.seen = true;
          row.classList.remove("dh-change-new");
          saveData();
        }
      });
      row.addEventListener("click", () => {
        const u = c.username || c.name;
        if (u) {
          window.open(
            "https://www.duolingo.com/profile/" + encodeURIComponent(u),
            "_blank",
          );
        }
      });
      els.changesList.appendChild(row);
    }
    setFriendsStatus(t("chg.count", { n: changes.length }), async () => {
      const ok = await showConfirm(t("chg.clearConfirm"), t("friends.changes"));
      if (!ok) return;
      DATA.friendChanges = [];
      DATA.friendChangesUnread = 0;
      saveData();
      renderChanges();
      updateChangesBadge();
      showToast(t("chg.cleared"));
    });
  }

  function showChangesView() {
    if (els.friendsList) els.friendsList.style.display = "none";
    if (els.historyList) els.historyList.style.display = "none";
    if (els.changesList) els.changesList.style.display = "flex";
    if (els.excludeList) els.excludeList.style.display = "none";
    if (els.blocksList) els.blocksList.style.display = "none";
    if (els.friendsFiltersWrap) els.friendsFiltersWrap.style.display = "none";
    if (els.historyOpen) els.historyOpen.style.display = "none";
    if (els.changesOpen) els.changesOpen.style.display = "none";
    if (els.excludeOpen) els.excludeOpen.style.display = "none";
    if (els.blocksOpen) els.blocksOpen.style.display = "none";
    if (els.inactiveTools) els.inactiveTools.style.display = "none";
    if (els.nobodyTools) els.nobodyTools.style.display = "none";
    if (els.allTools) els.allTools.style.display = "none";
    if (els.activitySort) els.activitySort.style.display = "none";
    if (els.historyBack) els.historyBack.style.display = "";
    // счётчик гасим по клику
    DATA.friendChangesUnread = 0;
    saveData();
    updateChangesBadge();
    renderChanges();
  }

  /** Сравнивает снапшоты и пишет изменения. */
  function diffFriendSnapshots(following, followers) {
    // защита: не сравниваем, если данные могли быть от другого аккаунта
    if (DATA._accountId && DATA._accountId !== currentAccountId()) return;
    const now = Date.now();
    DATA.friendSnapshots = DATA.friendSnapshots || [];
    DATA.friendChanges = DATA.friendChanges || [];

    const prev = DATA.friendSnapshots[DATA.friendSnapshots.length - 1];
    const prevFollowing = new Set(((prev && prev.following) || []).map(String));
    const prevFollowers = new Set(((prev && prev.followers) || []).map(String));
    const curFollowing = new Map(following.map((u) => [String(u.userId), u]));
    const curFollowers = new Map(followers.map((u) => [String(u.userId), u]));

    const myUnfollowIds = new Set(
      (DATA.actionLog || [])
        .filter((a) => a.type === "unfollow" && a.userId)
        .map((a) => String(a.userId)),
    );
    const myBlockIds = new Set(
      (DATA.actionLog || [])
        .filter((a) => a.type === "block" && a.userId)
        .map((a) => String(a.userId)),
    );
    (DATA.actionLog || [])
      .filter((a) => a.type === "block_mass" && a.ids)
      .forEach((a) => a.ids.forEach((id) => myBlockIds.add(String(id))));
    (DATA.blockList || []).forEach((b) => myBlockIds.add(String(b.userId)));

    const add = (kind, dir, id, meta, extra) => {
      addChangeEntry({
        ts: now,
        kind,
        dir,
        userId: id,
        username: (meta && meta.username) || (extra && extra.username) || "",
        name: (meta && (meta.displayName || meta.name || meta.username)) || id,
        ...(extra || {}),
      });
    };

    const metaOf = (map, id) => map && map[id] ? map[id] : null;
    const userNameOf = (m) =>
      (m && (m.username || m.displayName || m.name)) || "";

    if (prev) {
      // 1) кто-то отписался от меня (только если это НЕ моя блокировка/отписка)
      for (const id of prevFollowers) {
        if (curFollowers.has(id)) continue;
        if (myBlockIds.has(id) || myUnfollowIds.has(id)) continue;
        const meta = metaOf(prev.followersMeta, id);
        add("unfollowed_me", "minus", id, meta);
      }
      // подписался на меня
      for (const [id, u] of curFollowers) {
        if (!prevFollowers.has(id)) add("followed_me", "plus", id, u);
      }
      // 2) исчез из моих подписок — классифицируем по действиям
      for (const id of prevFollowing) {
        if (curFollowing.has(id)) continue;
        const meta = metaOf(prev.followingMeta, id);
        if (myBlockIds.has(id)) {
          add("i_blocked", "minus", id, meta);
        } else if (myUnfollowIds.has(id)) {
          add("i_unfollowed", "minus", id, meta);
        } else if (!prevFollowers.has(id)) {
          // не был подписан на меня — явно я убрал из подписок
          add("i_unfollowed", "minus", id, meta);
        }
        // если был подписчиком и уже помечен как unfollowed_me выше — не дублируем
      }
      // я подписался
      for (const [id, u] of curFollowing) {
        if (!prevFollowing.has(id)) add("i_followed", "plus", id, u);
      }

      // 3) смена имени / username (id тот же)
      const checkRename = (prevMetaMap, curMap) => {
        for (const [id, u] of curMap) {
          const pm = metaOf(prevMetaMap, id);
          if (!pm) continue;
          const prevUser = pm.username || "";
          const curUser = u.username || "";
          const prevName = pm.displayName || pm.name || "";
          const curName = u.displayName || u.name || "";
          if (prevUser && curUser && prevUser.toLowerCase() !== curUser.toLowerCase()) {
            add("renamed_user", "edit", id, {
              username: curUser,
              displayName: curName || curUser,
            }, {
              from: prevUser,
              to: curUser,
              fromName: prevName,
              toName: curName,
            });
          } else if (
            prevName &&
            curName &&
            prevName !== curName &&
            (!prevUser || !curUser || prevUser.toLowerCase() === curUser.toLowerCase())
          ) {
            add("renamed_name", "edit", id, {
              username: curUser,
              displayName: curName,
            }, {
              from: prevName,
              to: curName,
              fromName: prevName,
              toName: curName,
            });
          }
        }
      };
      checkRename(prev.followingMeta, curFollowing);
      checkRename(prev.followersMeta, curFollowers);
    }

    if (DATA.friendChanges.length > 300) DATA.friendChanges.length = 300;

    DATA.friendSnapshots.push({
      ts: now,
      following: [...curFollowing.keys()],
      followers: [...curFollowers.keys()],
      followingMeta: Object.fromEntries(
        [...curFollowing.entries()].map(([id, u]) => [
          id,
          {
            username: u.username || "",
            displayName: u.displayName || u.name || "",
          },
        ]),
      ),
      followersMeta: Object.fromEntries(
        [...curFollowers.entries()].map(([id, u]) => [
          id,
          {
            username: u.username || "",
            displayName: u.displayName || u.name || "",
          },
        ]),
      ),
    });
    if (DATA.friendSnapshots.length > 10) DATA.friendSnapshots.shift();
    saveData();
  }

  async function massUnfollowNonFollowers() {
    const rows = (friendsCache && friendsCache.rows) || [];
    const targets = rows.filter((r) => !r.followsMe && !isExcluded(r.userId));
    if (!targets.length) {
      showToast(t("m.noneNonf"));
      return;
    }
    const okGo = await showConfirm(
      t("m.confirmNonf", { n: targets.length }),
      t("m.titleUnfNonf"),
    );
    if (!okGo) return;

    const ids = [];
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setFriendsStatus(t("m.progressUnf", { i: i + 1, n: targets.length }));
      const success = await unfollowUser(targets[i].userId);
      if (success) {
        ok++;
        ids.push(targets[i].userId);
      }
      await new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 250)));
    }
    logAction({
      type: "unfollow_mass",
      ids,
      name: t("m.logNonf", { n: ok }),
    });
    if (friendsCache) {
      const idSet = new Set(ids.map(String));
      friendsCache.rows = friendsCache.rows.filter((r) => !idSet.has(String(r.userId)));
    }
    renderFriends();
    setFriendsStatus(t("m.doneUnf", { ok, n: targets.length }));
    showToast(t("m.toastUnf", { n: ok }));
  }

  /** Отписка от всех подписок (кроме исключений). Двойное подтверждение. */
  async function massUnfollowAnyone() {
    const rows = (friendsCache && friendsCache.rows) || [];
    const targets = rows.filter((r) => !isExcluded(r.userId));
    if (!targets.length) {
      showToast(t("m.noneAll"));
      return;
    }
    const okGo = await showConfirm(
      t("m.confirmAll", { n: targets.length }),
      t("m.titleUnfAll"),
    );
    if (!okGo) return;
    const okGo2 = await showConfirm(
      t("m.confirmAll2", { n: targets.length }),
      t("m.confirmTitle"),
    );
    if (!okGo2) return;

    const delay = Math.max(0, DATA.settings.requestDelay || 350);
    const ids = [];
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setFriendsStatus(t("m.progressAll", { i: i + 1, n: targets.length }));
      const success = await unfollowUser(targets[i].userId);
      if (success) {
        ok++;
        ids.push(targets[i].userId);
      }
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
    logAction({
      type: "unfollow_mass",
      ids,
      name: t("m.logAll", { n: ok }),
    });
    if (friendsCache) {
      const idSet = new Set(ids.map(String));
      friendsCache.rows = friendsCache.rows.filter((r) => !idSet.has(String(r.userId)));
    }
    renderFriends();
    setFriendsStatus(t("m.doneAll", { ok, n: targets.length }));
    showToast(t("m.toastUnf", { n: ok }));
  }

  /** Отписка от неактивных среди моих подписок (не подписчиков). */
  async function massUnfollowInactive() {
    const rows = (friendsCache && friendsCache.rows) || [];
    const daysLimit = DATA.settings.inactiveDays || 7;
    const targets = rows.filter(
      (r) =>
        (r.inactive === true || (r.inactiveDays || 0) >= daysLimit) &&
        !isExcluded(r.userId),
    );
    if (!targets.length) {
      showToast(t("m.needScan"));
      return;
    }
    const okGo = await showConfirm(
      t("m.confirmInactive", { n: targets.length, d: daysLimit }),
      t("m.titleUnfInactive"),
    );
    if (!okGo) return;

    const delay = Math.max(0, DATA.settings.requestDelay || 350);
    const ids = [];
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setFriendsStatus(t("m.progressInactive", { i: i + 1, n: targets.length }));
      const success = await unfollowUser(targets[i].userId);
      if (success) {
        ok++;
        ids.push(targets[i].userId);
      }
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
    logAction({
      type: "unfollow_mass",
      ids,
      name: t("m.logInactive", { n: ok }),
    });
    if (friendsCache) {
      const idSet = new Set(ids.map(String));
      friendsCache.rows = friendsCache.rows.filter((r) => !idSet.has(String(r.userId)));
      if (friendsCache.scanUsers) {
        friendsCache.scanUsers = friendsCache.scanUsers.map((u) =>
          idSet.has(String(u.userId)) ? { ...u, iFollow: false } : u,
        );
      }
    }
    renderFriends();
    setFriendsStatus(t("m.doneInactive", { ok, n: targets.length }));
    showToast(t("m.toastInactive", { n: ok }));
  }

  async function blockUser(targetId) {
    const myId = getMyId();
    if (!myId || !targetId) return false;
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "POST",
        url: `https://www.duolingo.com/2017-06-30/friends/users/${myId}/block/${targetId}`,
        headers: {
          accept: "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        timeout: 15000,
        onload(resp) {
          resolve(resp.status === 200 || resp.status === 201);
        },
        onerror() {
          resolve(false);
        },
        ontimeout() {
          resolve(false);
        },
      });
    });
  }

  async function unblockUser(targetId) {
    const myId = getMyId();
    if (!myId || !targetId) return false;
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "DELETE",
        url: `https://www.duolingo.com/2017-06-30/friends/users/${myId}/block/${targetId}`,
        headers: {
          accept: "application/json",
          authorization: "Bearer " + (getToken() || ""),
        },
        timeout: 15000,
        onload(resp) {
          resolve(resp.status === 200 || resp.status === 201 || resp.status === 204);
        },
        onerror() {
          resolve(false);
        },
        ontimeout() {
          resolve(false);
        },
      });
    });
  }

  async function massBlockInactive() {
    const rows = (friendsCache && friendsCache.rows) || [];
    const daysLimit = DATA.settings.inactiveDays || 7;
    const targets = rows.filter(
      (r) =>
        (r.inactive === true || (r.inactiveDays || 0) >= daysLimit) &&
        !isExcluded(r.userId),
    );
    if (!targets.length) {
      showToast(t("m.needScan"));
      return;
    }
    const okGo = await showConfirm(
      t("m.confirmBlock", { n: targets.length, d: daysLimit }),
      t("m.titleBlock"),
    );
    if (!okGo) return;

    const delay = Math.max(0, DATA.settings.requestDelay || 350);
    const ids = [];
    let ok = 0;
    for (let i = 0; i < targets.length; i++) {
      setFriendsStatus(t("m.progressBlock", { i: i + 1, n: targets.length }));
      const success = await blockUser(targets[i].userId);
      if (success) {
        ok++;
        ids.push(targets[i].userId);
      }
      if (delay) await new Promise((r) => setTimeout(r, delay));
    }
    logAction({
      type: "block_mass",
      ids,
      name: t("m.logBlock", { n: ok }),
    });
    for (const t of targets) {
      if (ids.map(String).includes(String(t.userId))) addBlock(t);
    }
    if (friendsCache) {
      const idSet = new Set(ids.map(String));
      friendsCache.rows = friendsCache.rows.filter((r) => !idSet.has(String(r.userId)));
    }
    renderFriends();
    setFriendsStatus(t("m.doneBlock", { ok, n: targets.length }));
    showToast(t("m.toastBlock", { n: ok }));
  }

  function friendsCountLabel(shown) {
    const cache = friendsCache || {};
    const following = cache.followingCount != null ? cache.followingCount : (cache.rows || []).length;
    const followers = cache.followersCount != null ? cache.followersCount : 0;
    if (friendFilter === "inactive") {
      const base = (cache.scanUsers || []).length || following + followers;
      return t("friends.countInactive", { shown, base });
    }
    return t("friends.countFollowing", { shown, n: following });
  }

  function sortActivityRows(rows) {
    const mode = DATA.settings.activitySort || "xp_desc";
    const out = rows.slice();
    const nameOf = (r) => (r.name || r.username || "").toLowerCase();
    if (mode === "xp_desc") {
      out.sort((a, b) => Number(b.lastXp || 0) - Number(a.lastXp || 0));
    } else if (mode === "xp_asc") {
      out.sort((a, b) => Number(a.lastXp || 0) - Number(b.lastXp || 0));
    } else if (mode === "streak_desc") {
      out.sort((a, b) => Number(b.streakDays || 0) - Number(a.streakDays || 0));
    } else if (mode === "streak_asc") {
      out.sort((a, b) => Number(a.streakDays || 0) - Number(b.streakDays || 0));
    } else if (mode === "name_asc") {
      out.sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    } else if (mode === "name_desc") {
      out.sort((a, b) => nameOf(b).localeCompare(nameOf(a)));
    }
    return out;
  }

  function renderFriends() {
    if (!els.friendsList) return;
    const q = (els.friendsSearch && els.friendsSearch.value || "")
      .trim()
      .toLowerCase();
    let rows = (friendsCache && friendsCache.rows) || [];

    if (friendFilter === "mutual") rows = rows.filter((r) => r.followsMe);
    if (friendFilter === "nobody") rows = rows.filter((r) => !r.followsMe);
    if (friendFilter === "activity") {
      // все, кого проверяли (rows + scanUsers)
      const seen = new Set();
      const all = [];
      for (const r of (friendsCache && friendsCache.rows) || []) {
        seen.add(String(r.userId));
        all.push(r);
      }
      for (const u of (friendsCache && friendsCache.scanUsers) || []) {
        if (!seen.has(String(u.userId))) all.push(u);
      }
      rows = all;
      if (els.inactiveTools) els.inactiveTools.style.display = "flex";
      if (els.inactiveMass) els.inactiveMass.style.display = "flex";
      if (els.activitySort) {
        els.activitySort.style.display = "flex";
        syncActivitySortState();
      }
    } else {
      if (els.inactiveTools) els.inactiveTools.style.display = "none";
      if (els.inactiveMass) els.inactiveMass.style.display = "none";
      if (els.activitySort) els.activitySort.style.display = "none";
    }
    if (els.nobodyTools) {
      els.nobodyTools.style.display = friendFilter === "nobody" ? "flex" : "none";
    }
    if (els.allTools) {
      els.allTools.style.display = friendFilter === "all" ? "flex" : "none";
    }
    if (q) {
      rows = rows.filter((r) => {
        return (
          (r.name || "").toLowerCase().includes(q) ||
          (r.username || "").toLowerCase().includes(q)
        );
      });
    }

    if (friendFilter === "activity") {
      rows = sortActivityRows(rows);
    }

    els.friendsList.innerHTML = "";
    if (!rows.length) {
      els.friendsList.innerHTML = `<div class="dh-muted">${t("f.empty")}</div>`;
      setFriendsStatus(friendsCountLabel(0));
      return;
    }

    for (const r of rows) {
      const row = document.createElement("div");
      row.className = "dh-setting-row";
      row.style.borderBottom = "none";
      row.style.padding = "5px 2px";
      row.style.cursor = "pointer";
      const sub = r.username ? "@" + r.username : String(r.userId || "");

      if (friendFilter === "activity") {
        const streak = Number(r.streakDays || 0);
        const xp = Number(r.lastXp || 0);
        const idle = Number(r.inactiveDays || 0);
        const streakTxt = streak > 0 ? `🔥 ${t("f.days", { n: streak })}` : "💤 0";
        const idleTxt = idle > 0 && idle < 999 ? t("f.days", { n: idle }) : idle >= 999 ? "∞" : t("f.idle0");
        row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
            <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              ${r.name || sub}
            </div>
            <small>${t("f.rowInfo", { streak: streakTxt, xp, idle: idleTxt })}</small>
          </div>`;
        row.addEventListener("click", () => {
          const u = r.username || r.name;
          if (u) window.open("https://www.duolingo.com/profile/" + encodeURIComponent(u), "_blank");
        });
        els.friendsList.appendChild(row);
        continue;
      }

      const icon = r.followsMe ? "✅" : "❌";
      const deadIcon = r.inactive ? " · 💤" : "";
      const excludedIcon = isExcluded(r.userId) ? " · 🛡" : "";
      const tagInfo = findTagByUser(r.userId, r.username);
      const tagIcon =
        tagInfo && tagInfo.label
          ? ` · <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${tagInfo.color || "#58cc02"};margin:0 2px"></span>`
          : "";
      row.innerHTML = `<div class="dh-setting-label" style="min-width:0">
          <div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${icon} ${r.name || sub}${tagIcon}${deadIcon}${excludedIcon}
          </div>
          <small>${sub}</small>
        </div>
        <button class="dh-btn" data-tag-edit="1" title="${t("f.tagTitle")}" style="padding:4px 7px;font-size:11px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center">✏</button>
        <button class="dh-btn" data-exclude="1" title="${isExcluded(r.userId) ? t("excl.rmTitle") : t("excl.addTitle")}" style="padding:4px 7px;font-size:11px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center">${isExcluded(r.userId) ? "🛡✓" : "🛡"}</button>
        <button class="dh-btn" data-block="1" title="${t("f.blockTitle")}" style="padding:4px 8px;font-size:13px;line-height:1;flex-shrink:0;width:30px;display:inline-flex;align-items:center;justify-content:center">🚫</button>
        <button class="dh-btn" data-unfollow="1" title="${t("f.unfTitle")}" style="padding:4px 8px;font-size:13px;line-height:1;flex-shrink:0;width:30px;display:inline-flex;align-items:center;justify-content:center">×</button>`;
      row.addEventListener("click", (e) => {
        if (e.target && e.target.closest && e.target.closest("[data-unfollow],[data-exclude],[data-block],[data-tag-edit]")) return;
        const u = r.username || r.name;
        if (u) window.open("https://www.duolingo.com/profile/" + encodeURIComponent(u), "_blank");
      });
      const tagBtn = row.querySelector("[data-tag-edit]");
      if (tagBtn) {
        tagBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          showTagEditor(r);
        });
      }
      const unBtn = row.querySelector("[data-unfollow]");
      if (unBtn) {
        unBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          unBtn.disabled = true;
          unBtn.textContent = "…";
          const ok = await unfollowUser(r.userId);
          if (ok) {
            logAction({
              type: "unfollow",
              userId: r.userId,
              name: r.name || sub,
              username: r.username || "",
            });
            // после одиночной отписки убираем из исключений
            removeExclude(r.userId);
            showToast(t("f.unfDone", { u: r.name || sub }));
            if (friendsCache) {
              friendsCache.rows = friendsCache.rows.filter((x) => String(x.userId) !== String(r.userId));
            }
            renderFriends();
          } else {
            unBtn.disabled = false;
            unBtn.textContent = "×";
            showToast(t("f.unfFailed"), true);
          }
        });
      }
      const blBtn = row.querySelector("[data-block]");
      if (blBtn) {
        blBtn.addEventListener("click", async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const okGo = await showConfirm(
            t("f.blockConfirm", { u: r.name || sub }),
            t("m.titleBlock"),
          );
          if (!okGo) return;
          blBtn.disabled = true;
          blBtn.textContent = "…";
          const ok = await blockUser(r.userId);
          if (ok) {
            logAction({
              type: "block",
              userId: r.userId,
              name: r.name || sub,
              username: r.username || "",
            });
            addBlock(r);
            removeExclude(r.userId);
            showToast(t("f.blockDone", { u: r.name || sub }));
            if (friendsCache) {
              friendsCache.rows = friendsCache.rows.filter((x) => String(x.userId) !== String(r.userId));
            }
            renderFriends();
          } else {
            blBtn.disabled = false;
            blBtn.textContent = "🚫";
            showToast(t("f.blockFailed"), true);
          }
        });
      }
      const exBtn = row.querySelector("[data-exclude]");
      if (exBtn) {
        exBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isExcluded(r.userId)) {
            removeExclude(r.userId);
            showToast(t("excl.removed"));
          } else {
            addExclude(r);
            showToast(t("excl.added"));
          }
          renderFriends();
        });
      }
      els.friendsList.appendChild(row);
    }
    setFriendsStatus(friendsCountLabel(rows.length));
  }

  async function loadFriends() {
    const btn = els.friendsLoad;
    if (btn) btn.disabled = true;
    setFriendsStatus(t("f.loading"));
    try {
      const me = await getMe();
      if (!me || !me.id) throw new Error(t("f.notLoggedIn"));

      const [following, followers] = await Promise.all([
        fetchUserList(me.id, "following"),
        fetchUserList(me.id, "followers"),
      ]);

      const followersSet = new Map();
      for (const f of followers) {
        followersSet.set(String(f.userId), f);
      }

      const rows = following.map((u) => {
        const hit = followersSet.get(String(u.userId));
        return {
          userId: String(u.userId),
          name: u.displayName || u.username || u.userId,
          username: u.username || (hit && hit.username) || "",
          followsMe: !!hit,
        };
      });

      // сортировка: сначала не подписаны, потом взаимные
      rows.sort((a, b) => {
        if (a.followsMe !== b.followsMe) return a.followsMe ? 1 : -1;
        return String(a.name).localeCompare(String(b.name));
      });

      const rowIds = new Set(rows.map((r) => String(r.userId)));
      const scanUsers = rows.map((r) => ({ ...r })).concat(
        followers
          .filter((f) => !rowIds.has(String(f.userId)))
          .map((f) => ({
            userId: String(f.userId),
            name: f.displayName || f.username || f.userId,
            username: f.username || "",
            followsMe: true,
            iFollow: false,
          })),
      );

      friendsCache = {
        rows,
        scanUsers,
        followingCount: following.length,
        followersCount: followers.length,
        scannedAt: null,
      };
      syncUnfollowInactiveButton();
      // синхронизируем аккаунт перед diff, чтобы не смешать снапшоты
      try { switchAccount(currentAccountId()); } catch {}
      diffFriendSnapshots(following, followers);
      updateChangesBadge();
      renderFriends();
    } catch (e) {
      setFriendsStatus(t("f.error", { msg: e && e.message }));
      showToast(t("f.loadFailed"), true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  let scanRunning = false;

  function syncUnfollowInactiveButton() {
    const scanned = !!(friendsCache && friendsCache.scannedAt);
    const tip = scanned
      ? ""
      : t("s.scanBtnOff");
    if (els.unfollowInactive) {
      els.unfollowInactive.disabled = !scanned;
      els.unfollowInactive.title = tip;
    }
    if (els.blockInactive) {
      els.blockInactive.disabled = !scanned;
      els.blockInactive.title = tip;
    }
    syncActivitySortState();
  }

  function syncActivitySortState() {
    if (!els.activitySort) return;
    const scanned = !!(friendsCache && friendsCache.scannedAt);
    els.activitySort.style.opacity = scanned ? "1" : "0.45";
    els.activitySort.dataset.ready = scanned ? "1" : "0";
    els.activitySort.title = scanned
      ? ""
      : t("s.sortOff");
  }

  /** Опрашивает друзей и помечает неактивных. */
  async function scanFriendActivity() {
    const cache = friendsCache;
    const targets = (cache && (cache.scanUsers || cache.rows)) || [];
    if (!targets.length) {
      showToast(t("s.needList"));
      return;
    }
    if (scanRunning) return;
    scanRunning = true;
    const btn = els.scanActivity;
    if (btn) btn.disabled = true;
    const delay = Math.max(0, DATA.settings.requestDelay || 350);
    const daysLimit = DATA.settings.inactiveDays || 7;
    let scanned = 0;

    setFriendsStatus(t("s.progress", { done: 0, n: targets.length }));
    for (const r of targets) {
      if (!scanRunning) break;
      try {
        const data = await apiGet(
          `${API.users}/${r.userId}?fields=totalXp,streak,streakData`,
        );
        const streakData = data && data.streakData;
        const cur = streakData && streakData.currentStreak;
        const daysLimit = DATA.settings.inactiveDays || 7;

        // дата последней активности
        let activityTs = NaN;
        if (cur) {
          const lastExt = cur.lastExtendedDate ? Date.parse(cur.lastExtendedDate) : NaN;
          const start = cur.startDate ? Date.parse(cur.startDate) : NaN;
          activityTs = Number.isFinite(lastExt) ? lastExt : start;
        }
        if (!Number.isFinite(activityTs) && streakData && streakData.previousStreak && streakData.previousStreak.endDate) {
          activityTs = Date.parse(streakData.previousStreak.endDate);
        }

        let inactive = false;
        let inactiveDays = 999;
        if (Number.isFinite(activityTs)) {
          inactiveDays = Math.floor((Date.now() - activityTs) / 86400000);
          inactive = inactiveDays >= daysLimit;
        } else {
          // нет даты активности — серия отсутствует
          inactive = !cur || !cur.startDate;
          inactiveDays = inactive ? 999 : 0;
        }

        r.inactive = inactive;
        r.inactiveDays = inactiveDays;
        r.lastXp = data.totalXp != null ? Number(data.totalXp) : r.lastXp || 0;
        r.streakDays = data.streak != null ? Number(data.streak) : r.streakDays || 0;
        r.scannedAt = Date.now();
      } catch {
        // не помечаем при ошибке
      }
      scanned++;
      if (scanned % 5 === 0 || scanned === targets.length) {
        setFriendsStatus(t("s.progress", { done: scanned, n: targets.length }));
      }
      if (delay) {
        await new Promise((res) => setTimeout(res, delay));
      }
    }

    if (friendsCache) {
      // синхронизируем флаги в rows по userId
      const byId = new Map(targets.map((t) => [String(t.userId), t]));
      friendsCache.rows = (friendsCache.rows || []).map((r) => {
        const t = byId.get(String(r.userId));
        return t
          ? {
              ...r,
              inactive: t.inactive,
              inactiveDays: t.inactiveDays,
              lastXp: t.lastXp,
              streakDays: t.streakDays,
              scannedAt: t.scannedAt,
            }
          : r;
      });
      friendsCache.scanUsers = targets;
      friendsCache.scannedAt = Date.now();
    }
    syncUnfollowInactiveButton();
    renderFriends();
    const dead = targets.filter((r) => r.inactive).length;
    setFriendsStatus(
      scanRunning
        ? t("s.done", { n: targets.length, dead, d: daysLimit })
        : t("s.stopped", { done: scanned, n: targets.length, dead }),
    );
    showToast(scanRunning ? t("s.toastDone", { n: dead }) : t("s.toastStopped"));
    scanRunning = false;
    if (btn) btn.disabled = false;
  }

  function stopActivityScan() {
    scanRunning = false;
    showToast(t("s.toastStop"));
  }

  // ========== XP: фейк-буст + накрутка ==========
  // ⚠️ Читы, на свой страх и риск.
  let xpRunning = false;

  function setXpStatus(t) {
    if (els.xpStatus) els.xpStatus.textContent = t;
  }

  function syncXpBoostFlag() {
    const on = !!DATA.settings.fakeXpBoost;
    try {
      localStorage.setItem("dh_fake_xpboost", on ? "true" : "false");
      localStorage.setItem(
        "dh_xpboost_mins",
        String(DATA.settings.xpBoostMins || 15),
      );
    } catch {}
    if (els.setXpBoost) els.setXpBoost.classList.toggle("on", on);
    if (els.xpBoost15 && els.xpBoost60) {
      const m = DATA.settings.xpBoostMins || 15;
      els.xpBoost15.classList.toggle("dh-btn-primary", on && m === 15);
      els.xpBoost60.classList.toggle("dh-btn-primary", on && m === 60);
    }
    setXpStatus(
      on
        ? t("xp.boostStatus", { n: DATA.settings.xpBoostMins || 15 })
        : "",
    );
  }

  // ========== Leaderboard: показать разрыв XP ==========
  function installLeaderboardGaps() {
    if (window.__dhLbGaps) return;
    window.__dhLbGaps = true;

    // Счёт строки: ищем элемент/текстовый узел, который содержит только
    // «число + очк», — так цифры из ника не склеиваются со счётом
    // («gweTqWc2356 очков» → 356, а не 2356).
    var XP_RE = /^(\d{1,3}(?: \d{3})*|\d+)\s*очк/;
    function extractRowXp(row) {
      var norm = function (s) { return (s || "").replace(/\s+/g, " ").trim(); };
      var pick = function (m) { return parseInt(m[1].replace(/\s/g, ""), 10); };
      // сначала самые вложенные элементы: ячейка со счётом своим текстом
      var all = row.querySelectorAll("*");
      for (var i = all.length - 1; i >= 0; i--) {
        var m = norm(all[i].textContent).match(XP_RE);
        if (m) return pick(m);
      }
      // затем отдельные текстовые узлы строки
      for (var j = row.childNodes.length - 1; j >= 0; j--) {
        if (row.childNodes[j].nodeType !== 3) continue;
        var m2 = norm(row.childNodes[j].textContent).match(XP_RE);
        if (m2) return pick(m2);
      }
      return null;
    }

    function injectGaps() {
      if (location.pathname.indexOf("/leaderboard") === -1) return;
      if (!window.__dhLbDebug) {
        window.__dhLbDebug = true;
      }
      // строки лидерборда: A._3kvGS с h=64, текст вида "N...Name...XP очков"
      var rows = document.querySelectorAll("a._3kvGS, a[class*='_3kvGS']");
      if (rows.length < 3) return;

      var entries = [];
      for (var i = 0; i < rows.length; i++) {
        var el = rows[i];
        var xp = extractRowXp(el);
        if (xp === null) continue;
        // «я» — класс MytTp
        var isMe = (el.className || "").indexOf("MytTp") !== -1;
        entries.push({ el: el, xp: xp, isMe: isMe });
      }

      if (entries.length < 2) return;

      var myXp = null;
      for (var j = 0; j < entries.length; j++) {
        if (entries[j].isMe) { myXp = entries[j].xp; break; }
      }
      if (myXp === null) return;

      // бейджи разрывов: обновляем на месте и только при изменении
      for (var m = 0; m < entries.length; m++) {
        var e = entries[m];
        if (e.isMe) continue;
        var gap = e.xp - myXp;
        var badge = e.el.querySelector(".dh-lb-gap");
        if (gap === 0) {
          if (badge) badge.remove();
          continue;
        }
        var txt = (gap > 0 ? "+" : "") + fmtNum(gap);
        var css = "margin-left:8px;padding:1px 6px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;vertical-align:middle;pointer-events:none;" +
          (gap > 0
            ? "background:rgba(88,204,2,0.15);color:#1F7A1F;"
            : "background:rgba(192,57,43,0.12);color:#B02A1E;");
        var mark = txt + "|" + (gap > 0 ? "g" : "r");
        if (badge) {
          if (badge.getAttribute("data-gap") !== mark) {
            badge.textContent = txt;
            badge.setAttribute("data-gap", mark);
            badge.style.cssText = css;
          }
          continue;
        }
        badge = document.createElement("span");
        badge.className = "dh-lb-gap";
        badge.textContent = txt;
        badge.setAttribute("data-gap", mark);
        badge.style.cssText = css;
        e.el.appendChild(badge);
      }
      // чистим бейджи строк, которых больше нет в данных
      var stale = document.querySelectorAll(".dh-lb-gap");
      var live = new Set();
      for (var m2 = 0; m2 < entries.length; m2++) live.add(entries[m2].el);
      for (var b = 0; b < stale.length; b++) {
        if (!live.has(stale[b].parentElement)) stale[b].remove();
      }

      // кнопки заявок в друзья — состояние из кеша подписок
      injectLeagueActions(rows);
    }

    lbSiteRefresh = injectGaps;
    var gapMs = Math.max(1, Math.min(60, (DATA.settings && DATA.settings.lbGapRefresh) || 2)) * 1000;
    setInterval(function() {
      try { injectGaps(); } catch (e) { console.warn("[DH-LB] error", e); }
    }, gapMs);
    setTimeout(injectGaps, 1000);
  }

  function installXpBoostHook() {
    if (document.getElementById("dh-xpboost-hook")) return;
    const s = document.createElement("script");
    s.id = "dh-xpboost-hook";
    s.textContent = `(function() {
      if (window.__dhXpBoostHooked) return;
      window.__dhXpBoostHooked = true;

      function active() {
        try { return localStorage.getItem('dh_fake_xpboost') === 'true'; } catch (e) { return false; }
      }
      function mins() {
        try { return parseInt(localStorage.getItem('dh_xpboost_mins') || '15', 10) || 15; } catch (e) { return 15; }
      }
      function isUserUrl(url) {
        return /\\/\\d{4}-\\d{2}-\\d{2}\\/users\\//.test(String(url)) ||
          /\\/2023-05-23\\/users\\//.test(String(url));
      }
      function modUser(text) {
        try {
          var d = JSON.parse(text);
          if (!active()) return text;
          var exp = Date.now() + mins() * 60 * 1000;
          d.hasPlus = d.hasPlus || true;
          d.shopItems = Object.assign({}, d.shopItems, {
            xp_boost_15: { itemName: 'xp_boost_15', expirationTime: exp, quantity: 1 },
            xp_boost_60: { itemName: 'xp_boost_60', expirationTime: exp, quantity: 1 },
            general_xp_boost: { itemName: 'general_xp_boost', expirationTime: exp, quantity: 1 },
            xp_boost_stackable: { itemName: 'xp_boost_stackable', expirationTime: exp, quantity: 1 }
          });
          if (!d.trackingProperties || typeof d.trackingProperties !== 'object') d.trackingProperties = {};
          d.trackingProperties.has_item_xp_boost_15 = true;
          d.trackingProperties.has_item_xp_boost_60 = true;
          d.trackingProperties.has_item_general_xp_boost = true;
          if (d.activeXpBoost == null) {
            d.activeXpBoost = { multiplier: 2, expirationTime: exp };
          }
          return JSON.stringify(d);
        } catch (e) { return text; }
      }
      function makeResponse(text, orig) {
        var hdrs = {};
        try {
          orig.headers.forEach(function(v, k) { hdrs[k] = v; });
        } catch (e) {}
        hdrs['content-type'] = 'application/json';
        return new Response(text, {
          status: orig.status,
          statusText: orig.statusText,
          headers: hdrs
        });
      }

      var origFetch = window.fetch;
      window.fetch = function(resource, options) {
        var url = resource instanceof Request ? resource.url : String(resource || '');
        var method = options && options.method ? String(options.method).toUpperCase() : 'GET';
        if (method === 'GET' && active() && isUserUrl(url) && url.indexOf('shop-items') === -1) {
          return origFetch.apply(this, arguments).then(function(r) {
            return r.clone().text().then(function(t) {
              return makeResponse(modUser(t), r);
            }).catch(function() { return r; });
          });
        }
        return origFetch.apply(this, arguments);
      };
      window.fetch.__dhXpBoost = true;

      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function(method, url) {
        this.__dhXpUser = String(method || '').toUpperCase() === 'GET' && isUserUrl(url) && String(url).indexOf('shop-items') === -1;
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function() {
        var xhr = this;
        if (xhr.__dhXpUser) {
          var origChange = xhr.onreadystatechange;
          xhr.onreadystatechange = function() {
            if (xhr.readyState === 4 && xhr.status >= 200 && xhr.status < 300 && active()) {
              try {
                var raw = modUser(xhr.responseText);
                Object.defineProperty(xhr, 'responseText', { writable: true, configurable: true, value: raw });
                Object.defineProperty(xhr, 'response', { writable: true, configurable: true, value: raw });
              } catch (e) {}
            }
            if (origChange) origChange.apply(this, arguments);
          };
        }
        return origSend.apply(this, arguments);
      };
    })();`;
    (document.documentElement || document.body).appendChild(s);
    s.remove();
    syncXpBoostFlag();
  }

  const STORY_SLUG = "fr-en-le-passeport";


  async function farmXp(mode) {
    if (xpRunning) return;
    const target = Math.max(50, Math.min(99999, parseInt(els.xpAmount && els.xpAmount.value, 10) || 50));
    xpRunning = true;
    if (els.xpToggle) els.xpToggle.textContent = t("tool.stop");
    setXpStatus(t("xp.start", { mode, target }));

    const langs = await getMeLanguages();
    const myId = getMyId();
    let earned = 0;
    let fails = 0;

    try {
      while (xpRunning && earned < target) {
        let got = 0;
        if (mode === "stories") {
          const res = await new Promise((resolve) => {
            GM_xmlhttpRequest({
              method: "POST",
              url: `https://stories.duolingo.com/api2/stories/${STORY_SLUG}/complete`,
              headers: {
                "Content-Type": "application/json",
                accept: "application/json",
                authorization: "Bearer " + (getToken() || ""),
              },
              data: JSON.stringify({
                awardXp: true,
                completedBonusChallenge: true,
                fromLanguage: langs.fromLanguage === "en" ? "fr" : langs.fromLanguage,
                learningLanguage: "en",
                hasXpBoost: true,
                illustrationFormat: "svg",
                isFeaturedStoryInPracticeHub: true,
                isLegendaryMode: true,
                isV2Redo: false,
              }),
              timeout: 20000,
              onload(r) {
                let body = null;
                try {
                  body = JSON.parse(r.responseText || "null");
                } catch {}
                resolve({ status: r.status, body });
              },
              onerror() {
                resolve({ status: 0, body: null });
              },
              ontimeout() {
                resolve({ status: 0, body: null });
              },
            });
          });
          if (res.status === 200) {
            got = Number((res.body && (res.body.awardedXp || res.body.xpGain)) || 499);
          }
        }

        if (got > 0) {
          earned += got;
          fails = 0;
          setXpStatus(t("xp.progress", { earned, target }));
        } else {
          fails++;
          if (fails >= 5) {
            setXpStatus(t("xp.tooManyErrors"));
            break;
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
        await new Promise((r) => setTimeout(r, 350 + Math.floor(Math.random() * 350)));
      }
      if (earned > 0) logFarmXp(earned);
      setXpStatus(earned ? t("xp.done", { n: earned }) : t("xp.nothing"));
      showToast(earned ? t("xp.toast", { n: earned }) : t("xp.nothingToast"), !earned);
    } catch (e) {
      setXpStatus(t("f.error", { msg: e && e.message }));
      showToast(t("xp.error"), true);
    } finally {
      xpRunning = false;
      if (els.xpToggle) els.xpToggle.textContent = t("tool.start");
    }
  }

  function stopXpFarm() {
    xpRunning = false;
    showToast(t("xp.stopped"));
  }

  // ========== Confirm dialog ==========
  function showConfirm(message, title) {
    return new Promise((resolve) => {
      if (!shadow) {
        resolve(window.confirm(message));
        return;
      }
      const theme = DATA.settings.theme || "win95";
      const overlay = document.createElement("div");
      overlay.className = "dh-confirm-overlay dh-theme-" + theme;
      overlay.innerHTML = `
        <div class="dh-confirm-box">
          <div class="dh-confirm-title">${title || t("ui.confirmTitle")}</div>
          <div class="dh-confirm-body"></div>
          <div class="dh-confirm-actions">
            <button class="dh-btn" data-cf="no">${t("ui.cancel")}</button>
            <button class="dh-btn dh-btn-primary" data-cf="yes">${t("ui.yes")}</button>
          </div>
        </div>
      `;
      overlay.querySelector(".dh-confirm-body").textContent = message;
      const done = (val) => {
        overlay.remove();
        resolve(val);
      };
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) done(false);
      });
      overlay.querySelector('[data-cf="no"]').addEventListener("click", () => done(false));
      overlay.querySelector('[data-cf="yes"]').addEventListener("click", () => done(true));
      shadow.appendChild(overlay);
    });
  }

  function showAbout() {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    const ver = (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || CURRENT_VERSION;
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:420px">
        <div class="dh-confirm-title">${t("help.title")}</div>
        <div class="dh-confirm-body" style="max-height:55vh;overflow-y:auto;line-height:1.55">
          <p style="margin:0 0 10px">
            ${t("help.intro")}
          </p>
          <p style="margin:0 0 8px"><strong>${t("help.whatCan")}</strong></p>
          <ul style="margin:0 0 10px;padding-left:18px">
            <li>${t("help.f1")}</li>
            <li>${t("help.f2")}</li>
            <li>${t("help.f3")}</li>
            <li>${t("help.f4")}</li>
            <li>${t("help.f5")}</li>
            <li>${t("help.f6")}</li>
            <li>Темы: Win95 / WinXP / Vista / Win11 / Material 3 / iOS Liquid Glass / MacOS / iOS old / Die my Darling</li>
          </ul>
          <p style="margin:0 0 10px">
            ${t("help.credits1")}
            <strong>DuoHacker</strong>.
          </p>
          <p style="margin:0 0 10px">
            ${t("help.credits2")}
            <a href="https://github.com/Vidrimers/Universal-marker" target="_blank" rel="noopener"
               style="color:#58cc02;text-decoration:underline">💀 Universal Marker</a>.
          </p>
          <p style="margin:0;color:#888;font-size:11px">
            ${t("help.warn")}
          </p>
		  <p style="margin:0;color:#888;font-size:11px">
            ${t("help.warn2")}
          </p>
        </div>
        <div class="dh-confirm-actions">
          <button class="dh-btn dh-btn-primary" data-about="close">${t("ui.ok")}</button>
        </div>
      </div>
    `;
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('[data-about="close"]').addEventListener("click", close);
    shadow.appendChild(overlay);
  }

  function showLicense() {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:400px">
        <div class="dh-confirm-title">${t("lic.title")}</div>
        <div class="dh-confirm-body" style="line-height:1.55">
          <p style="margin:0 0 10px">
            <strong>CC BY-NC-ND 4.0</strong><br/>
            Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International
          </p>
          <div style="margin:0 0 10px;font-size:12px">
            <div style="margin:3px 0">${t("lic.free")}</div>
            <div style="margin:3px 0">${t("lic.share")}</div>
            <div style="margin:3px 0">${t("lic.commercial")}</div>
            <div style="margin:3px 0">${t("lic.derivatives")}</div>
          </div>
          <p style="margin:0 0 10px;font-size:11px;color:#888">
            ${t("lic.commercialNote")}
          </p>
        </div>
        <div class="dh-confirm-actions">
          <button class="dh-btn" data-license="full">${t("lic.full")}</button>
          <button class="dh-btn dh-btn-primary" data-license="close">${t("ui.ok")}</button>
        </div>
      </div>`;
    shadow.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-license="close"]').addEventListener("click", close);
    overlay.querySelector('[data-license="full"]').addEventListener("click", () => {
      window.open("https://github.com/Vidrimers/Duolingo-helper/blob/master/LICENSE", "_blank");
    });
  }

  // ========== «Поддержать проект»: кошельки + отключение рекламы ==========
  function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text);
    } catch {}
    try {
      const ta = document.createElement("textarea");
      ta.value = String(text);
      ta.style.cssText = "position:fixed;left:-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return Promise.resolve();
    } catch {
      return Promise.reject();
    }
  }

  function showDonateModal() {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    let adRemovalWallets = [];
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:420px">
        <div class="dh-confirm-title">${t("donate.title")}</div>
        <div class="dh-confirm-body" style="max-height:60vh;overflow:auto">
          <div style="font-size:11px;opacity:0.7;margin-bottom:6px">${t("donate.wallets")}</div>
          <div data-donate="wallets"><div class="dh-muted" style="font-size:11px">${t("donate.loading")}</div></div>
          <div style="font-size:11px;opacity:0.7;margin:12px 0 6px">${t("donate.removeAds")}</div>
          <div data-donate="ads"><div class="dh-muted" style="font-size:11px">${t("donate.loading")}</div></div>
          <div class="dh-muted" data-donate="msg" style="font-size:11px;margin-top:8px;min-height:14px"></div>
        </div>
        <div class="dh-confirm-actions">
          <button class="dh-btn dh-btn-primary" data-donate="close">${t("ui.ok")}</button>
        </div>
      </div>`;
    shadow.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-donate="close"]').addEventListener("click", close);

    let msgTimer = 0;
    const msg = (text, isErr) => {
      const el = overlay.querySelector('[data-donate="msg"]');
      el.textContent = text || "";
      el.style.color = isErr ? "#c0392b" : "";
      clearTimeout(msgTimer);
      if (text) {
        msgTimer = setTimeout(() => {
          if (el.isConnected) {
            el.textContent = "";
            el.style.color = "";
          }
        }, 2500);
      }
    };

    // короткая подсветка скопированного текста
    const flashCopy = (el) => {
      try {
        const prev = el.style.background;
        el.style.background = "rgba(27, 94, 158, 0.22)";
        el.style.borderRadius = "3px";
        setTimeout(() => {
          if (!el.isConnected) return;
          el.style.background = prev;
        }, 1200);
      } catch {}
    };

    const copyAndFlash = (el) => {
      flashCopy(el);
      copyText(el.textContent).then(() => msg(t("donate.copied"))).catch(() => msg(t("donate.copyFail"), true));
    };

    // кошельки
    GM_xmlhttpRequest({
      method: "GET",
      url: BOT_API + "/api/wallets?where=script",
      timeout: 10000,
      onload(r) {
        try {
          const d = JSON.parse(r.responseText || "null");
          const list = (d && d.wallets) || [];
          const box = overlay.querySelector('[data-donate="wallets"]');
          if (!list.length) {
            box.innerHTML = `<div class="dh-muted" style="font-size:11px">${t("donate.noWallets")}</div>`;
            return;
          }
          box.innerHTML = list
            .map(
              (w, i) => `
            <div style="display:flex;gap:10px;align-items:center;padding:8px;border:1px solid rgba(128,128,128,0.25);border-radius:8px;margin-bottom:6px">
              ${w.qr ? `<img src="${w.qr}" alt="" style="width:64px;height:64px;flex-shrink:0;border-radius:4px">` : ""}
              <div style="flex:1;min-width:0">
                <div style="font-weight:600;font-size:12px">${w.currency}${w.label ? " · " + w.label : ""}</div>
                <div class="dh-muted" data-copy-addr="${i}" style="font-size:10px;word-break:break-all;cursor:pointer;opacity:0.85" title="${t("donate.copy")}">${w.address}</div>
              </div>
            </div>`,
            )
            .join("");
          box.addEventListener("click", (e) => {
            const el = e.target.closest("[data-copy-addr]");
            if (!el) return;
            copyAndFlash(el);
          });
        } catch {
          overlay.querySelector('[data-donate="wallets"]').innerHTML =
            `<div class="dh-muted" style="font-size:11px">${t("donate.loadFail")}</div>`;
        }
      },
      onerror() {
        overlay.querySelector('[data-donate="wallets"]').innerHTML =
          `<div class="dh-muted" style="font-size:11px">${t("donate.loadFail")}</div>`;
      },
    });

    // отключение рекламы: цены
    GM_xmlhttpRequest({
      method: "GET",
      url: BOT_API + "/api/ads/prices",
      timeout: 10000,
      onload(r) {
        try {
          const d = JSON.parse(r.responseText || "null");
          const allPrices = (d && d.prices) || [];
          // кошельки «Оплата» грузим первыми — по ним фильтр валют
          GM_xmlhttpRequest({
            method: "GET",
            url: BOT_API + "/api/wallets?where=ad_removal",
            timeout: 8000,
            onload(rr) {
              try {
                const dd = JSON.parse(rr.responseText || "null");
                adRemovalWallets = (dd && dd.wallets) || [];
              } catch {
                adRemovalWallets = [];
              }
              const allow = new Set(adRemovalWallets.map((w) => String(w.currency || "").toUpperCase()));
              const prices = allow.size
                ? allPrices.filter((p) => allow.has(String(p.currency || "").toUpperCase()))
                : allPrices;
              const fmtAmt = (v) => {
                const n = Number(v);
                return Number.isFinite(n) ? Number(n.toPrecision(6)) : v;
              };
              const box = overlay.querySelector('[data-donate="ads"]');
              if (!prices.length) {
                box.innerHTML = `<div class="dh-muted" style="font-size:11px">${t("donate.noPrices")}</div>`;
                return;
              }
              const opts = prices.map((p) => `<option value="${escHtml(p.currency)}">${escHtml(p.currency)} — ${fmtAmt(p.amount)}</option>`).join("");
          box.innerHTML = `
            <div style="font-size:11px;margin-bottom:6px">${t("donate.removeAdsHint")}</div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <select class="dh-input" data-donate="cur" style="width:auto">${opts}</select>
              <button class="dh-btn" data-donate="ask">${t("donate.createRequest")}</button>
            </div>
            <div data-donate="pay" style="margin-top:8px"></div>`;
          const pay = box.querySelector('[data-donate="pay"]');
          let curCode = "";
          function renderPay() {
            const cur = box.querySelector('[data-donate="cur"]').value;
            const price = prices.find((p) => p.currency === cur) || {};
            const wallet = adRemovalWallets.find((w) => w.currency === cur);
            if (!curCode) curCode = "AD-" + Math.random().toString(36).slice(2, 6).toUpperCase();
            pay.innerHTML = `
              <div style="font-size:11px;padding:8px;border:1px dashed rgba(128,128,128,0.35);border-radius:8px;display:flex;gap:10px;align-items:flex-start">
                ${wallet && wallet.qr ? `<img src="${wallet.qr}" alt="" style="width:88px;height:88px;flex-shrink:0;border-radius:4px">` : ""}
                <div style="flex:1;min-width:0">
                  <div><b>${t("donate.price")}:</b> ${price.amount != null ? fmtAmt(price.amount) : "—"} ${escHtml(cur)}</div>
                  ${wallet ? `<div style="word-break:break-all;margin-top:4px"><b>${t("donate.payTo")}:</b> <span data-copy-pay style="cursor:pointer" title="${t("donate.copy")}">${wallet.address}</span></div>` : ""}
                  <div style="margin-top:4px"><b>${t("donate.payCode")}:</b> <span data-copy-code style="cursor:pointer;font-weight:600">${curCode}</span></div>
                  <div class="dh-muted" style="margin-top:4px;font-size:10px">${t("donate.payNote")}</div>
                </div>
              </div>`;
          }
          renderPay();
          box.querySelector('[data-donate="cur"]').addEventListener("change", () => {
            curCode = "";
            renderPay();
          });
          pay.addEventListener("click", (e) => {
            const el = e.target.closest("[data-copy-pay],[data-copy-code]");
            if (!el) return;
            copyAndFlash(el);
          });
          box.querySelector('[data-donate="ask"]').addEventListener("click", () => {
            const cur = box.querySelector('[data-donate="cur"]').value;
            const price = prices.find((p) => p.currency === cur) || {};
            if (!curCode) curCode = "AD-" + Math.random().toString(36).slice(2, 6).toUpperCase();
            GM_xmlhttpRequest({
              method: "POST",
              url: BOT_API + "/api/ads/removal-request",
              headers: { "content-type": "application/json" },
              data: JSON.stringify({
                duolingoUserId: myIdSafe(),
                currency: cur,
                amount: price.amount,
                note: curCode,
              }),
              timeout: 8000,
            });
            msg(t("donate.requestSent"));
          });
          },
        });
      } catch {
          overlay.querySelector('[data-donate="ads"]').innerHTML =
            `<div class="dh-muted" style="font-size:11px">${t("donate.loadFail")}</div>`;
      }
      },
      onerror() {
        overlay.querySelector('[data-donate="ads"]').innerHTML =
          `<div class="dh-muted" style="font-size:11px">${t("donate.loadFail")}</div>`;
      },
    });
  }

  function showTagEditor(user) {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    const id = String(user.userId || "");
    const cur = findTagByUser(user.userId, user.username) || {};
    const saveKey = id || String(user.username || "").toLowerCase().replace(/^@/, "");
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:380px">
        <div class="dh-confirm-title">${t("tags.editorTitle")}</div>
        <div class="dh-confirm-body">
          <div class="dh-muted" style="margin-bottom:10px;font-size:11px">
            ${user.name || user.username || id}
          </div>
          <div style="margin-bottom:8px">
            <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.text")}</div>
            <input class="dh-input" data-tag="label" maxlength="40" style="width:100%" />
          </div>
          <div style="margin-bottom:8px">
            <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.color")}</div>
            <input type="hidden" data-tag="color" value="#58CC02" />
            <div data-tag="palette" style="display:flex;flex-wrap:wrap;gap:5px">
              <button type="button" data-color="#58CC02" style="width:22px;height:22px;border-radius:50%;background:#58CC02;border:2px solid #fff;box-shadow:0 0 0 1.5px #58CC02;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#1CB0F6" style="width:22px;height:22px;border-radius:50%;background:#1CB0F6;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#CE82FF" style="width:22px;height:22px;border-radius:50%;background:#CE82FF;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#FF4B4B" style="width:22px;height:22px;border-radius:50%;background:#FF4B4B;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#FF9600" style="width:22px;height:22px;border-radius:50%;background:#FF9600;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#FFC800" style="width:22px;height:22px;border-radius:50%;background:#FFC800;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#FF6482" style="width:22px;height:22px;border-radius:50%;background:#FF6482;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#00CCAA" style="width:22px;height:22px;border-radius:50%;background:#00CCAA;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#0078D4" style="width:22px;height:22px;border-radius:50%;background:#0078D4;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#8B5CF6" style="width:22px;height:22px;border-radius:50%;background:#8B5CF6;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#6B7280" style="width:22px;height:22px;border-radius:50%;background:#6B7280;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
              <button type="button" data-color="#1A1A1A" style="width:22px;height:22px;border-radius:50%;background:#1A1A1A;border:2px solid #fff;box-shadow:0 0 0 1.5px transparent;cursor:pointer;padding:0"></button>
            </div>
          </div>
          <div style="margin-bottom:4px">
            <div style="font-size:10px;opacity:0.6;margin-bottom:3px">${t("tags.note")}</div>
            <input class="dh-input" data-tag="note" maxlength="120" style="width:100%" />
          </div>
        </div>
        <div class="dh-confirm-actions">
          <button class="dh-btn" data-tag="clear">${t("tags.remove")}</button>
          <button class="dh-btn" data-tag="cancel">${t("tags.cancel")}</button>
          <button class="dh-btn dh-btn-primary" data-tag="save">${t("tags.save")}</button>
        </div>
      </div>
    `;
    const labelIn = overlay.querySelector('[data-tag="label"]');
    const colorIn = overlay.querySelector('[data-tag="color"]');
    const noteIn = overlay.querySelector('[data-tag="note"]');
    const paletteEl = overlay.querySelector('[data-tag="palette"]');
    labelIn.value = cur.label || "";
    colorIn.value = cur.color || "#58CC02";
    noteIn.value = cur.note || "";

    // синхронизация палитры
    function syncPal() {
      if (!paletteEl) return;
      paletteEl.querySelectorAll("[data-color]").forEach((s) => {
        const isActive = s.dataset.color === colorIn.value;
        s.style.boxShadow = isActive ? `0 0 0 1.5px ${colorIn.value}` : "0 0 0 1.5px transparent";
      });
    }
    syncPal();
    if (paletteEl) {
      paletteEl.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-color]");
        if (!btn) return;
        colorIn.value = btn.dataset.color;
        syncPal();
      });
    }

    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('[data-tag="cancel"]').addEventListener("click", close);
    overlay.querySelector('[data-tag="clear"]').addEventListener("click", () => {
      upsertTag({ userId: user.userId, username: user.username, name: user.name }, { label: "", note: "", color: colorIn.value });
      close();
      renderFriends();
      if (els.tagsList && els.tagsList.style.display !== "none") renderTagsList();
      showToast(t("tags.removed"));
    });
    overlay.querySelector('[data-tag="save"]').addEventListener("click", () => {
      upsertTag({ userId: user.userId, username: user.username, name: user.name }, {
        label: labelIn.value.trim(),
        note: noteIn.value.trim(),
        color: colorIn.value,
      });
      close();
      renderFriends();
      if (els.tagsList && els.tagsList.style.display !== "none") renderTagsList();
      showToast(t("tags.saved"));
    });
    shadow.appendChild(overlay);
  }

  function renderTagsList() {
    if (!els.tagsList) return;
    const list = tagListUsers();
    els.tagsList.innerHTML = "";
    updateTagsBadge();
    if (!list.length) {
      els.tagsList.innerHTML = `<div class="dh-muted">${t("tags.empty")}</div>`;
      return;
    }
    for (const u of list) {
      const row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:flex-start;gap:8px;padding:8px;border-radius:8px;background:rgba(128,128,128,0.06);cursor:pointer;transition:background 0.15s";
      row.addEventListener("mouseenter", () => { row.style.background = "rgba(128,128,128,0.12)"; });
      row.addEventListener("mouseleave", () => { row.style.background = "rgba(128,128,128,0.06)"; });
      const swatch = u.color || "#58cc02";
      row.innerHTML = `
        <div style="width:28px;height:28px;border-radius:50%;background:${swatch};color:#fff;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex-shrink:0;margin-top:1px">
          ${(u.name || u.username || "?").charAt(0).toUpperCase()}
        </div>
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${u.name || "—"}${u.username ? ` · <span style="opacity:0.6;font-weight:400">@${u.username}</span>` : ""}</div>
          ${u.label ? `<div style="font-size:11px;margin-top:2px">${u.label}</div>` : ""}
          ${u.note ? `<div style="font-size:10px;opacity:0.6;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📝 ${u.note}</div>` : ""}
        </div>
        <div style="display:flex;flex-direction:column;gap:3px;flex-shrink:0">
          <button class="dh-btn" data-tag-edit="1" title="${t("tags.editTitle")}" style="padding:3px 7px;font-size:10px">✏</button>
          <button class="dh-btn dh-btn-danger" data-tag-del="1" title="${t("tags.delTitle")}" style="padding:3px 7px;font-size:10px">✕</button>
        </div>`;
      row.addEventListener("click", (e) => {
        if (e.target && e.target.closest && e.target.closest("[data-tag-edit],[data-tag-del]")) return;
        if (u.username) {
          window.open("https://www.duolingo.com/profile/" + encodeURIComponent(u.username), "_blank");
        }
      });
      const editBtn = row.querySelector("[data-tag-edit]");
      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          showTagEditor(u);
        });
      }
      const delBtn = row.querySelector("[data-tag-del]");
      if (delBtn) {
        delBtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const ok = await showConfirm(
            t("tags.delConfirm", { u: u.name || u.username || "?" }),
            t("tags.delConfirmTitle"),
          );
          if (!ok) return;
          upsertTag({ userId: u.userId, username: u.username, name: u.name }, { label: "", note: "", color: "#58cc02" });
          renderFriends();
          renderTagsList();
          showToast(t("tags.deleted"));
        });
      }
      els.tagsList.appendChild(row);
    }
  }

  function showTagsListOnly() {
    if (els.tagsList) els.tagsList.style.display = "flex";
    if (els.tagsForm) els.tagsForm.style.display = "none";
    if (els.tagsOpen) els.tagsOpen.style.display = "none";
    if (els.tagsBack) els.tagsBack.style.display = "";
    if (els.tagSave) els.tagSave.style.display = "none";
    renderTagsList();
  }

  function showTagsForm() {
    if (els.tagsList) els.tagsList.style.display = "none";
    if (els.tagsForm) els.tagsForm.style.display = "";
    if (els.tagsOpen) els.tagsOpen.style.display = "";
    if (els.tagsBack) els.tagsBack.style.display = "none";
    if (els.tagSave) els.tagSave.style.display = "";
    syncTagFormFromProfile();
  }

  function syncTagFormFromProfile() {
    const uname = getProfileUsername();
    if (!els.tagLabel) return;
    if (!uname) {
      if (els.tagsUser) els.tagsUser.textContent = t("tags.forProfile");
      els.tagLabel.value = "";
      els.tagNote.value = "";
      els.tagColor.value = "#58CC02";
      syncTagPalette("#58CC02");
      return;
    }
    const tag = findTagByUser(null, uname) || {};
    if (els.tagsUser) els.tagsUser.textContent = t("tags.forUser", { u: uname });
    els.tagLabel.value = tag.label || "";
    els.tagNote.value = tag.note || "";
    els.tagColor.value = tag.color || "#58CC02";
    syncTagPalette(els.tagColor.value);
  }

  /** Подсвечивает активный цвет в палитре. */
  function syncTagPalette(color) {
    const palette = shadow && shadow.querySelector("#dh-tag-palette");
    if (!palette) return;
    palette.querySelectorAll(".dh-swatch").forEach((s) => {
      const isActive = s.dataset.color === color;
      s.classList.toggle("active", isActive);
      s.style.boxShadow = isActive
        ? `0 0 0 1.5px ${color}`
        : "0 0 0 1.5px transparent";
    });
  }

  function saveTagFromForm() {
    const uname = getProfileUsername();
    if (!uname) {
      showToast(t("tags.needProfile"), true);
      return;
    }
    // ищем реальное имя из кеша друзей / подписок
    let realName = uname;
    try {
      const rows = (friendsCache && friendsCache.rows) || [];
      const found = rows.find((r) => (r.username || "").toLowerCase() === uname.toLowerCase());
      if (found) realName = found.displayName || found.name || found.username || uname;
    } catch {}
    upsertTag({ username: uname, name: realName }, {
      label: (els.tagLabel && els.tagLabel.value.trim()) || "",
      note: (els.tagNote && els.tagNote.value.trim()) || "",
      color: (els.tagColor && els.tagColor.value) || "#58cc02",
    });
    showToast(t("tags.saved"));
    renderFriends();
    updateTagsBadge();
    mountInlineTag(uname);
  }

  function showTagsView() {
    showTagsListOnly();
  }

  function openBugReport() {
    const theme = DATA.settings.theme || "win95";
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:340px">
        <div class="dh-confirm-title">${t("bug.title")}</div>
        <div class="dh-confirm-body">
          <p style="margin:0 0 12px">${t("bug.how")}</p>
        </div>
        <div class="dh-confirm-actions" style="justify-content:center;gap:10px">
          <button class="dh-btn dh-btn-primary" data-bug="github">GitHub</button>
          <button class="dh-btn" data-bug="telegram">Telegram</button>
          <button class="dh-btn" data-bug="cancel">${t("ui.cancel")}</button>
        </div>
      </div>`;
    shadow.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-bug="cancel"]').addEventListener("click", close);
    overlay.querySelector('[data-bug="github"]').addEventListener("click", () => {
      close();
      openGitHubBugReport();
    });
    overlay.querySelector('[data-bug="telegram"]').addEventListener("click", () => {
      close();
      openTelegramBugReport();
    });
  }

  function openGitHubBugReport() {
    const ver = (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) || CURRENT_VERSION;
    const body = encodeURIComponent(
      [
        t("bug.version") + ver,
        t("bug.browser"),
        t("bug.theme") + (DATA.settings.theme || "win95"),
        "",
        t("bug.steps"),
        "1. ",
        "2. ",
        "",
        t("bug.expected"),
        "",
        t("bug.actual"),
        "",
        t("bug.extra"),
        "- ",
      ].join("\n"),
    );
    window.open(
      "https://github.com/Vidrimers/Duolingo-helper/issues/new?title=" +
        encodeURIComponent("[Bug] ") +
        "&body=" +
        body,
      "_blank",
    );
  }

  async function openTelegramBugReport() {
    const myId = getMyId();
    if (!myId) {
      showToast(t("ui.noAccount"), true);
      return;
    }
    // проверяем привязку TG
    try {
      const res = await new Promise((resolve) => {
        GM_xmlhttpRequest({
          method: "GET",
          url: BOT_API + "/api/link-status?duolingoUserId=" + encodeURIComponent(myId),
          timeout: 10000,
          onload(r) { try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); } },
          onerror() { resolve(null); },
          ontimeout() { resolve(null); },
        });
      });
      if (!res || !res.linked) {
        showToast(t("tglink.needLinkBug"), true);
        return;
      }
    } catch {
      showToast(t("tglink.checkFailed"), true);
      return;
    }
    // открываем бота с /bugreport
    window.open("https://t.me/Duolingo_Helperbot?start=bugreport_" + myId, "_blank");
  }

  // ========== Toast ==========
  function showToast(msg, isError = false) {
    notify(isError ? "error" : "ok", msg);
  }

  /** Стак уведомлений. kind: ok | error | info | warn */
  function notify(kind, msg) {
    if (!shadow) return;
    let box = shadow.querySelector(".dh-notifs");
    if (!box) {
      box = document.createElement("div");
      box.className = "dh-notifs dh-theme-" + (DATA.settings.theme || "win95");
      shadow.appendChild(box);
    }
    const n = document.createElement("div");
    n.className = "dh-notif " + (kind || "info");
    const icon =
      kind === "error" ? "❌" : kind === "ok" ? "✅" : kind === "warn" ? "⚠️" : "ℹ️";
    n.innerHTML =
      `<span class="dh-notif-icon">${icon}</span><span class="dh-notif-text"></span>`;
    n.querySelector(".dh-notif-text").textContent = String(msg);
    box.appendChild(n);
    requestAnimationFrame(() => n.classList.add("show"));

    const hideSec = Math.max(
      1,
      Math.min(30, (DATA.settings && DATA.settings.notifyHideSec) || 5),
    );
    const remove = () => {
      n.classList.remove("show");
      setTimeout(() => n.remove(), 250);
    };
    const timer = setTimeout(remove, hideSec * 1000);
    n.addEventListener("click", () => {
      clearTimeout(timer);
      remove();
    });

    // не даём стеку вылезти за экран
    while (box.children.length > 6) {
      box.removeChild(box.firstElementChild);
    }
  }

  // ========== Badge (inline, glued to the username element) ==========
  const INLINE_BADGE_ID = "dh-inline-badge";
  const INLINE_STYLE_ID = "dh-inline-style";

  function ensureInlineStyle() {
    if (document.getElementById(INLINE_STYLE_ID)) return;
    const st = document.createElement("style");
    st.id = INLINE_STYLE_ID;
    st.textContent = `
      #${INLINE_BADGE_ID} {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        vertical-align: middle !important;
        margin-left: 8px !important;
        padding: 2px 9px !important;
        border-radius: 999px !important;
        font: 700 11px/1.3 Tahoma, "Segoe UI", sans-serif !important;
        cursor: pointer !important;
        border: 1px solid rgba(0,0,0,0.12) !important;
        box-shadow: 0 1px 3px rgba(0,0,0,0.12) !important;
        white-space: nowrap !important;
        max-width: 220px !important;
        position: static !important;
        box-sizing: border-box !important;
        text-transform: none !important;
        letter-spacing: normal !important;
      }
      #${INLINE_BADGE_ID}:hover { filter: brightness(1.06); }
      #${INLINE_BADGE_ID}.yes {
        background: linear-gradient(to bottom, #6EC27A, #3D8F4A) !important;
        color: #fff !important;
        border-color: #2D6B36 !important;
      }
      #${INLINE_BADGE_ID}.no {
        background: linear-gradient(to bottom, #E9847A, #D6483A) !important;
        color: #fff !important;
        border-color: #8B2A20 !important;
      }
      #${INLINE_BADGE_ID}.checking {
        background: linear-gradient(to bottom, #E8E4D4, #C8C4A8) !important;
        color: #333 !important;
        border-color: #919B9C !important;
      }
      #${INLINE_BADGE_ID}.error {
        background: linear-gradient(to bottom, #F0C48A, #D08A2A) !important;
        color: #fff !important;
        border-color: #A06A1A !important;
      }
      #${INLINE_BADGE_ID} .dh-inline-icon {
        font-size: 12px !important;
        line-height: 1 !important;
        font-style: normal !important;
      }
      #${INLINE_BADGE_ID} .dh-inline-text {
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  /** Ищем в DOM элемент с именем пользователя (то, что в URL профиля). */
  function findNameEl(username) {
    if (!username) return null;
    const uname = username.toLowerCase();
    const skip = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "INPUT", "TEXTAREA"]);

    const isMatch = (text) => {
      const t = (text || "").trim().toLowerCase().replace(/^@/, "");
      return t === uname;
    };

    const candidates = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walk.nextNode())) {
      if (skip.has(node.tagName)) continue;
      if (node.id === INLINE_BADGE_ID) continue;
      if (node.closest && (node.closest("#" + HOST_ID) || node.closest("#" + INLINE_BADGE_ID))) {
        continue;
      }
      if (node.childElementCount > 3) continue;
      if (!isMatch(node.textContent)) continue;

      const rect = node.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 8) continue;

      const cs = getComputedStyle(node);
      if (cs.visibility === "hidden" || cs.display === "none") continue;

      const fontSize = parseFloat(cs.fontSize) || 12;
      const isHeading = /^H[1-3]$/.test(node.tagName) || node.getAttribute("role") === "heading";
      candidates.push({
        el: node,
        score: (isHeading ? 100 : 0) + fontSize + (rect.top < 280 ? 40 : 0),
      });
    }
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].el;
  }

  function removeInlineBadge() {
    const old = document.getElementById(INLINE_BADGE_ID);
    if (old) old.remove();
    const oldTag = document.getElementById("dh-inline-tag");
    if (oldTag) oldTag.remove();
  }

  /**
   * Вставляет плашку прямо в DOM рядом с именем.
   * Она живёт в вёрстке профиля — едет вместе с именем, как его часть.
   */
  function mountInlineBadge(username, state, title) {
    ensureInlineStyle();
    const nameEl = findNameEl(username);
    if (!nameEl || !nameEl.parentNode) return false;

    // уже стоит рядом с нужным именем — только обновляем контент
    let badge = document.getElementById(INLINE_BADGE_ID);
    if (badge && badge.dataset.for === String(username).toLowerCase()) {
      // ok
    } else {
      removeInlineBadge();
      badge = document.createElement("span");
      badge.id = INLINE_BADGE_ID;
      badge.dataset.for = String(username).toLowerCase();
      badge.innerHTML =
        `<span class="dh-inline-icon"></span><span class="dh-inline-text"></span>`;
      // сразу после элемента имени
      nameEl.insertAdjacentElement("afterend", badge);
    }

    badge.className = state;
    badge.title = t("ui.badgeTitle");
    badge.querySelector(".dh-inline-icon").textContent =
      state === "yes" ? "✅" : state === "no" ? "❌" : state === "checking" ? "⏳" : "⚠️";
    badge.querySelector(".dh-inline-text").textContent = title;

    if (!badge.dataset.bound) {
      badge.dataset.bound = "1";
      badge.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (els.modal) els.modal.classList.add("open");
        if (typeof refreshMeInfo === "function") refreshMeInfo();
      });
    }

    // отдельная плашка метки (не входит в статус подписки)
    mountInlineTag(username);
    return true;
  }

  var tagRetryTimer = null;
  function mountInlineTag(username) {
    const old = document.getElementById("dh-inline-tag");
    const tag = findTagByUser(null, username);
    if (!tag || !tag.label) {
      if (old) old.remove();
      return;
    }
    const title = tag.note || t("f.tagTitle");
    const followBadge = document.getElementById(INLINE_BADGE_ID);
    const nameEl0 = findNameEl(username);
    const anchor = (followBadge && followBadge.parentNode) ? followBadge : nameEl0;
    // тег уже на месте и актуален — не пересоздаём, иначе слетает выделение текста
    if (old && old.isConnected && anchor && old.previousElementSibling === anchor &&
        old.textContent === tag.label && old.title === title) {
      return;
    }
    if (old) old.remove();

    const nameEl = nameEl0;
    if (!nameEl) {
      // имя ещё не отрисовано — пробуем снова
      if (tagRetryTimer) clearInterval(tagRetryTimer);
      var attempts = 0;
      tagRetryTimer = setInterval(() => {
        attempts++;
        const el2 = findNameEl(username);
        if (el2 || attempts > 20) {
          clearInterval(tagRetryTimer);
          tagRetryTimer = null;
          if (el2) mountInlineTag(username);
        }
      }, 500);
      return;
    }

    const el = document.createElement("span");
    el.id = "dh-inline-tag";
    el.textContent = tag.label;
    el.title = title;
    el.style.cssText =
      "display:inline-flex;align-items:center;vertical-align:middle;margin-left:8px;padding:2px 10px;" +
      "border-radius:999px;font:700 11px/1.3 Tahoma,\"Segoe UI\",sans-serif;white-space:nowrap;" +
      "background:" +
      (tag.color || "#58cc02") +
      ";color:#fff;border:1px solid rgba(0,0,0,0.12);box-shadow:0 1px 3px rgba(0,0,0,0.12);cursor:pointer;";
    el.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (els.modal) {
        els.modal.classList.add("open");
        if (typeof showTagsForm === "function") showTagsForm();
      }
    });

    // после плашки подписки, если она есть; иначе после имени
    if (followBadge && followBadge.parentNode) {
      followBadge.insertAdjacentElement("afterend", el);
    } else {
      nameEl.insertAdjacentElement("afterend", el);
    }
  }

  let lastBadge = null;

  function setBadge(state, title, sub) {
    const s = DATA.settings;
    if (!s.showBadge || !isProfilePage()) {
      removeInlineBadge();
      if (els.badge) els.badge.classList.remove("visible");
      return;
    }

    const uname = getProfileUsername();
    lastBadge = { state, title, sub, username: uname };

    const inlined = mountInlineBadge(uname, state, title);
    if (inlined) {
      // плашка в вёрстке — угловой слой скрываем
      if (els.badge) els.badge.classList.remove("visible");
      return;
    }

    // имя ещё не найдено — временный fallback в углу
    removeInlineBadge();
    if (!els.badge) return;
    els.badge.className = "dh-badge visible " + state;
    els.badgeIcon.textContent =
      state === "yes" ? "✅" : state === "no" ? "❌" : state === "checking" ? "⏳" : "⚠️";
    els.badgeText.textContent = title;
    els.badgeSub.textContent = sub || t("ui.badgeHint");
  }

  /** SPA может убрать/перерисовать шапку — вернуть плашку к имени. */
  function ensureBadge() {
    if (!DATA.settings.showBadge || !isProfilePage()) return;
    const u = getProfileUsername();
    if (!u || isOwnProfile(u)) return;

    const existing = document.getElementById(INLINE_BADGE_ID);
    const nameEl = findNameEl(u);

    if (existing && nameEl) {
      // если имя перерисовали и плашка осталась не рядом — вставляем заново
      const isNextToName =
        nameEl.nextElementSibling === existing ||
        nameEl.parentNode === existing.parentNode;
      if (!isNextToName) {
        existing.remove();
        const cached = getCached(u);
        if (cached && cached.theirId !== undefined) applyResult(u, cached);
        else if (lastBadge && lastBadge.username === u) {
          setBadge(lastBadge.state, lastBadge.title, lastBadge.sub);
        }
      }
      mountInlineTag(u);
      return;
    }

    if (existing) return; // есть плашка, имя пока не нашли — не трогаем

    const cached = getCached(u);
    if (cached && cached.theirId !== undefined) {
      applyResult(u, cached);
      return;
    }
    if (lastBadge && lastBadge.username === u) {
      setBadge(lastBadge.state, lastBadge.title, lastBadge.sub);
    }
    mountInlineTag(u);
  }

  function hideBadge() {
    removeInlineBadge();
    if (els.badge) els.badge.classList.remove("visible");
  }

  // ========== Status card ==========
  function setStatus(kind, title, sub) {
    if (!els.status) return;
    const map = {
      yes: ["✅", "dh-status-yes"],
      no: ["❌", "dh-status-no"],
      checking: ["⏳", "dh-status-checking"],
      error: ["⚠️", "dh-status-error"],
      idle: ["👤", ""],
    };
    const [icon, cls] = map[kind] || map.idle;
    els.status.className = "dh-status-line " + cls;
    els.status.innerHTML =
      `<span class="icon">${icon}</span><span class="text"></span>`;
    els.status.querySelector(".text").textContent = title;
    els.statusSub.textContent = sub || "";
  }

  function setManualStatus(kind, title, sub) {
    if (!els.manualStatus) return;
    const map = {
      yes: ["✅", "dh-status-yes"],
      no: ["❌", "dh-status-no"],
      checking: ["⏳", "dh-status-checking"],
      error: ["⚠️", "dh-status-error"],
      idle: ["👤", ""],
    };
    const [icon, cls] = map[kind] || map.idle;
    els.manualStatus.className = "dh-status-line " + cls;
    els.manualStatus.innerHTML =
      `<span class="icon">${icon}</span><span class="text"></span>`;
    els.manualStatus.querySelector(".text").textContent = title;
    els.manualSub.textContent = sub || "";
  }

  // ========== Core: check ==========
  let checking = false;

  async function runCheck(username, { manual = false } = {}) {
    if (!username) {
      showToast(t("check.needUsername"), true);
      return;
    }
    if (checking) return;
    checking = true;

    const setStatusFn = manual ? setManualStatus : setStatus;
    const setBadgeState = (state, title, sub) => {
      if (!manual) setBadge(state, title, sub);
    };

    setStatusFn("checking", t("check.checking", { u: username }), t("check.apiCall"));
    setBadgeState("checking", t("check.checkingBadge", { u: username }));

    try {
      // свой профиль — не проверяем (isOwnProfile работает и без свежего getMe: DATA.me + JWT)
      await getMe();
      if (isOwnProfile(username)) {
        hideBadge();
        setStatus(
          "idle",
          t("check.ownProfile"),
          t("check.ownProfileSub"),
        );
        showToast(t("check.ownProfile"));
        return;
      }

      // кеш НЕ используем: человек мог подписаться минуту назад,
      // а TTL кеша — до 30 минут. Плашка должна быть свежей.
      const me = await getMe();
      if (!me || !me.id) {
        throw new Error(t("check.noMe"));
      }

      const target = await resolveUser(username);
      if (!target) {
        throw new Error(t("check.notFound", { u: username }));
      }

      const followsMe = await checkFollowsMe(target.username, target.id);
      const entry = {
        followsMe,
        theirId: target.id,
        theirName: target.name,
        theirUsername: target.username,
        checkedAt: Date.now(),
      };
      setCached(username, entry);
      applyResult(username, entry, { manual });
    } catch (e) {
      console.warn("[DuoHelper] check failed", e);
      const msg = e && e.message ? e.message : t("check.errorTitle");
      setStatusFn("error", t("check.error"), msg);
      setBadgeState("error", t("check.errorTitle"), msg);
      showToast(msg, true);
    } finally {
      checking = false;
    }
  }

  function applyResult(username, entry, { manual = false } = {}) {
    const setStatusFn = manual ? setManualStatus : setStatus;
    const who = entry.theirName || entry.theirUsername || username;

    if (entry.followsMe) {
      setStatusFn(
        "yes",
        t("check.yesStatus", { who }),
        t("check.checkedAt", { u: username, time: fmtTime(entry.checkedAt) }),
      );
      if (!manual) {
        // без эмодзи в тексте — иконка ставится отдельно в .dh-inline-icon
        setBadge("yes", t("check.yesBadge"), `@${username}`);
      }
    } else {
      setStatusFn(
        "no",
        t("check.noStatus", { who }),
        t("check.checkedAt", { u: username, time: fmtTime(entry.checkedAt) }),
      );
      if (!manual) {
        setBadge("no", t("check.noBadge"), `@${username}`);
      }
    }
  }

  function fmtTime(ts) {
    if (!ts) return "—";
    try {
      return new Date(ts).toLocaleString(uiLocale(), {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "—";
    }
  }

  // ========== Me info ==========
  async function refreshMeInfo() {
    if (!els.meInfo) return;
    const myId = getMyId();
    if (!myId) {
      els.meInfo.textContent = t("me.notLoggedIn");
      return;
    }
    els.meInfo.textContent = t("me.loading");
    const me = await getMe();
    if (me && me.username) {
      els.meInfo.textContent = `@${me.username} · id ${me.id}`;
    } else {
      els.meInfo.textContent = t("me.noUsername", { id: myId });
    }
  }

  // ========== SPA watcher ==========
  let lastPath = location.pathname;

  async function onNavigate() {
    const path = location.pathname;
    if (path === lastPath) return;
    const prevPath = lastPath;
    lastPath = path;
    // профиль: статус могли изменить нативной кнопкой Duolingo — ловим и заход
    // на профиль, и возврат с него (с игнорированием паузы)
    if (isProfilePage() || (prevPath && prevPath.indexOf("/profile") !== -1)) {
      refreshLeagueSocialIfStale(true);
    }

    // смена аккаунта в SPA / после логина
    const curAcc = getMyId();
    if (curAcc && DATA._accountId !== curAcc) {
      switchAccount(curAcc);
    }

    syncTagFormFromProfile();

    if (isProfilePage()) {
      // статус подписок мог измениться в обход лиги (например, кнопкой профиля)
      refreshLeagueSocialIfStale(true);
      const u = getProfileUsername();
      els.userInput.value = u || "";
      // обновляем DATA.me перед проверкой — username мог смениться
      if (u && !isOwnProfile(u)) {
        try { await getMe(true); } catch {}
      }
      if (u && isOwnProfile(u)) {
        hideBadge();
        mountInlineTag(u);
        setStatus(
          "idle",
          t("check.ownProfile"),
          t("check.ownProfileSub"),
        );
        return;
      }
      if (DATA.settings.autoCheck) {
        runCheck(u);
      } else {
        const cached = getCached(u);
        if (cached) applyResult(u, cached);
        else {
          setStatus("idle", `@${u}`, t("check.autoOff"));
          setBadge("checking", `@${u}`, t("check.autoOffBadge"));
        }
      }
      mountInlineTag(u);
    } else {
      hideBadge();
      setStatus(
        "idle",
        t("check.openProfile"),
        t("check.openProfileSub"),
      );
    }
  }

  function hookHistory() {
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function () {
      origPush.apply(this, arguments);
      setTimeout(onNavigate, 50);
    };
    history.replaceState = function () {
      origReplace.apply(this, arguments);
      setTimeout(onNavigate, 50);
    };
    window.addEventListener("popstate", () => setTimeout(onNavigate, 50));
  }

  // ========== ПРОВЕРКА ОБНОВЛЕНИЙ ==========
  // версия из Tampermonkey — не расходится с @version в шапке
  const CURRENT_VERSION =
    (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) ||
    "2026.12.19";
  // запасная ссылка установки, если API не дал download_url
  let installUrl =
    "https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/refs/heads/master/duo-helper.user.js";

  // Источники версии. GitHub API — всегда свежий (без CDN-кеша).
  // jsDelivr @master кеширует до ~12 часов, raw CDN — тоже может быть stale.
  // Поэтому API первый; остальные — только если API недоступен.
  const UPDATE_SOURCES = [
    {
      name: "github-api",
      // всегда актуальное содержимое из git + sha коммита
      url: "https://api.github.com/repos/Vidrimers/Duolingo-helper/contents/duo-helper.user.js",
      parse: (text) => {
        try {
          const data = JSON.parse(text);
          const b64 = String(data.content || "").replace(/\n/g, "");
          const decoded = decodeURIComponent(
            atob(b64)
              .split("")
              .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
              .join(""),
          );
          const m = decoded.match(/\/\/ @version\s+([^\s]+)/);
          if (!m) return null;
          // download_url указывает на raw-файл (branch/sha) — рабочая ссылка
          // для установки. data.sha здесь — blob SHA файла, он НЕ подходит
          // для raw.githubusercontent.com (нужен commit SHA).
          if (data.download_url) {
            installUrl = String(data.download_url).split("#")[0];
          }
          return m[1];
        } catch {
          return null;
        }
      },
    },
    {
      name: "jsdelivr",
      url: "https://cdn.jsdelivr.net/gh/Vidrimers/Duolingo-helper@master/duo-helper.user.js",
      parse: (text) => {
        const m = text.match(/\/\/ @version\s+([^\s]+)/);
        return m ? m[1] : null;
      },
    },
    {
      name: "raw",
      url: "https://raw.githubusercontent.com/Vidrimers/Duolingo-helper/refs/heads/master/duo-helper.user.js",
      parse: (text) => {
        const m = text.match(/\/\/ @version\s+([^\s]+)/);
        return m ? m[1] : null;
      },
    },
  ];
  const UPDATE_CHECK_KEY = "dh_update_last_check";
  const UPDATE_CHECK_INTERVAL = 24 * 60 * 60 * 1000;

  function parseVersion(str) {
    return String(str).trim().split(".").map(Number);
  }

  function isNewer(remote, current) {
    const r = parseVersion(remote);
    const c = parseVersion(current);
    for (let i = 0; i < Math.max(r.length, c.length); i++) {
      const rv = r[i] || 0;
      const cv = c[i] || 0;
      if (rv > cv) return true;
      if (rv < cv) return false;
    }
    return false;
  }

  function showUpdateBanner(remoteVersion) {
    try {
      if (!els.updateBanner || !els.updateText || !els.updateBtn) return;
      els.updateText.textContent = t("upd.banner", { a: CURRENT_VERSION, b: remoteVersion });
      els.updateBanner.style.display = "flex";
      els.updateBtn.onclick = () => startUpdateReload();
    } catch (e) {
      console.warn("[DuoHelper] update banner error", e);
    }
  }

  /** Открывает установку в Tampermonkey и перезагружает страницу с отсчётом. */
  function startUpdateReload() {
    window.open(installUrl, "_blank");
    let left = 8;
    showToast(t("upd.installing", { n: left }));
    const tick = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(tick);
        location.reload();
        return;
      }
      showToast(t("upd.installing", { n: left }));
    }, 1000);
  }

  function gmFetch(url) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: url + (url.includes("?") ? "&" : "?") + "_=" + Date.now(),
        timeout: 8000,
        headers: { accept: "application/json,text/plain,*/*" },
        onload(resp) {
          resolve({ ok: resp.status === 200, text: resp.responseText || "" });
        },
        onerror() {
          resolve({ ok: false, text: "" });
        },
        ontimeout() {
          resolve({ ok: false, text: "" });
        },
      });
    });
  }

  /**
   * Проверка обновлений.
   * @returns {Promise<"update"|"current"|"error">}
   */
  async function checkForUpdates(force = false) {
    const lastCheck = GM_getValue(UPDATE_CHECK_KEY, 0);
    const now = Date.now();
    if (!force && now - lastCheck < UPDATE_CHECK_INTERVAL) return "skipped";

    let sawVersion = false;
    for (const source of UPDATE_SOURCES) {
      const res = await gmFetch(source.url);
      if (!res.ok) continue;
      const remoteVersion = source.parse(res.text);
      if (!remoteVersion) continue;
      sawVersion = true;

      if (isNewer(remoteVersion, CURRENT_VERSION)) {
        GM_setValue(UPDATE_CHECK_KEY, now);
        showUpdateBanner(remoteVersion);
        return "update";
      }
      // GitHub API всегда свежий — ему верим, fallback-кеш дальше не смотрим
      if (source.name === "github-api") {
        GM_setValue(UPDATE_CHECK_KEY, now);
        return "current";
      }
      // кешированный источник: мог быть stale — пробуем следующий
    }

    if (sawVersion) {
      GM_setValue(UPDATE_CHECK_KEY, now);
      return "current";
    }
    return "error";
  }

  function initUpdateCheck() {
    const verLabel = "v" + CURRENT_VERSION;
    if (els.currentVersion) els.currentVersion.textContent = verLabel;
    if (els.versionChip) els.versionChip.textContent = verLabel;
    if (els.checkUpdateBtn) {
      els.checkUpdateBtn.addEventListener("click", async () => {
        const btn = els.checkUpdateBtn;
        btn.textContent = t("upd.checking");
        btn.disabled = true;
        GM_setValue(UPDATE_CHECK_KEY, 0);
        try {
          const result = await checkForUpdates(true);
          if (result === "update") {
            showToast(t("upd.found"));
          } else if (result === "current") {
            showToast(t("upd.none"));
          } else {
            showToast(t("set.checkUpdateFail"), true);
          }
        } finally {
          btn.textContent = t("set.checkUpdate");
          btn.disabled = false;
        }
      });
    }
    // тихая проверка при старте — не чаще раза в сутки
    checkForUpdates(false);
  }

  // ========== Window drag + position ==========
  function clampWinPos(x, y) {
    const w = els.modal ? els.modal.offsetWidth || 420 : 420;
    const h = els.modal ? els.modal.offsetHeight || 300 : 300;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    };
  }

  function applyWinPos() {
    if (!els.modal) return;
    const saved = DATA.settings.winPos;
    if (saved && saved.xPct != null) {
      // проценты от размера окна браузера
      const x = Math.round((saved.xPct / 100) * window.innerWidth);
      const y = Math.round((saved.yPct / 100) * window.innerHeight);
      const pos = clampWinPos(x, y);
      els.modal.style.left = pos.x + "px";
      els.modal.style.top = pos.y + "px";
      return;
    }
    const pos = saved
      ? clampWinPos(saved.x, saved.y)
      : clampWinPos(
          window.innerWidth - 420 - 120,
          Math.round(window.innerHeight * 0.12),
        );
    els.modal.style.left = pos.x + "px";
    els.modal.style.top = pos.y + "px";
  }

  function saveWinPos() {
    if (!els.modal) return;
    const x = parseInt(els.modal.style.left, 10) || 0;
    const y = parseInt(els.modal.style.top, 10) || 0;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    DATA.settings.winPos = {
      xPct: (x / w) * 100,
      yPct: (y / h) * 100,
    };
    saveData();
  }

  function currentWindowState() {
    if (!els.modal || !els.modal.classList.contains("open")) return "closed";
    return els.modal.classList.contains("dh-min") ? "min" : "open";
  }

  function saveWindowState() {
    DATA.settings.windowState = currentWindowState();
    saveData();
  }

  function applyStartState() {
    if (!els.modal) return;
    const mode = DATA.settings.startState || "remember";
    let state = DATA.settings.windowState || "closed";
    if (mode !== "remember") state = mode;

    els.modal.classList.remove("dh-min");
    if (els.minBtn) {
      els.minBtn.textContent = "–";
      els.minBtn.title = t("ui.minimize");
    }

    if (state === "closed") {
      els.modal.classList.remove("open");
      return;
    }
    els.modal.classList.add("open");
    if (state === "min") {
      toggleMinimize();
    }
  }

  let preMinPos = null;

  function toggleMinimize() {
    if (!els.modal) return;
    const isMin = els.modal.classList.contains("dh-min");
    els.modal.classList.add("dh-anim");

    if (!isMin) {
      preMinPos = {
        x: parseInt(els.modal.style.left, 10) || els.modal.offsetLeft || 0,
        y: parseInt(els.modal.style.top, 10) || els.modal.offsetTop || 0,
        width: els.modal.offsetWidth || 420,
      };
      const fromW = preMinPos.width;
      // сброс inline-width, иначе fit-content не сработает
      els.modal.style.width = "";
      els.modal.classList.add("dh-min");
      // меряем по содержимому titlebar, без ellipsis
      let toW = els.modal.offsetWidth || 300;
      if (els.titlebar) {
        toW = Math.max(toW, els.titlebar.scrollWidth);
      }
      toW = Math.min(toW, window.innerWidth - 16);
      els.modal.style.width = fromW + "px";
      requestAnimationFrame(() => {
        els.modal.style.width = toW + "px";
        els.modal.style.left = "8px";
        els.modal.style.top = Math.max(8, window.innerHeight - 56) + "px";
      });
      if (els.minBtn) {
        els.minBtn.textContent = "▢";
        els.minBtn.title = t("ui.restore");
      }
    } else {
      const pos = preMinPos
        ? clampWinPos(preMinPos.x, preMinPos.y)
        : clampWinPos(window.innerWidth - 420 - 120, Math.round(window.innerHeight * 0.12));
      const w = (preMinPos && preMinPos.width) || 420;
      els.modal.classList.remove("dh-min");
      requestAnimationFrame(() => {
        els.modal.style.width = w + "px";
        els.modal.style.left = pos.x + "px";
        els.modal.style.top = pos.y + "px";
      });
      preMinPos = null;
      if (els.minBtn) {
        els.minBtn.textContent = "–";
        els.minBtn.title = t("ui.minimize");
      }
    }

    setTimeout(() => {
      els.modal.classList.remove("dh-anim");
      saveWinPos();
      saveWindowState();
    }, 320);
  }

  /** Анимация «втягивания» окна в FAB и закрытие. */
  function closeToFab() {
    if (!els.modal) return;
    const fab = els.fab;
    els.modal.classList.add("dh-anim");
    if (fab) {
      const mr = els.modal.getBoundingClientRect();
      const fr = fab.getBoundingClientRect();
      const dx = fr.left + fr.width / 2 - (mr.left + mr.width / 2);
      const dy = fr.top + fr.height / 2 - (mr.top + mr.height / 2);
      els.modal.style.transformOrigin = "center center";
      els.modal.style.transform = `translate(${dx}px, ${dy}px) scale(0.08)`;
      els.modal.style.opacity = "0";
    } else {
      els.modal.style.opacity = "0";
      els.modal.style.transform = "scale(0.9)";
    }
    setTimeout(() => {
      els.modal.classList.remove("open", "dh-min");
      els.modal.classList.remove("dh-anim");
      els.modal.style.transform = "";
      els.modal.style.opacity = "";
      els.modal.style.width = "";
      preMinPos = null;
      if (els.minBtn) {
        els.minBtn.textContent = "–";
        els.minBtn.title = t("ui.minimize");
      }
      saveWindowState();
    }, 300);
  }

  function initDrag() {
    const bar = els.titlebar;
    const modal = els.modal;
    if (!bar || !modal) return;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    const onMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      const p = clampWinPos(origX + (e.clientX - startX), origY + (e.clientY - startY));
      modal.style.left = p.x + "px";
      modal.style.top = p.y + "px";
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      saveWinPos();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    bar.addEventListener("pointerdown", (e) => {
      // не тащить по кнопкам окна
      if (e.target.closest(".dh-win-btn")) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      origX = parseInt(modal.style.left, 10) || modal.offsetLeft || 0;
      origY = parseInt(modal.style.top, 10) || modal.offsetTop || 0;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  function clampFabPos(x, y) {
    const w = els.fab ? els.fab.offsetWidth || 34 : 34;
    const h = els.fab ? els.fab.offsetHeight || 24 : 24;
    return {
      x: Math.min(Math.max(4, x), window.innerWidth - w - 4),
      y: Math.min(Math.max(4, y), window.innerHeight - h - 4),
    };
  }

  // Якорь FAB в DOM страницы: для магнитной стыковки с FAB другого скрипта.
  // Свой FAB живёт в Shadow DOM и другому скрипту не виден — зеркалим позицию
  // в обычный элемент страницы (прозрачный, без перехвата кликов).
  let fabAnchor = null;
  function syncFabAnchor() {
    if (!fabAnchor || !els.fab) return;
    const r = els.fab.getBoundingClientRect();
    fabAnchor.style.left = r.left + "px";
    fabAnchor.style.top = r.top + "px";
    fabAnchor.style.width = r.width + "px";
    fabAnchor.style.height = r.height + "px";
  }
  function ensureFabAnchor(fabEl) {
    const old = document.querySelector(".dh-fab-anchor");
    if (old) old.remove();
    fabAnchor = document.createElement("div");
    fabAnchor.className = "dh-fab-anchor";
    fabAnchor.setAttribute("aria-hidden", "true");
    fabAnchor.style.cssText =
      "position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;opacity:0;z-index:-1;";
    document.documentElement.appendChild(fabAnchor);
    if (fabEl) {
      const r = fabEl.getBoundingClientRect();
      fabAnchor.style.left = r.left + "px";
      fabAnchor.style.top = r.top + "px";
      fabAnchor.style.width = r.width + "px";
      fabAnchor.style.height = r.height + "px";
    }
  }
  // Магнитная стыковка: вертикаль и горизонталь. Чужой FAB виден через его
  // якорь в DOM страницы; притягиваем только к нему. Отстыковка — увести в сторону.
  function snapFabToOther(p) {
    const other = document.querySelector(".vm-fab-anchor");
    if (!other) return p;
    const o = other.getBoundingClientRect();
    if (o.width < 4 || o.height < 4) return p;
    const w = (els.fab && els.fab.offsetWidth) || 40;
    const h = (els.fab && els.fab.offsetHeight) || 28;
    const gap = 8;
    const radius = 36;
    const cands = [
      { x: o.right + gap, y: o.top + (o.height - h) / 2 },           // справа
      { x: o.left - gap - w, y: o.top + (o.height - h) / 2 },        // слева
      { x: o.left + (o.width - w) / 2, y: o.bottom + gap },          // снизу
      { x: o.left + (o.width - w) / 2, y: o.top - gap - h },         // сверху
    ];
    let best = null;
    let bestD = Infinity;
    for (const c of cands) {
      const cc = clampFabPos(c.x, c.y);
      const d = (cc.x - p.x) * (cc.x - p.x) + (cc.y - p.y) * (cc.y - p.y);
      if (d < bestD) { bestD = d; best = cc; }
    }
    if (best && bestD <= radius * radius) return best;
    return p;
  }

  function applyFabPos() {
    if (!els.fab) return;
    const saved = DATA.settings.fabPos;
    if (!saved) {
      els.fab.style.left = "24px";
      els.fab.style.top = "auto";
      els.fab.style.bottom = "24px";
      syncFabAnchor();
      return;
    }
    let x, y;
    if (saved.xPct != null) {
      x = Math.round((saved.xPct / 100) * window.innerWidth);
      y = Math.round((saved.yPct / 100) * window.innerHeight);
    } else {
      x = saved.x;
      y = saved.y;
    }
    const p = clampFabPos(x, y);
    els.fab.style.left = p.x + "px";
    els.fab.style.top = p.y + "px";
    els.fab.style.bottom = "auto";
    syncFabAnchor();
  }

  function saveFabPos() {
    if (!els.fab) return;
    const x = parseInt(els.fab.style.left, 10) || 0;
    const y = parseInt(els.fab.style.top, 10) || 0;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    DATA.settings.fabPos = {
      xPct: (x / w) * 100,
      yPct: (y / h) * 100,
    };
    saveData();
  }

  function initFabDrag() {
    const fab = els.fab;
    if (!fab) return;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origX = 0;
    let origY = 0;

    const onMove = (e) => {
      if (!dragging) return;
      e.preventDefault();
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      let p = clampFabPos(origX + dx, origY + dy);
      p = snapFabToOther(p);
      fab.style.left = p.x + "px";
      fab.style.top = p.y + "px";
      fab.style.bottom = "auto";
      syncFabAnchor();
    };

    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      if (moved) saveFabPos();
      syncFabAnchor();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    fab.addEventListener("pointerdown", (e) => {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      origX = parseInt(fab.style.left, 10) || fab.offsetLeft || 24;
      origY =
        fab.style.top !== "auto" && fab.style.top
          ? parseInt(fab.style.top, 10) || 24
          : window.innerHeight - (fab.offsetHeight || 24) - 24;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    fab.addEventListener("click", (e) => {
      // если тащили — клик не открывает
      if (moved) {
        e.preventDefault();
        e.stopPropagation();
        moved = false;
      }
    }, true);
  }

  // ========== Экспорт (модалка) ==========
  /** Собирает аккаунты в формате v2 (общий для файла и облачного бэкапа). */
  function buildExportAccounts(ids, includeJwt) {
    const accounts = (DATA._store && DATA._store.accounts) || {};
    const out = [];
    for (const id of ids) {
      const a = accounts[id] || {};
      const entry = {
        id,
        username: (a.me && a.me.username) || a.username || "",
        displayName: (a.me && a.me.name) || (a.me && a.me.displayName) || "",
        label: a.label || "",
        updatedAt: a.updatedAt || 0,
        data: {
          settings: a.settings || {},
          followCache: a.followCache || {},
          me: a.me || null,
          actionLog: a.actionLog || [],
          excludeList: a.excludeList || [],
          blockList: a.blockList || [],
          friendSnapshots: a.friendSnapshots || [],
          friendChanges: a.friendChanges || [],
          friendChangesUnread: a.friendChangesUnread || 0,
          userTags: a.userTags || {},
          stats: a.stats || { xpLog: [], leagueLog: [], lastSnapshot: null },
          privacySnapshot: a.privacySnapshot || {},
        },
      };
      if (includeJwt && a.jwt) entry.jwt = a.jwt;
      out.push(entry);
    }
    return out;
  }

  function showExportModal() {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    const store = DATA._store || { accounts: {} };
    const accounts = store.accounts || {};
    const accIds = Object.keys(accounts).filter((k) => k !== "anon");
    const curId = DATA._accountId || currentAccountId();

    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:420px">
        <div class="dh-confirm-title">${t("data.exportTitle")}</div>
        <div class="dh-confirm-body" style="max-height:55vh;overflow-y:auto;line-height:1.5">
          <div style="margin-bottom:10px"><strong>${t("data.accounts")}</strong></div>
          <div id="dh-exp-accounts" style="margin-bottom:12px;display:flex;flex-direction:column;gap:4px">
            ${accIds.map((id) => {
              const a = accounts[id];
              const name = (a.me && a.me.username) || a.username || id;
              const me = id === curId ? t("data.current") : "";
              return `<label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px">
                <input type="checkbox" data-exp-acc="${id}" checked style="margin:0" />
                ${name} (${id})${me}
              </label>`;
            }).join("")}
          </div>
          <div style="margin-bottom:10px;font-size:11px;color:#888">
            ${t("data.fieldsLine")}
          </div>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;margin-bottom:6px">
            <input type="checkbox" id="dh-exp-jwt" checked style="margin:0" />
            ${t("data.includeJwt")}
          </label>
          <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;margin-bottom:10px">
            <input type="checkbox" id="dh-exp-encrypt" checked style="margin:0" />
            ${t("data.encrypt")}
          </label>
          <div id="dh-exp-pass-fields">
            <div class="dh-setting-row" style="border-bottom:none;padding:3px 0">
              <div class="dh-setting-label">${t("data.password")}</div>
              <input class="dh-input" id="dh-exp-pass" type="password" style="width:160px" />
            </div>
            <div class="dh-setting-row" style="border-bottom:none;padding:3px 0">
              <div class="dh-setting-label">${t("data.repeat")}</div>
              <input class="dh-input" id="dh-exp-pass2" type="password" style="width:160px" />
            </div>
          </div>
          <div id="dh-exp-warn" style="display:none;font-size:11px;color:#c0392b;margin-top:6px">
            ${t("data.jwtWarning")}
          </div>
        </div>
        <div class="dh-confirm-actions">
          <button class="dh-btn" data-exp="cancel">${t("ui.cancel")}</button>
          <button class="dh-btn dh-btn-primary" data-exp="download">${t("data.download")}</button>
        </div>
      </div>`;
    shadow.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-exp="cancel"]').addEventListener("click", close);

    // показ/скрытие полей пароля и предупреждения
    const jwtCb = overlay.querySelector("#dh-exp-jwt");
    const encCb = overlay.querySelector("#dh-exp-encrypt");
    const passFields = overlay.querySelector("#dh-exp-pass-fields");
    const warn = overlay.querySelector("#dh-exp-warn");
    const syncVis = () => {
      const withJwt = jwtCb.checked;
      const enc = encCb.checked;
      passFields.style.display = withJwt && enc ? "" : "none";
      warn.style.display = withJwt && !enc ? "" : "none";
    };
    jwtCb.addEventListener("change", syncVis);
    encCb.addEventListener("change", syncVis);
    syncVis();

    overlay.querySelector('[data-exp="download"]').addEventListener("click", async () => {
      const includeJwt = jwtCb.checked;
      const doEncrypt = encCb.checked;
      let password = "";

      if (includeJwt && doEncrypt) {
        password = (overlay.querySelector("#dh-exp-pass") || {}).value || "";
        const pass2 = (overlay.querySelector("#dh-exp-pass2") || {}).value || "";
        if (!password || password !== pass2) {
          showToast(t("data.pwMismatch"), true);
          return;
        }
      }

      const selected = [];
      overlay.querySelectorAll("[data-exp-acc]").forEach((cb) => {
        if (cb.checked) selected.push(cb.dataset.expAcc);
      });
      if (!selected.length) {
        showToast(t("data.pickAccount"), true);
        return;
      }

      const outAccounts = buildExportAccounts(selected, includeJwt);
      if (includeJwt && doEncrypt) {
        for (const entry of outAccounts) {
          if (entry.jwt) {
            entry.jwt_encrypted = await encryptJWT(entry.jwt, password);
            delete entry.jwt;
          }
        }
      }

      const payload = {
        type: "duolingo-helper-accounts",
        version: 2,
        exportedAt: new Date().toISOString(),
        encrypted: includeJwt && doEncrypt,
        accounts: outAccounts,
      };

      const fname = `duolingo-helper-accounts-${new Date().toISOString().slice(0, 10)}.json`;
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const aEl = document.createElement("a");
      aEl.href = URL.createObjectURL(blob);
      aEl.download = fname;
      aEl.click();
      setTimeout(() => URL.revokeObjectURL(aEl.href), 1000);
      close();
      showToast(t("data.exported", { n: outAccounts.length }));
    });
  }

  // ========== Events ==========
  function bindEvents() {
    // колесо внутри окна не должно прокручивать страницу Duolingo
    if (els.modal) {
      els.modal.addEventListener(
        "wheel",
        (e) => {
          e.stopPropagation();
        },
        { passive: true },
      );
    }
    if (els.fab) {
      els.fab.addEventListener("click", () => {
        if (els.modal.classList.contains("dh-min")) {
          toggleMinimize();
          els.modal.classList.add("open");
        } else {
          els.modal.classList.toggle("open");
        }
        if (els.modal.classList.contains("open")) {
          refreshMeInfo();
          const u = getProfileUsername() || els.userInput.value;
          if (u && !els.userInput.value) els.userInput.value = u;
        }
        saveWindowState();
      });
    }

    els.badge.addEventListener("click", () => {
      if (els.modal.classList.contains("dh-min")) toggleMinimize();
      els.modal.classList.add("open");
      refreshMeInfo();
      saveWindowState();
    });

    els.closeBtn.addEventListener("click", () => closeToFab());
    els.minBtn.addEventListener("click", () => toggleMinimize());

    if (els.resetPosBtn) {
      els.resetPosBtn.addEventListener("click", () => {
        DATA.settings.winPos = null;
        saveData();
        applyWinPos();
        showToast(t("set.posReset"));
      });
    }

    if (els.aboutBtn) {
      els.aboutBtn.addEventListener("click", () => showAbout());
    }
    if (els.bugBtn) {
      els.bugBtn.addEventListener("click", () => openBugReport());
    }

    els.tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const name = tab.dataset.tab;
        els.tabs.forEach((t) => t.classList.toggle("active", t === tab));
        els.tabContents.forEach((c) =>
          c.classList.toggle("active", c.dataset.tab === name),
        );
        if (name === "friends") {
          // автозагрузка при открытии вкладки
          if (!friendsCache) {
            loadFriends();
          } else {
            renderFriends();
          }
        }
      });
    });

    els.checkBtn.addEventListener("click", () => {
      const u = (els.userInput.value || "").trim().replace(/^@/, "");
      if (!u) {
        showToast(t("check.needUsername"), true);
        return;
      }
      els.manualCard.style.display = "block";
      runCheck(u, { manual: true });
    });

    els.userInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") els.checkBtn.click();
    });

    els.recheckBtn.addEventListener("click", () => {
      const u = (
        getProfileUsername() ||
        els.userInput.value ||
        ""
      )
        .trim()
        .replace(/^@/, "");
      if (!u) {
        showToast(t("check.noUsername"), true);
        return;
      }
      // сброс кеша по этому юзеру
      delete DATA.followCache[u.toLowerCase()];
      saveData();
      els.manualCard.style.display = "none";
      runCheck(u);
    });

    els.copyBtn.addEventListener("click", () => {
      const u = (
        getProfileUsername() ||
        els.userInput.value ||
        ""
      )
        .trim()
        .replace(/^@/, "");
      if (u && isOwnProfile(u)) {
        showToast(t("check.ownProfile"));
        return;
      }
      const entry = u ? DATA.followCache[u.toLowerCase()] : null;
      const text = entry
        ? t("check.copyText", {
            u,
            status: entry.followsMe ? t("check.copyYes") : t("check.copyNo"),
            time: fmtTime(entry.checkedAt),
          })
        : t("check.noData");
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(t("check.copied")))
        .catch(() => showToast(t("check.copyFailed"), true));
    });

    // settings
    syncSwitches();
    try { captureJWT(); } catch {}
    renderAccounts();
    try { loadPrivacyStatus(); } catch {}
    setTimeout(() => { try { loadPrivacyStatus(); } catch {} }, 3000);

    els.setAuto.addEventListener("click", () => {
      DATA.settings.autoCheck = !DATA.settings.autoCheck;
      saveData();
      syncSwitches();
      showToast(DATA.settings.autoCheck ? t("tg.autoOn") : t("tg.autoOff"));
    });

    els.setBadge.addEventListener("click", () => {
      DATA.settings.showBadge = !DATA.settings.showBadge;
      saveData();
      syncSwitches();
      if (!DATA.settings.showBadge) hideBadge();
      else onNavigate();
      showToast(DATA.settings.showBadge ? t("tg.badgeOn") : t("tg.badgeOff"));
    });

    if (els.setShowAds) {
      els.setShowAds.addEventListener("click", async () => {
        const wantOn = DATA.settings.showAds === false; // клик = переключить
        if (!wantOn) {
          // выключить рекламу — только с донатом (как облако/темы)
          const ok = await hasProjectSupport();
          if (!ok) {
            showSupportPaywall(t("ads.hideNeedSupportText"));
            return;
          }
          DATA.settings.showAds = false;
          hideAdBar();
          showToast(t("ads.turnedOff"));
        } else {
          DATA.settings.showAds = true;
          showToast(t("ads.turnedOn"));
          try { maybeShowAd(); } catch {}
        }
        saveData();
        syncSwitches();
      });
    }

    if (els.setStart) {
      els.setStart.addEventListener("click", (e) => {
        e.stopPropagation();
        els.setStart.classList.toggle("open");
      });
      if (els.setStartOpts && els.setStartOpts.length) {
        els.setStartOpts.forEach((opt) => {
          opt.addEventListener("click", (e) => {
            e.stopPropagation();
            DATA.settings.startState = opt.dataset.start || "remember";
            saveData();
            syncSwitches();
            els.setStart.classList.remove("open");
            showToast(t("set.startStateToast", { v: startLabels[DATA.settings.startState] }));
          });
        });
      }
      document.addEventListener("click", () => {
        if (els.setStart) els.setStart.classList.remove("open");
      });
    }

    if (els.setTheme) {
      els.setTheme.addEventListener("click", (e) => {
        e.stopPropagation();
        els.setTheme.classList.toggle("open");
        // обновляем 🔒 — могли оплатить после прошлой проверки
        if (els.setTheme.classList.contains("open")) syncThemeLocks().catch(() => {});
      });
      if (els.setThemeOpts && els.setThemeOpts.length) {
        els.setThemeOpts.forEach((opt) => {
          opt.addEventListener("click", async (e) => {
            e.stopPropagation();
            // премиум-темы — после доната (тот же, что гасит рекламу)
            if (opt.dataset.premium === "1") {
              const ok = await hasProjectSupport();
              if (!ok) {
                els.setTheme.classList.remove("open");
                showSupportPaywall(t("theme.needSupportText"));
                return;
              }
            }
            DATA.settings.theme = opt.dataset.theme || "win95";
            saveData();
            applyTheme();
            els.setTheme.classList.remove("open");
          });
        });
      }
      document.addEventListener("click", () => {
        if (els.setTheme) els.setTheme.classList.remove("open");
      });
    }

    if (els.setLang) {
      els.setLang.addEventListener("click", (e) => {
        e.stopPropagation();
        els.setLang.classList.toggle("open");
      });
      if (els.setLangOpts && els.setLangOpts.length) {
        els.setLangOpts.forEach((opt) => {
          opt.addEventListener("click", (e) => {
            e.stopPropagation();
            DATA.settings.lang = opt.dataset.lang || "ru";
            saveData();
            // тут же отдаём язык боту — иначе TG ждёт до следующего sync-stats
            try { collectStats(); } catch {}
            // строки вшиты в шаблон на момент createUI — пересобираем панель целиком,
            // сохраняя состояние окна (открыто/свёрнуто), иначе оно создаётся закрытым
            try {
              const wasState = currentWindowState();
              const host = document.getElementById(HOST_ID);
              if (host) host.remove();
              createUI();
              if (wasState !== "closed" && els.modal) {
                els.modal.classList.add("open");
                if (wasState === "min") toggleMinimize();
              }
              lastPath = ""; // форс повторной отрисовки статуса
              onNavigate();
            } catch {}
            showToast(t("lang.changed"));
          });
        });
      }
      document.addEventListener("click", () => {
        if (els.setLang) els.setLang.classList.remove("open");
      });
    }

    if (els.setHearts) {
      els.setHearts.addEventListener("click", () => {
        DATA.settings.protectHearts = !DATA.settings.protectHearts;
        saveData();
        syncHeartsFlag();
        showToast(
          DATA.settings.protectHearts
            ? t("heart.on")
            : t("heart.off"),
        );
      });
    }

    if (els.setShort) {
      els.setShort.addEventListener("click", () => {
        DATA.settings.lessonShortener = !DATA.settings.lessonShortener;
        saveData();
        syncLessonFlags();
        showToast(
          DATA.settings.lessonShortener
            ? t("lesson.on")
            : t("lesson.off"),
        );
      });
    }
    if (els.setSolver) {
      els.setSolver.addEventListener("click", () => {
        DATA.settings.autoSolver = !DATA.settings.autoSolver;
        saveData();
        syncLessonFlags();
        showToast(
          DATA.settings.autoSolver
            ? t("lesson.solverOn")
            : t("lesson.solverOff"),
        );
      });
    }
    if (els.setStories) {
      els.setStories.addEventListener("click", () => {
        DATA.settings.storiesShortener = !DATA.settings.storiesShortener;
        saveData();
        syncLessonFlags();
        showToast(
          DATA.settings.storiesShortener
            ? t("lesson.storiesOn")
            : t("lesson.storiesOff"),
        );
      });
    }
    if (els.setFreeSuper) {
      els.setFreeSuper.addEventListener("click", () => {
        DATA.settings.freeSuper = !DATA.settings.freeSuper;
        saveData();
        syncPageFlags();
        if (els.setFreeSuper) els.setFreeSuper.classList.toggle("on", DATA.settings.freeSuper);
        showToast(
          DATA.settings.freeSuper
            ? t("tg.freeMaxOn")
            : t("tg.freeMaxOff"),
        );
      });
    }
    if (els.solveNow) {
      els.solveNow.addEventListener("click", () => solveNow());
    }
    if (els.apStart) {
      els.apStart.addEventListener("click", () => {
        const n = Math.max(1, Math.min(999, parseInt(els.apCount.value, 10) || 10));
        els.apCount.value = n;
        startAutoPractice(n);
      });
    }
    if (els.apStop) {
      els.apStop.addEventListener("click", () => stopAutoPractice(false));
    }

    // аккордеон: один открыт
    if (els.accs && els.accs.length) {
      els.accs.forEach((acc) => {
        const head = acc.querySelector(".dh-acc-head");
        if (!head) return;
        head.addEventListener("click", () => {
          const isOpen = acc.classList.contains("open");
          els.accs.forEach((a) => a.classList.remove("open"));
          if (!isOpen) acc.classList.add("open");
          if (!isOpen && acc.querySelector("#dh-lb-list")) {
            // «Лига» открыта — подтягиваем статусы подписок
            try { refreshLeagueSocial().then(() => { if (lastLbData && els.lbList && els.lbList.children.length) renderLeaderboard(lastLbData); }); } catch {}
          }
        });
      });
    }

    if (els.setXpBoost) {
      els.setXpBoost.addEventListener("click", () => {
        DATA.settings.fakeXpBoost = !DATA.settings.fakeXpBoost;
        saveData();
        syncXpBoostFlag();
        showToast(
          DATA.settings.fakeXpBoost
            ? t("tg.xpBoostOn")
            : t("tg.xpBoostOff"),
        );
      });
    }
    if (els.xpBoost15) {
      els.xpBoost15.addEventListener("click", () => {
        DATA.settings.xpBoostMins = 15;
        DATA.settings.fakeXpBoost = true;
        saveData();
        syncXpBoostFlag();
        showToast(t("tg.xpBoost15"));
      });
    }
    if (els.xpBoost60) {
      els.xpBoost60.addEventListener("click", () => {
        DATA.settings.xpBoostMins = 60;
        DATA.settings.fakeXpBoost = true;
        saveData();
        syncXpBoostFlag();
        showToast(t("tg.xpBoost60"));
      });
    }
    if (els.xpToggle) {
      els.xpToggle.addEventListener("click", () => {
        if (xpRunning) stopXpFarm();
        else farmXp("stories");
      });
    }
    if (els.setStreakSaver) {
      els.setStreakSaver.addEventListener("click", () => {
        if (streakSaverLocked) { showToast(t("set.needTg"), true); return; }
        DATA.settings.streakSaver = !DATA.settings.streakSaver;
        pendingStreakSaverPush = true;
        streakSaverLocalTs = Date.now();
        saveData();
        els.setStreakSaver.classList.toggle("on", !!DATA.settings.streakSaver);
        showToast(
          DATA.settings.streakSaver
            ? t("tool.streakSaverOn")
            : t("tool.streakSaverOff"),
        );
        try { collectStats(); } catch {}
      });
    }

    if (els.questDaily) {
      els.questDaily.addEventListener("click", () => runDailyQuests());
    }
    if (els.setAutoDaily) {
      els.setAutoDaily.addEventListener("click", () => {
        if (streakSaverLocked) { showToast(t("set.needTg"), true); return; }
        DATA.settings.autoDailyQuest = !DATA.settings.autoDailyQuest;
        pendingAutoDailyPush = true;
        saveData();
        els.setAutoDaily.classList.toggle("on", !!DATA.settings.autoDailyQuest);
        showToast(
          DATA.settings.autoDailyQuest
            ? t("tool.autoDailyQuestOn")
            : t("tool.autoDailyQuestOff"),
        );
        try { collectStats(); } catch {}
      });
    }
    if (els.questLoad) {
      els.questLoad.addEventListener("click", () => loadMonthlyQuests());
    }
    if (els.questClaimAll) {
      els.questClaimAll.addEventListener("click", () => claimAllMonthly());
    }

    if (els.gemsOnce) {
      els.gemsOnce.addEventListener("click", () => claimGemsOnce());
    }
    if (els.gemsFarm) {
      els.gemsFarm.addEventListener("click", () => farmGems());
    }
    if (els.gemsFarmFast) {
      els.gemsFarmFast.addEventListener("click", () => farmGemsFast());
    }
    if (els.gemsStop) {
      els.gemsStop.addEventListener("click", () => stopGemsFarm());
    }

    if (els.streakRun) {
      els.streakRun.addEventListener("click", () => runStreakFarm());
    }
    if (els.streakStop) {
      els.streakStop.addEventListener("click", () => stopStreakFarm());
    }

    if (els.lbLoad) {
      els.lbLoad.addEventListener("click", () => loadLeague());
    }
    if (els.lbAddAll) {
      els.lbAddAll.addEventListener("click", () => onLeagueMass());
    }
    if (els.lbJoin) {
      els.lbJoin.addEventListener("click", () => joinLeague());
    }
    if (els.lbFarm) {
      els.lbFarm.addEventListener("click", () => farmLeague());
    }
    if (els.lbStop) {
      els.lbStop.addEventListener("click", () => stopLeagueFarm());
    }

    if (els.friendsLoad) {
      els.friendsLoad.addEventListener("click", () => loadFriends());
    }
    if (els.friendsSearch) {
      els.friendsSearch.addEventListener("input", () => renderFriends());
    }
    if (els.friendFilters && els.friendFilters.length) {
      els.friendFilters.forEach((b) => {
        b.addEventListener("click", () => {
          friendFilter = b.dataset.friendFilter || "all";
          els.friendFilters.forEach((x) =>
            x.classList.toggle("active", x === b),
          );
          renderFriends();
        });
      });
    }

    // кастомный селект сортировки «Активность»
    if (els.activitySort && els.activitySortOpts) {
      const sortLabels = {
        xp_desc: t("friends.sortXpDesc"),
        xp_asc: t("friends.sortXpAsc"),
        streak_desc: t("friends.sortStreakDesc"),
        streak_asc: t("friends.sortStreakAsc"),
        name_asc: t("friends.sortNameAsc"),
        name_desc: t("friends.sortNameDesc"),
      };
      if (els.activitySortText) {
        els.activitySortText.textContent =
          sortLabels[DATA.settings.activitySort] || t("friends.sortXpDesc");
      }
      els.activitySort.addEventListener("click", (e) => {
        if (els.activitySort.dataset.ready !== "1") return;
        e.stopPropagation();
        els.activitySort.classList.toggle("open");
      });
      els.activitySortOpts.forEach((opt) => {
        opt.addEventListener("click", (e) => {
          e.stopPropagation();
          const mode = opt.dataset.sort || "xp_desc";
          DATA.settings.activitySort = mode;
          saveData();
          if (els.activitySortText) {
            els.activitySortText.textContent = sortLabels[mode] || mode;
          }
          els.activitySort.classList.remove("open");
          if (friendFilter === "activity") renderFriends();
        });
      });
      document.addEventListener("click", () => {
        if (els.activitySort) els.activitySort.classList.remove("open");
      });
    }

    if (els.unfollowAll) {
      els.unfollowAll.addEventListener("click", () => massUnfollowNonFollowers());
    }
    if (els.unfollowAnyone) {
      els.unfollowAnyone.addEventListener("click", () => massUnfollowAnyone());
    }
    if (els.unfollowInactive) {
      els.unfollowInactive.addEventListener("click", () => massUnfollowInactive());
    }
    if (els.blockInactive) {
      els.blockInactive.addEventListener("click", () => massBlockInactive());
    }
    if (els.excludeOpen) {
      els.excludeOpen.addEventListener("click", () => showExcludeView());
    }
    if (els.blocksOpen) {
      els.blocksOpen.addEventListener("click", () => showBlocksView());
    }
    if (els.tagsOpen) {
      els.tagsOpen.addEventListener("click", () => showTagsListOnly());
    }
    if (els.tagsBack) {
      els.tagsBack.addEventListener("click", () => showTagsForm());
    }
    if (els.tagSave) {
      els.tagSave.addEventListener("click", () => saveTagFromForm());
    }
    // палитра цветов метки
    const palette = shadow && shadow.querySelector("#dh-tag-palette");
    if (palette) {
      palette.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-color]");
        if (!btn) return;
        const color = btn.dataset.color;
        if (els.tagColor) els.tagColor.value = color;
        palette.querySelectorAll(".dh-swatch").forEach((s) => {
          const isActive = s === btn;
          s.classList.toggle("active", isActive);
          s.style.boxShadow = isActive
            ? `0 0 0 1.5px ${color}`
            : "0 0 0 1.5px transparent";
        });
      });
    }
    if (els.historyOpen) {
      els.historyOpen.addEventListener("click", () => showHistoryView());
    }
    if (els.changesOpen) {
      els.changesOpen.addEventListener("click", () => showChangesView());
    }
    if (els.historyBack) {
      els.historyBack.addEventListener("click", () => showFriendsView());
    }

    // числовые настройки: пишем и на input, и на change (иначе теряется при F5)
    const bindNumSetting = (el, apply) => {
      if (!el) return;
      const commit = () => {
        apply(el);
        saveData();
      };
      el.addEventListener("change", commit);
      el.addEventListener("input", commit);
    };
    bindNumSetting(els.setCache, (el) => {
      const v = Math.max(1, Math.min(1440, parseInt(el.value, 10) || 30));
      DATA.settings.cacheMinutes = v;
      el.value = v;
    });
    bindNumSetting(els.setDelay, (el) => {
      const v = Math.max(0, Math.min(5000, parseInt(el.value, 10) || 0));
      DATA.settings.requestDelay = v;
      el.value = v;
    });
    bindNumSetting(els.setInactive, (el) => {
      const v = Math.max(1, Math.min(365, parseInt(el.value, 10) || 7));
      DATA.settings.inactiveDays = v;
      el.value = v;
      if (typeof renderFriends === "function") renderFriends();
    });
    bindNumSetting(els.setNotify, (el) => {
      const v = Math.max(1, Math.min(30, parseInt(el.value, 10) || 5));
      DATA.settings.notifyHideSec = v;
      el.value = v;
    });
    bindNumSetting(els.setLbGap, (el) => {
      const v = Math.max(1, Math.min(60, parseInt(el.value, 10) || 2));
      DATA.settings.lbGapRefresh = v;
      el.value = v;
    });
    if (els.scanActivity) {
      els.scanActivity.addEventListener("click", () => scanFriendActivity());
    }
    if (els.scanStop) {
      els.scanStop.addEventListener("click", () => stopActivityScan());
    }

    els.clearCache.addEventListener("click", () => {
      DATA.followCache = {};
      saveData();
      showToast(t("set.cacheCleared"));
    });

    els.refreshPage.addEventListener("click", () => location.reload());

    els.exportBtn.addEventListener("click", () => showExportModal());
  if (els.cloudSave) els.cloudSave.addEventListener("click", () => cloudSave());
  if (els.cloudLoad) els.cloudLoad.addEventListener("click", () => cloudLoad());
  if (els.cloudDelete) els.cloudDelete.addEventListener("click", () => cloudDelete());
    if (els.licenseLink) {
      els.licenseLink.addEventListener("click", (e) => {
        e.preventDefault();
        showLicense();
      });
    }
    if (els.donateLink) {
      els.donateLink.addEventListener("click", (e) => {
        e.preventDefault();
        showDonateModal();
      });
    }

    // вложенные секции: Статистика / Дашборд / Аккаунты / Приватность
    // один открытый, плавное открытие через grid-template-rows
    const subToggles = [
      { btn: els.statsToggle, body: els.statsBody, onOpen: () => { try { renderStats(); collectStats(); } catch {} } },
      { btn: els.dashToggle, body: els.dashBody },
      { btn: els.accToggle, body: els.accListWrap },
      { btn: els.privacyToggle, body: els.privacyBody, onOpen: () => { try { loadPrivacyStatus(); } catch {} } },
    ];
    for (const item of subToggles) {
      if (!item.btn || !item.body) continue;
      item.btn.addEventListener("click", () => {
        const wasOpen = item.body.classList.contains("open");
        // закрываем все
        for (const s of subToggles) {
          if (s.body) s.body.classList.remove("open");
          if (s.btn) { const a = s.btn.querySelector(".dh-sub-arrow"); if (a) a.textContent = "▸"; }
        }
        // открываем эту, если была закрыта
        if (!wasOpen) {
          item.body.classList.add("open");
          const arrow = item.btn.querySelector(".dh-sub-arrow");
          if (arrow) arrow.textContent = "▾";
          if (item.onOpen) item.onOpen();
        }
      });
    }

    // ===== Import =====
    if (els.importBtn && els.importFile) {
      els.importBtn.addEventListener("click", () => els.importFile.click());
      els.importFile.addEventListener("change", () => {
        const file = els.importFile.files && els.importFile.files[0];
        els.importFile.value = "";
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          try {
            const parsed = JSON.parse(String(reader.result || ""));
            if (!parsed || typeof parsed !== "object") throw new Error("bad format");

            // === формат v2: мультиаккаунт ===
            if (parsed.type === "duolingo-helper-accounts" && Array.isArray(parsed.accounts)) {
              await importAccountsV2(parsed);
              return;
            }

            // === формат v1 / плоский: один аккаунт ===
            let incoming = null;
            let fileAccId = null;
            let fileAccName = "";
            if (parsed.data && typeof parsed.data === "object") {
              incoming = parsed.data;
              fileAccId = parsed.accountId != null ? String(parsed.accountId) : null;
              fileAccName = parsed.accountName || "";
            } else {
              incoming = parsed;
            }

            const curId = currentAccountId();
            if (fileAccId && fileAccId !== curId) {
              const okGo = await showConfirm(
                t("data.foreignFile", { name: fileAccName || "?", id: fileAccId, cur: curId }),
                t("data.importTitle"),
              );
              if (!okGo) { showToast(t("data.importCancelled")); return; }
            }

            if (incoming.settings && typeof incoming.settings === "object") {
              DATA.settings = { ...DATA.settings, ...incoming.settings };
            }
            if (incoming.followCache && typeof incoming.followCache === "object") DATA.followCache = incoming.followCache;
            if (incoming.me && typeof incoming.me === "object") DATA.me = incoming.me;
            if (Array.isArray(incoming.actionLog)) DATA.actionLog = incoming.actionLog;
            if (Array.isArray(incoming.excludeList)) DATA.excludeList = incoming.excludeList;
            if (Array.isArray(incoming.blockList)) DATA.blockList = incoming.blockList;
            if (Array.isArray(incoming.friendSnapshots)) DATA.friendSnapshots = incoming.friendSnapshots;
            if (Array.isArray(incoming.friendChanges)) DATA.friendChanges = incoming.friendChanges;
            if (incoming.friendChangesUnread != null) DATA.friendChangesUnread = Number(incoming.friendChangesUnread) || 0;
            if (incoming.userTags && typeof incoming.userTags === "object") DATA.userTags = incoming.userTags;

            saveData();
            syncSwitches();
            updateListBadges();
            updateTagsBadge();
            updateChangesBadge();
            showToast(t("data.imported"));
          } catch (e) {
            console.warn("[DuoHelper] import failed", e);
            showToast(t("data.importJsonError"), true);
          }
        };
        reader.onerror = () => showToast(t("data.readError"), true);
        reader.readAsText(file);
      });
    }
  }

  /** Бэкап данных на сервере бота (один на аккаунт). Управление только из скрипта. */
  function cloudRequest(url, options) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: options.method,
        url,
        headers: options.headers,
        data: options.data,
        timeout: 20000,
        onload(r) {
          try { resolve(JSON.parse(r.responseText || "{}")); } catch { resolve(null); }
        },
        onerror() { resolve(null); },
        ontimeout() { resolve(null); },
      });
    });
  }

  /** Обновляет блок «Облачные сохранения»: доступность кнопок и дату бэкапа. */
  /** Тумблер «Не терять стрик» работает только с привязкой Telegram — сейвер живёт в боте. */
  function updateStreakSaverLock(linked) {
    const sw = els.setStreakSaver;
    if (!sw) return;
    streakSaverLocked = linked === false;
    sw.style.opacity = linked === false ? "0.45" : "";
    sw.title = linked === false ? t("set.needTg") : "";
  }

  async function updateCloudBlock() {
    const saveBtn = els.cloudSave;
    const loadBtn = els.cloudLoad;
    const delBtn = els.cloudDelete;
    const status = els.cloudStatus;
    if (!saveBtn || !loadBtn) return;
    const myId = getMyId();
    const lock = (net) => {
      const msg = net ? t("tglink.netError") : t("set.needTg");
      updateStreakSaverLock(net ? null : false);
      saveBtn.disabled = true;
      loadBtn.disabled = true;
      saveBtn.title = msg;
      loadBtn.title = msg;
      if (loadBtn) loadBtn.style.display = "";
      if (delBtn) { delBtn.disabled = true; delBtn.title = msg; delBtn.style.display = ""; }
      if (status) status.textContent = net ? t("tglink.netError") : t("cloud.statusNeedTg");
    };
    if (!myId) { lock(); return; }
    const linked = await cloudRequest(
      BOT_API + "/api/link-status?duolingoUserId=" + encodeURIComponent(myId),
      { method: "GET" }
    );
    if (!linked) { lock(true); return; }
    if (!linked.linked) { lock(); return; }
    saveBtn.disabled = false;
    saveBtn.title = "";
    updateStreakSaverLock(true);
    const meta = await cloudRequest(
      BOT_API + "/api/backup?duolingoUserId=" + encodeURIComponent(myId) + "&meta=1",
      { method: "GET", headers: { authorization: "Bearer " + (getToken() || "") } }
    );
    // ещё не поддержал проект — кнопки оставляем кликабельными, клик откроет пояснение
    if (meta && (meta.needSupport || meta.error === "need_support")) {
      saveBtn.disabled = false;
      saveBtn.title = t("cloud.needSupportTitle");
      if (loadBtn) {
        loadBtn.style.display = "";
        loadBtn.disabled = false;
        loadBtn.title = t("cloud.needSupportTitle");
      }
      if (delBtn) {
        delBtn.style.display = "";
        delBtn.disabled = false;
        delBtn.title = t("cloud.needSupportTitle");
      }
      if (status) status.textContent = t("cloud.needSupportStatus");
      return;
    }
    const has = !!(meta && meta.hasBackup);
    // пока бэкапа нет — «Восстановить»/«Удалить» прячем: операциям нечего делать
    if (loadBtn) {
      loadBtn.style.display = has ? "" : "none";
      loadBtn.disabled = false;
      loadBtn.title = "";
    }
    if (delBtn) {
      delBtn.style.display = has ? "" : "none";
      delBtn.disabled = false;
      delBtn.title = "";
    }
    if (status) {
      status.textContent = has
        ? t("cloud.lastBackup", { t: fmtTime(meta.savedAt) })
        : t("cloud.noBackups");
    }
  }

  /** Модалка «нужен донат» — открывает модалку отключения рекламы. */
  function showSupportPaywall(text) {
    if (!shadow) return;
    const theme = DATA.settings.theme || "win95";
    const overlay = document.createElement("div");
    overlay.className = "dh-confirm-overlay dh-theme-" + theme;
    overlay.innerHTML = `
      <div class="dh-confirm-box" style="width:380px">
        <div class="dh-confirm-title">${t("cloud.needSupportTitle")}</div>
        <div class="dh-confirm-body" style="line-height:1.5">${text || t("cloud.needSupportText")}</div>
        <div class="dh-confirm-actions">
          <button class="dh-btn" data-cp="close">${t("ui.close")}</button>
          <button class="dh-btn dh-btn-primary" data-cp="open">${t("cloud.needSupportOpen")}</button>
        </div>
      </div>`;
    shadow.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('[data-cp="close"]').addEventListener("click", close);
    overlay.querySelector('[data-cp="open"]').addEventListener("click", () => {
      close();
      showDonateModal();
    });
  }

  function showCloudPaywall() {
    showSupportPaywall(t("cloud.needSupportText"));
  }

  /**
   * Есть ли донат (тот же, что гасит рекламу).
   * Проверяет сервер; при сетевой ошибке — fail-open (не блокируем UI).
   */
  async function hasProjectSupport() {
    const myId = getMyId();
    const jwt = getToken();
    if (!myId || !jwt) return false;
    const res = await cloudRequest(
      BOT_API + "/api/backup?duolingoUserId=" + encodeURIComponent(myId) + "&meta=1",
      { method: "GET", headers: { authorization: "Bearer " + jwt } },
    );
    if (res && (res.needSupport || res.error === "need_support")) return false;
    return true;
  }

  /** Снять/поставить 🔒 на премиум-темах по факту доната. */
  async function syncThemeLocks() {
    const supported = await hasProjectSupport();
    try {
      if (els.setThemeOpts && els.setThemeOpts.length) {
        els.setThemeOpts.forEach((o) => {
          if (o.dataset.premium === "1") o.classList.toggle("locked", !supported);
        });
      }
    } catch {}
    return supported;
  }

  /** true, если донат уже был; иначе показывает paywall и false. */
  async function ensureCloudSupport() {
    const ok = await hasProjectSupport();
    if (!ok) showCloudPaywall();
    return ok;
  }

  /** Сохраняет все аккаунты в облако (тот же формат, что и экспорт). */
  async function cloudSave() {
    const myId = getMyId();
    const jwt = getToken();
    if (!myId || !jwt) { showToast(t("cloud.needTg"), true); return; }
    if (!(await ensureCloudSupport())) return;
    // показываем предупреждение о перезаписи только если бэкап уже есть
    const meta = await cloudRequest(
      BOT_API + "/api/backup?duolingoUserId=" + encodeURIComponent(myId) + "&meta=1",
      { method: "GET", headers: { authorization: "Bearer " + jwt } }
    );
    const ok = await showConfirm(
      meta && meta.hasBackup
        ? t("cloud.saveConfirmOverwrite", { t: fmtTime(meta.savedAt) })
        : t("cloud.saveConfirm"),
      t("cloud.title"),
    );
    if (!ok) return;
    showToast(t("cloud.saving"));
    const ids = Object.keys((DATA._store && DATA._store.accounts) || {});
    const payload = {
      type: "duolingo-helper-accounts",
      version: 2,
      exportedAt: new Date().toISOString(),
      encrypted: false,
      accounts: buildExportAccounts(ids, true),
    };
    const res = await cloudRequest(BOT_API + "/api/backup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      data: JSON.stringify({ duolingoUserId: myId, jwt, data: payload }),
    });
    if (res && res.ok) {
      showToast(t("cloud.saved"));
      updateCloudBlock();
    } else {
      showToast(res && res.error === "not linked" ? t("cloud.needTg") : t("cloud.saveError", { e: (res && res.error) || t("cloud.serverDown") }), true);
    }
  }

  /** Восстанавливает аккаунты из облачного бэкапа. */
  async function cloudLoad() {
    const myId = getMyId();
    const jwt = getToken();
    if (!myId || !jwt) { showToast(t("cloud.needTg"), true); return; }
    if (!(await ensureCloudSupport())) return;
    const res = await cloudRequest(
      BOT_API + "/api/backup?duolingoUserId=" + encodeURIComponent(myId),
      { method: "GET", headers: { authorization: "Bearer " + jwt } }
    );
    if (!res || !res.ok) {
      showToast(res && res.error === "not linked" ? t("cloud.needTg") : t("cloud.loadError", { e: (res && res.error) || t("cloud.serverDown") }), true);
      return;
    }
    if (!res.hasBackup || !res.data) {
      showToast(t("cloud.noBackupToast"), true);
      return;
    }
    const when = res.savedAt ? fmtTime(res.savedAt) : "—";
    const ok = await showConfirm(
      t("cloud.loadConfirm", { t: when }),
      t("cloud.title"),
    );
    if (!ok) return;
    await importAccountsV2(res.data, { fromCloud: true });
  }

  /** Удаляет облачный бэкап с сервера (действие необратимо). */
  async function cloudDelete() {
    const myId = getMyId();
    const jwt = getToken();
    if (!myId || !jwt) { showToast(t("cloud.needTg"), true); return; }
    if (!(await ensureCloudSupport())) return;
    const ok = await showConfirm(
      t("cloud.deleteConfirm"),
      t("cloud.title"),
    );
    if (!ok) return;
    showToast(t("cloud.deleting"));
    const res = await cloudRequest(
      BOT_API + "/api/backup?duolingoUserId=" + encodeURIComponent(myId),
      { method: "DELETE", headers: { authorization: "Bearer " + jwt } }
    );
    if (res && res.ok) {
      showToast(t("cloud.deleted"));
      updateCloudBlock();
    } else {
      showToast(res && res.error === "not linked" ? t("cloud.needTg") : t("cloud.deleteError", { e: (res && res.error) || t("cloud.serverDown") }), true);
    }
  }

  /** Импорт формата v2: мультиаккаунт с опциональным шифрованием JWT. */
  async function importAccountsV2(parsed, opts = {}) {
    const accounts = parsed.accounts || [];
    if (!accounts.length) {
      showToast(t("data.noAccounts"), true);
      return;
    }

    const hasEncrypted = accounts.some((a) => a.jwt_encrypted);
    const hasPlainJwt = accounts.some((a) => a.jwt);
    let password = "";

    if (hasEncrypted) {
      password = await showPasswordPrompt(t("data.pwPrompt"));
      if (password === null) {
        showToast(t("data.importCancelled"));
        return;
      }
    } else if (hasPlainJwt && !opts.fromCloud) {
      const ok = await showConfirm(
        t("data.jwtPlain"),
        t("data.importTitle"),
      );
      if (!ok) { showToast(t("data.importCancelled")); return; }
    }

    const store = DATA._store || {};
    store.accounts = store.accounts || {};
    let imported = 0;
    let errors = 0;

    for (const entry of accounts) {
      const id = String(entry.id || "");
      if (!id) continue;
      const acc = store.accounts[id] || emptyAccount();

      // данные
      const d = entry.data || {};
      if (d.settings && typeof d.settings === "object") acc.settings = { ...(acc.settings || {}), ...d.settings };
      if (d.followCache && typeof d.followCache === "object") acc.followCache = d.followCache;
      if (d.me && typeof d.me === "object") acc.me = d.me;
      if (Array.isArray(d.actionLog)) acc.actionLog = d.actionLog;
      if (Array.isArray(d.excludeList)) acc.excludeList = d.excludeList;
      if (Array.isArray(d.blockList)) acc.blockList = d.blockList;
      if (Array.isArray(d.friendSnapshots)) acc.friendSnapshots = d.friendSnapshots;
      if (Array.isArray(d.friendChanges)) acc.friendChanges = d.friendChanges;
      if (d.friendChangesUnread != null) acc.friendChangesUnread = Number(d.friendChangesUnread) || 0;
      if (d.userTags && typeof d.userTags === "object") acc.userTags = d.userTags;
      if (d.stats && typeof d.stats === "object") acc.stats = d.stats;
      if (d.privacySnapshot && typeof d.privacySnapshot === "object") acc.privacySnapshot = d.privacySnapshot;
      acc.username = entry.username || acc.username || "";
      acc.label = entry.label || acc.label || "";
      acc.updatedAt = entry.updatedAt || Date.now();

      // JWT
      if (entry.jwt_encrypted && password) {
        const jwt = await decryptJWT(entry.jwt_encrypted, password);
        if (jwt) acc.jwt = jwt;
        else errors++;
      } else if (entry.jwt) {
        acc.jwt = entry.jwt;
      }

      store.accounts[id] = acc;
      imported++;
    }

    DATA._store = store;
    GM_setValue(STORAGE_KEY, JSON.stringify(store));

    // подгружаем текущий аккаунт если попал в импорт
    const curId = currentAccountId();
    if (store.accounts[curId]) switchAccount(curId);

    saveData();
    syncSwitches();
    refreshUiForAccount();
    showToast(
      errors
        ? t("data.importedNw", { n: imported, e: errors })
        : t("data.importedN", { n: imported }),
      errors > 0,
    );
  }

  /** Модалка ввода пароля. Возвращает строку или null (отмена). */
  /** Модалка ввода текста. Возвращает строку или null (отмена). */
  function showPromptPrompt(title, defaultValue) {
    return new Promise((resolve) => {
      if (!shadow) return resolve(null);
      const theme = DATA.settings.theme || "win95";
      const overlay = document.createElement("div");
      overlay.className = "dh-confirm-overlay dh-theme-" + theme;
      overlay.innerHTML = `
        <div class="dh-confirm-box" style="width:340px">
          <div class="dh-confirm-title">${title}</div>
          <div class="dh-confirm-body">
            <input class="dh-input" id="dh-prompt-input" type="text" style="width:100%" value="${(defaultValue || "").replace(/"/g, "&quot;")}" />
          </div>
          <div class="dh-confirm-actions">
            <button class="dh-btn" data-prompt="cancel">${t("ui.cancel")}</button>
            <button class="dh-btn dh-btn-primary" data-prompt="ok">OK</button>
          </div>
        </div>`;
      shadow.appendChild(overlay);
      const input = overlay.querySelector("#dh-prompt-input");
      if (input) { input.focus(); input.select(); }
      const close = (val) => { overlay.remove(); resolve(val); };
      overlay.addEventListener("click", (e) => { if (e.target === overlay) close(null); });
      overlay.querySelector('[data-prompt="cancel"]').addEventListener("click", () => close(null));
      overlay.querySelector('[data-prompt="ok"]').addEventListener("click", () => close(input ? input.value : ""));
      if (input) input.addEventListener("keydown", (e) => { if (e.key === "Enter") close(input.value); });
    });
  }

  function showPasswordPrompt(title) {
    return new Promise((resolve) => {
      if (!shadow) return resolve(null);
      const theme = DATA.settings.theme || "win95";
      const overlay = document.createElement("div");
      overlay.className = "dh-confirm-overlay dh-theme-" + theme;
      overlay.innerHTML = `
        <div class="dh-confirm-box" style="width:340px">
          <div class="dh-confirm-title">${title}</div>
          <div class="dh-confirm-body">
            <input class="dh-input" id="dh-pass-input" type="password" style="width:100%" />
          </div>
          <div class="dh-confirm-actions">
            <button class="dh-btn" data-pass="cancel">${t("ui.cancel")}</button>
            <button class="dh-btn dh-btn-primary" data-pass="ok">OK</button>
          </div>
        </div>`;
      shadow.appendChild(overlay);
      const input = overlay.querySelector("#dh-pass-input");
      if (input) input.focus();
      const close = (val) => { overlay.remove(); resolve(val); };
      overlay.addEventListener("click", (e) => { if (e.target === overlay) close(null); });
      overlay.querySelector('[data-pass="cancel"]').addEventListener("click", () => close(null));
      overlay.querySelector('[data-pass="ok"]').addEventListener("click", () => close(input ? input.value : ""));
      if (input) input.addEventListener("keydown", (e) => { if (e.key === "Enter") close(input.value); });
    });
  }

  // ========== FAB recovery (SPA) ==========
  function ensureUI() {
    if (!document.getElementById(HOST_ID) && document.documentElement) {
      createUI();
    }
    ensureBadge();
  }

  // ========== ЗАПУСК ==========
  function init() {
    createUI();
    // sync-stats к боту не должен зависеть от открытия «📊 Статистика»: при заходе и каждые 30 минут
    try { collectStats(); } catch {}
    setInterval(() => { try { collectStats(); } catch {} }, 30 * 60 * 1000);
    hookHistory();
    installHeartsHook();
    syncHeartsFlag();
    installLessonTools();
    syncLessonFlags();
    try { installLeaderboardGaps(); } catch (e) { console.warn("[DH-LB] install failed", e); }
    try { installFarmXpWatcher(); } catch {}
    installXpBoostHook();
    syncXpBoostFlag();
    updateChangesBadge();
    updateListBadges();
    updateTagsBadge();
    syncTagFormFromProfile();
    try {
      const _u = getProfileUsername();
      if (_u && isProfilePage()) mountInlineTag(_u);
    } catch {}
    watchHeartsUi();

    // страховка: сохранить настройки при уходе со страницы
    window.addEventListener("pagehide", () => saveData());
    window.addEventListener("beforeunload", () => saveData());

    // реклама с сервера — через паузу после загрузки
    try { setTimeout(maybeShowAd, 12000); } catch {}

    // стартовое состояние окна
    applyStartState();

    // премиум-тема без доната — откат на Win95 (после проверки); 🔒 снимаем, если донат есть
    try {
      const PREMIUM_THEMES = ["m3l", "m3d", "macos", "iosold", "glass", "dmd"];
      const curTheme = DATA.settings.theme || "win95";
      syncThemeLocks().then((ok) => {
        if (!ok && PREMIUM_THEMES.includes(curTheme) && DATA.settings.theme === curTheme) {
          DATA.settings.theme = "win95";
          saveData();
          applyTheme();
        }
      });
    } catch {}

    // продолжение автопрактики после перезагрузки страницы
    try { resumeAutoPractice(); } catch {}

    // SPA может перерисовать body — следим за host и плашкой (с дебаунсом)
    let ensureTimer = null;
    const mo = new MutationObserver(() => {
      if (ensureTimer) return;
      ensureTimer = setTimeout(() => {
        ensureTimer = null;
        ensureUI();
      }, 150);
    });
    mo.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    if (isProfilePage()) {
      // статус подписок мог измениться в обход лиги (например, кнопкой профиля)
      refreshLeagueSocialIfStale(true);
      const u = getProfileUsername();
      if (u) els.userInput.value = u;
      if (u && isOwnProfile(u)) {
        hideBadge();
        setStatus(
          "idle",
          t("check.ownProfile"),
          t("check.ownProfileSub"),
        );
      } else if (DATA.settings.autoCheck) {
        // небольшая задержка — дать странице прогрузиться
        setTimeout(() => runCheck(u), 600);
      }
    } else {
      setStatus(
        "idle",
        t("check.openProfile"),
        t("check.openProfileSub"),
      );
    }

    refreshMeInfo();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
