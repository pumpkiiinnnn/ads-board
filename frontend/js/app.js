// Интерфейс «Доски объявлений»: маршрутизация по #-адресу, экраны, работа с формами.
(function () {
  "use strict";

  const $app = document.getElementById("app");
  const $nav = document.getElementById("nav");
  const $account = document.getElementById("account");
  const $toasts = document.getElementById("toasts");

  const state = { user: null, categories: null, favIds: new Set() };
  let renderId = 0; // номер последней отрисовки: ответы устаревших запросов игнорируются

  /* ---------- Вспомогательные функции ---------- */

  // Любой текст от пользователя (заголовок, описание, имя) экранируется перед вставкой в HTML —
  // так через объявление нельзя внедрить скрипт (XSS, NFR-5).
  function esc(value) {
    return String(value === null || value === undefined ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  const priceFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  function fmtPrice(n) { return Number(n) === 0 ? "Даром" : priceFmt.format(n) + " ₽"; }
  const dateFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  function fmtDate(iso) { const d = new Date(iso); return isNaN(d) ? "" : dateFmt.format(d); }
  function setTitle(t) { document.title = t ? t + " · Доска объявлений" : "Доска объявлений"; }

  function toast(text, kind) {
    const el = document.createElement("div");
    el.className = "toast" + (kind === "error" ? " toast--error" : "");
    el.textContent = text;
    $toasts.appendChild(el);
    setTimeout(function () { el.remove(); }, 4500);
  }

  const ICON = {
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true" stroke-linejoin="round"><path d="M12 21s-7-4.6-9.3-9A5.3 5.3 0 0 1 12 6a5.3 5.3 0 0 1 9.3 6c-2.3 4.4-9.3 9-9.3 9z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM14 3v5h5"/></svg>'
  };

  /* ---------- Адреса (#/путь?параметры) ---------- */

  function parseHash() {
    const raw = location.hash.slice(1) || "/";
    const i = raw.indexOf("?");
    const path = i === -1 ? raw : raw.slice(0, i);
    const query = i === -1 ? "" : raw.slice(i + 1);
    return { parts: path.split("/").filter(Boolean), params: new URLSearchParams(query) };
  }
  function hashFor(path, obj) {
    const p = new URLSearchParams();
    Object.keys(obj || {}).forEach(function (k) {
      if (obj[k] !== "" && obj[k] !== null && obj[k] !== undefined) p.set(k, obj[k]);
    });
    const s = p.toString();
    return "#" + path + (s ? "?" + s : "");
  }
  function goLogin() {
    location.replace(hashFor("/login", { next: location.hash.slice(1) }));
  }

  /* ---------- Состояния: загрузка, ошибка, пусто ---------- */

  function loadingHtml(text) {
    return '<div class="state" role="status"><div class="spinner" aria-hidden="true"></div><p>' + esc(text || "Загружаем…") + "</p></div>";
  }
  function errorHtml(message, withRetry) {
    return '<div class="state state--error" role="alert"><p><strong>Не получилось загрузить данные.</strong></p><p>' +
      esc(message) + "</p>" +
      (withRetry ? '<button type="button" class="btn" data-retry>Повторить</button>' : "") + "</div>";
  }
  function emptyHtml(title, text, actionHtml) {
    return '<div class="state"><h2>' + esc(title) + "</h2>" + (text ? "<p>" + esc(text) + "</p>" : "") + (actionHtml || "") + "</div>";
  }

  /* ---------- Данные пользователя ---------- */

  async function refreshAuth() {
    state.user = null;
    state.favIds = new Set();
    if (!Api.hasToken()) return;
    try {
      state.user = await Api.me();
      const favs = await Api.myFavorites();
      state.favIds = new Set(favs.map(function (a) { return a.id; }));
    } catch (e) {
      // 401 уже обработан в api.js (токен удалён); при сбое сети пользователь остаётся «гостем»
    }
  }

  async function getCategories() {
    if (!state.categories) state.categories = await Api.categories();
    return state.categories;
  }

  window.addEventListener("auth:expired", function () {
    state.user = null;
    state.favIds = new Set();
    renderChrome(parseHash().parts[0] || "");
    toast("Сессия истекла. Войдите снова.", "error");
    goLogin();
  });

  /* ---------- Шапка и меню ---------- */

  function renderChrome(active) {
    const items = [
      { key: "", href: "#/", label: "Объявления", icon: ICON.list },
      { key: "favorites", href: "#/favorites", label: "Избранное", icon: ICON.heart.replace("<svg", '<svg fill="none" stroke="currentColor" stroke-width="2"') },
      { key: "new", href: "#/new", label: "Подать", icon: ICON.plus },
      { key: "my", href: "#/my", label: "Мои", icon: ICON.doc }
    ];
    const current = active === "ad" ? "" : active;
    $nav.innerHTML = items.map(function (it) {
      return '<a class="nav__link" href="' + it.href + '"' + (it.key === current ? ' aria-current="page"' : "") + ">" + it.icon + "<span>" + it.label + "</span></a>";
    }).join("");

    $account.innerHTML = state.user
      ? '<span class="account__name">' + esc(state.user.name) + '</span><button type="button" class="btn btn--light btn--small" data-logout>Выйти</button>'
      : '<a class="btn btn--light btn--small" href="#/login">Войти</a>';
  }

  /* ---------- Карточка объявления ---------- */

  function favButton(ad) {
    const on = state.favIds.has(ad.id);
    return '<button type="button" class="fav" data-fav="' + ad.id + '" aria-pressed="' + on + '" aria-label="В избранное: ' + esc(ad.title) + '">' + ICON.heart + "</button>";
  }
  function isOwn(ad) { return !!state.user && ad.author.id === state.user.id; }

  function adCard(ad, mine) {
    const parts = [ad.category.name];
    if (ad.city) parts.push(ad.city);
    return '<li><article class="ad-card">' +
      '<span class="ad-card__cat">' + esc(ad.category.name) + "</span>" +
      '<h2 class="ad-card__title"><a href="#/ad/' + ad.id + '">' + esc(ad.title) + "</a></h2>" +
      '<span class="price">' + fmtPrice(ad.price) + "</span>" +
      '<span class="ad-card__meta">' + esc(ad.city || "Город не указан") + " · " + fmtDate(ad.created_at) + "</span>" +
      (mine
        ? '<div class="ad-card__actions"><a class="btn btn--ghost btn--small" href="#/edit/' + ad.id + '">Изменить</a>' +
          '<button type="button" class="btn btn--danger btn--small" data-delete="' + ad.id + '" aria-label="Удалить: ' + esc(ad.title) + '">Удалить</button></div>'
        : (isOwn(ad) ? "" : '<div class="ad-card__fav">' + favButton(ad) + "</div>")) +
      "</article></li>";
  }

  function adGrid(ads, mine) {
    return '<ul class="grid">' + ads.map(function (a) { return adCard(a, mine); }).join("") + "</ul>";
  }

  /* ---------- Экран: лента с поиском и фильтрами ---------- */

  const FILTER_KEYS = ["q", "category_id", "city", "price_min", "price_max", "sort"];

  async function viewList(params, stale) {
    setTitle("Объявления");
    let cats;
    if (!document.getElementById("filter-form")) {
      $app.innerHTML = loadingHtml("Загружаем объявления…");
      cats = await getCategories();
      if (stale()) return;
      const catOptions = '<option value="">Все категории</option>' + cats.map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + "</option>";
      }).join("");
      $app.innerHTML =
        '<div class="page-head"><h1 tabindex="-1">Объявления</h1><a class="btn btn--desktop" href="#/new">Подать объявление</a></div>' +
        '<form id="filter-form" role="search" novalidate>' +
          '<div class="search">' +
            '<label class="visually-hidden" for="f-q">Поиск по заголовку и описанию</label>' +
            '<input class="input" id="f-q" name="q" type="search" placeholder="Что ищете?" autocomplete="off">' +
            '<button class="btn" type="submit">Найти</button>' +
          "</div>" +
          '<details class="filters" id="filters"><summary>Фильтры и сортировка</summary>' +
            '<div class="filters__body">' +
              '<div class="field"><label for="f-cat">Категория</label><select class="input" id="f-cat" name="category_id">' + catOptions + "</select></div>" +
              '<div class="field"><label for="f-city">Город</label><input class="input" id="f-city" name="city" type="text" autocomplete="off"></div>' +
              '<div class="field filters__row">' +
                '<div><label for="f-min">Цена от, ₽</label><input class="input" id="f-min" name="price_min" type="number" inputmode="numeric" min="0"></div>' +
                '<div><label for="f-max">Цена до, ₽</label><input class="input" id="f-max" name="price_max" type="number" inputmode="numeric" min="0"></div>' +
              "</div>" +
              '<div class="field"><label for="f-sort">Сортировка</label><select class="input" id="f-sort" name="sort">' +
                '<option value="new">Сначала новые</option><option value="price_asc">Дешевле</option><option value="price_desc">Дороже</option></select></div>' +
              '<div class="field"><a class="btn btn--ghost btn--block" href="#/">Сбросить</a></div>' +
            "</div>" +
          "</details>" +
        "</form>" +
        '<section id="results" aria-label="Результаты"></section>';
    }

    // значения формы всегда берём из адреса — работают кнопки «назад» и ссылки
    const form = document.getElementById("filter-form");
    FILTER_KEYS.forEach(function (k) {
      const input = form.elements[k];
      if (input) input.value = params.get(k) || (k === "sort" ? "new" : "");
    });
    const hasFilters = ["category_id", "city", "price_min", "price_max"].some(function (k) { return params.get(k); }) || (params.get("sort") && params.get("sort") !== "new");
    document.getElementById("filters").open = hasFilters || window.matchMedia("(min-width: 900px)").matches;

    const page = Math.max(1, parseInt(params.get("page"), 10) || 1);
    const box = document.getElementById("results");
    box.innerHTML = loadingHtml("Ищем объявления…");

    let data;
    try {
      data = await Api.ads({
        q: params.get("q"), category_id: params.get("category_id"), city: params.get("city"),
        price_min: params.get("price_min"), price_max: params.get("price_max"),
        sort: params.get("sort") || "new", page: page, page_size: 12
      });
    } catch (e) {
      if (stale()) return;
      box.innerHTML = errorHtml(e.message, true);
      return;
    }
    if (stale()) return;

    if (data.items.length === 0) {
      box.innerHTML = emptyHtml("Ничего не найдено", "Попробуйте изменить запрос или сбросить фильтры.", '<a class="btn btn--ghost" href="#/">Сбросить фильтры</a>');
      return;
    }

    const base = {}; FILTER_KEYS.forEach(function (k) { base[k] = params.get(k) || ""; });
    const prev = data.page > 1 ? '<a class="btn btn--ghost" href="' + hashFor("/", Object.assign({}, base, { page: data.page - 1 })) + '">Назад</a>' : '<span></span>';
    const next = data.page < data.pages ? '<a class="btn btn--ghost" href="' + hashFor("/", Object.assign({}, base, { page: data.page + 1 })) + '">Вперёд</a>' : '<span></span>';
    box.innerHTML =
      '<p class="muted" role="status">Найдено: ' + data.total + "</p>" + adGrid(data.items, false) +
      (data.pages > 1 ? '<nav class="pager" aria-label="Страницы">' + prev + '<span class="pager__info">Страница ' + data.page + " из " + data.pages + "</span>" + next + "</nav>" : "");
  }

  /* ---------- Экран: одно объявление ---------- */

  async function viewAd(id, stale) {
    setTitle("Объявление");
    $app.innerHTML = loadingHtml("Загружаем объявление…");
    let ad;
    try { ad = await Api.ad(id); }
    catch (e) {
      if (stale()) return;
      if (e.status === 404 || e.status === 422) {
        $app.innerHTML = emptyHtml("Объявление не найдено", "Возможно, автор его удалил.", '<a class="btn" href="#/">К ленте</a>');
      } else {
        $app.innerHTML = errorHtml(e.message, true);
      }
      return;
    }
    if (stale()) return;
    setTitle(ad.title);
    const own = isOwn(ad);
    $app.innerHTML =
      '<a class="back-link" href="#/">← К ленте</a>' +
      '<article class="ad-view">' +
        '<h1 tabindex="-1">' + esc(ad.title) + "</h1>" +
        '<span class="price">' + fmtPrice(ad.price) + "</span>" +
        '<dl class="facts"><dt>Категория</dt><dd>' + esc(ad.category.name) + "</dd>" +
          "<dt>Город</dt><dd>" + esc(ad.city || "не указан") + "</dd>" +
          "<dt>Опубликовано</dt><dd>" + fmtDate(ad.created_at) + "</dd></dl>" +
        (ad.description ? '<p class="ad-view__desc">' + esc(ad.description) + "</p>" : '<p class="muted">Описание не добавлено.</p>') +
        '<section class="contacts" aria-labelledby="contacts-h"><h2 id="contacts-h">Продавец</h2>' +
          "<p>" + esc(ad.author.name) + '<br><a href="mailto:' + esc(ad.author.email) + '">' + esc(ad.author.email) + "</a></p></section>" +
        '<div class="form-actions">' +
          (own
            ? '<a class="btn" href="#/edit/' + ad.id + '">Изменить</a><button type="button" class="btn btn--danger" data-delete="' + ad.id + '">Удалить</button>'
            : '<span class="ad-view__fav">' + favButton(ad) + "</span>") +
        "</div>" +
      "</article>";
  }

  /* ---------- Экран: форма объявления (создание и изменение) ---------- */

  function fieldHtml(id, label, control, hint) {
    return '<div class="field"><label for="' + id + '">' + label + (hint ? ' <span class="hint">' + hint + "</span>" : "") + "</label>" + control +
      '<div class="field-error" id="' + id + '-err" aria-live="polite"></div></div>';
  }

  async function viewAdForm(id, stale) {
    if (!state.user) { goLogin(); return; }
    const editing = !!id;
    setTitle(editing ? "Изменить объявление" : "Новое объявление");
    $app.innerHTML = loadingHtml();
    let cats, ad = null;
    try {
      cats = await getCategories();
      if (editing) ad = await Api.ad(id);
    } catch (e) {
      if (stale()) return;
      $app.innerHTML = (e.status === 404) ? emptyHtml("Объявление не найдено", "", '<a class="btn" href="#/my">Мои объявления</a>') : errorHtml(e.message, true);
      return;
    }
    if (stale()) return;
    if (ad && !isOwn(ad)) {
      $app.innerHTML = emptyHtml("Это не ваше объявление", "Изменять можно только свои объявления.", '<a class="btn" href="#/">К ленте</a>');
      return;
    }
    const v = ad || { title: "", description: "", price: "", city: "", category: { id: "" } };
    const options = '<option value="">Выберите категорию</option>' + cats.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === v.category.id ? " selected" : "") + ">" + esc(c.name) + "</option>";
    }).join("");

    $app.innerHTML =
      '<h1 tabindex="-1">' + (editing ? "Изменить объявление" : "Новое объявление") + "</h1>" +
      '<form class="card-form" id="ad-form" novalidate>' +
        '<div class="alert alert--error" id="form-error" role="alert" hidden></div>' +
        fieldHtml("a-title", "Заголовок", '<input class="input" id="a-title" name="title" maxlength="150" required value="' + esc(v.title) + '" autocomplete="off">', "от 3 до 150 символов") +
        fieldHtml("a-cat", "Категория", '<select class="input" id="a-cat" name="category_id" required>' + options + "</select>") +
        fieldHtml("a-price", "Цена, ₽", '<input class="input" id="a-price" name="price" type="number" inputmode="decimal" min="0" step="0.01" required value="' + esc(v.price) + '">', "0 — отдаёте даром") +
        fieldHtml("a-city", "Город", '<input class="input" id="a-city" name="city" maxlength="100" value="' + esc(v.city || "") + '" autocomplete="address-level2">') +
        fieldHtml("a-desc", "Описание", '<textarea class="input" id="a-desc" name="description" maxlength="5000">' + esc(v.description || "") + "</textarea>") +
        '<div class="form-actions"><button class="btn" type="submit">' + (editing ? "Сохранить" : "Опубликовать") + '</button>' +
        '<a class="btn btn--ghost" href="' + (editing ? "#/ad/" + id : "#/") + '">Отмена</a></div>' +
      "</form>";

    const form = document.getElementById("ad-form");
    clearErrorOnInput(form);
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      const f = form.elements;
      const errors = {};
      const title = f.title.value.trim();
      if (title.length < 3) errors["a-title"] = "Заголовок — не короче 3 символов.";
      if (!f.category_id.value) errors["a-cat"] = "Выберите категорию.";
      const price = f.price.value === "" ? NaN : Number(f.price.value);
      if (isNaN(price) || price < 0) errors["a-price"] = "Укажите цену — число, не меньше 0.";
      else if (price > 99999999.99) errors["a-price"] = "Цена слишком большая.";
      showFieldErrors(form, errors);
      if (Object.keys(errors).length) { form.querySelector('[aria-invalid="true"]').focus(); return; }

      const body = {
        title: title, category_id: Number(f.category_id.value), price: price,
        city: f.city.value.trim() || null, description: f.description.value.trim() || null
      };
      const btn = form.querySelector('button[type="submit"]');
      const label = btn.textContent;
      btn.disabled = true; btn.textContent = "Отправляем…";
      const box = document.getElementById("form-error");
      box.hidden = true;
      try {
        const saved = editing ? await Api.updateAd(id, body) : await Api.createAd(body);
        toast(editing ? "Изменения сохранены" : "Объявление опубликовано");
        location.hash = "#/ad/" + saved.id;
      } catch (e) {
        box.textContent = e.message; box.hidden = false; box.scrollIntoView({ block: "nearest" });
        btn.disabled = false; btn.textContent = label;
      }
    });
  }

  // как только человек начинает исправлять поле, его ошибка пропадает
  function clearErrorOnInput(form) {
    form.addEventListener("input", function (ev) {
      const el = ev.target;
      if (!el.id || el.getAttribute("aria-invalid") !== "true") return;
      el.removeAttribute("aria-invalid");
      el.removeAttribute("aria-describedby");
      const msg = document.getElementById(el.id + "-err");
      if (msg) msg.textContent = "";
    });
  }

  function showFieldErrors(form, errors) {
    form.querySelectorAll(".field-error").forEach(function (el) { el.textContent = ""; });
    form.querySelectorAll(".input").forEach(function (el) { el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby"); });
    Object.keys(errors).forEach(function (id) {
      document.getElementById(id + "-err").textContent = errors[id];
      const input = document.getElementById(id);
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", id + "-err");
    });
  }

  /* ---------- Экраны: вход и регистрация ---------- */

  function viewLogin(params) {
    setTitle("Вход");
    $app.innerHTML =
      '<h1 tabindex="-1">Вход</h1>' +
      '<form class="card-form" id="login-form" novalidate>' +
        '<div class="alert alert--error" id="form-error" role="alert" hidden></div>' +
        fieldHtml("l-email", "Email", '<input class="input" id="l-email" name="email" type="email" autocomplete="email" required>') +
        fieldHtml("l-pass", "Пароль", '<input class="input" id="l-pass" name="password" type="password" autocomplete="current-password" required>') +
        '<div class="form-actions"><button class="btn" type="submit">Войти</button></div>' +
        '<p style="margin-top:1rem">Нет аккаунта? <a href="#/register">Зарегистрируйтесь</a></p>' +
      "</form>";
    wireAuthForm("login-form", async function (f) {
      await Api.login(f.email.value.trim(), f.password.value);
    }, params);
  }

  function viewRegister(params) {
    setTitle("Регистрация");
    $app.innerHTML =
      '<h1 tabindex="-1">Регистрация</h1>' +
      '<form class="card-form" id="register-form" novalidate>' +
        '<div class="alert alert--error" id="form-error" role="alert" hidden></div>' +
        fieldHtml("r-name", "Имя", '<input class="input" id="r-name" name="name" autocomplete="name" maxlength="100" required>') +
        fieldHtml("r-email", "Email", '<input class="input" id="r-email" name="email" type="email" autocomplete="email" required>') +
        fieldHtml("r-pass", "Пароль", '<input class="input" id="r-pass" name="password" type="password" autocomplete="new-password" required>', "не короче 8 символов") +
        '<div class="form-actions"><button class="btn" type="submit">Зарегистрироваться</button></div>' +
        '<p style="margin-top:1rem">Уже есть аккаунт? <a href="#/login">Войдите</a></p>' +
      "</form>";
    wireAuthForm("register-form", async function (f) {
      const email = f.email.value.trim(), password = f.password.value;
      await Api.register(f.name.value.trim(), email, password);
      await Api.login(email, password); // после регистрации сразу входим
    }, params);
  }

  function wireAuthForm(formId, action, params) {
    const form = document.getElementById(formId);
    const isRegister = formId === "register-form";
    const prefix = isRegister ? "r-" : "l-";
    clearErrorOnInput(form);
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      const f = form.elements;
      const errors = {};
      if (isRegister && f.name.value.trim().length < 2) errors[prefix + "name"] = "Имя — не короче 2 символов.";
      if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) errors[prefix + "email"] = "Введите email в формате name@example.com.";
      const pw = isRegister ? "r-pass" : "l-pass";
      if (!f.password.value) errors[pw] = "Введите пароль.";
      else if (isRegister && f.password.value.length < 8) errors[pw] = "Пароль — не короче 8 символов.";
      showFieldErrors(form, errors);
      if (Object.keys(errors).length) { form.querySelector('[aria-invalid="true"]').focus(); return; }

      const btn = form.querySelector('button[type="submit"]');
      const label = btn.textContent;
      const box = document.getElementById("form-error");
      btn.disabled = true; btn.textContent = "Подождите…"; box.hidden = true;
      try {
        await action(f);
        await refreshAuth();
        toast(isRegister ? "Добро пожаловать, " + state.user.name + "!" : "Вы вошли");
        const next = params.get("next");
        location.hash = next && next.charAt(0) === "/" ? "#" + next : "#/";
      } catch (e) {
        box.textContent = e.message; box.hidden = false;
        btn.disabled = false; btn.textContent = label;
      }
    });
  }

  /* ---------- Экраны: мои объявления и избранное ---------- */

  async function viewMine(stale) {
    if (!state.user) { goLogin(); return; }
    setTitle("Мои объявления");
    $app.innerHTML = loadingHtml();
    let ads;
    try { ads = await Api.myAds(); } catch (e) { if (!stale()) $app.innerHTML = errorHtml(e.message, true); return; }
    if (stale()) return;
    $app.innerHTML = '<div class="page-head"><h1 tabindex="-1">Мои объявления</h1><a class="btn btn--desktop" href="#/new">Подать объявление</a></div>' +
      (ads.length ? adGrid(ads, true) : emptyHtml("Пока нет объявлений", "Опубликуйте первое — оно сразу появится в ленте.", '<a class="btn" href="#/new">Подать объявление</a>'));
  }

  async function viewFavorites(stale) {
    if (!state.user) { goLogin(); return; }
    setTitle("Избранное");
    $app.innerHTML = loadingHtml();
    let ads;
    try { ads = await Api.myFavorites(); } catch (e) { if (!stale()) $app.innerHTML = errorHtml(e.message, true); return; }
    if (stale()) return;
    state.favIds = new Set(ads.map(function (a) { return a.id; }));
    $app.innerHTML = '<div class="page-head"><h1 tabindex="-1">Избранное</h1></div>' +
      (ads.length ? adGrid(ads, false) : emptyHtml("В избранном пусто", "Нажмите сердечко на объявлении, чтобы сохранить его здесь.", '<a class="btn" href="#/">К ленте</a>'));
  }

  /* ---------- Маршрутизатор ---------- */

  async function route() {
    const my = ++renderId;
    const stale = function () { return my !== renderId; };
    const parsed = parseHash();
    const name = parsed.parts[0] || "";
    renderChrome(name);
    try {
      if (name === "") await viewList(parsed.params, stale);
      else if (name === "ad") await viewAd(parsed.parts[1], stale);
      else if (name === "new") await viewAdForm(null, stale);
      else if (name === "edit") await viewAdForm(parsed.parts[1], stale);
      else if (name === "login") viewLogin(parsed.params);
      else if (name === "register") viewRegister(parsed.params);
      else if (name === "my") await viewMine(stale);
      else if (name === "favorites") await viewFavorites(stale);
      else $app.innerHTML = emptyHtml("Страница не найдена", "", '<a class="btn" href="#/">К ленте</a>');
    } catch (e) {
      if (!stale()) $app.innerHTML = errorHtml(e.message || "Неизвестная ошибка", true);
    }
    if (!stale()) afterRender(name);
  }

  let lastName = null;
  function afterRender(name) {
    // при смене экрана — наверх и фокус на заголовок (для экранных читалок и клавиатуры)
    if (name !== lastName) {
      window.scrollTo(0, 0);
      const h = $app.querySelector("h1");
      if (h) h.focus({ preventScroll: true });
    }
    lastName = name;
  }

  /* ---------- Обработчики кликов (делегирование) ---------- */

  document.addEventListener("click", async function (ev) {
    const t = ev.target.closest("[data-retry], [data-logout], [data-fav], [data-delete]");
    if (!t) return;

    if (t.hasAttribute("data-retry")) { route(); return; }

    if (t.hasAttribute("data-logout")) {
      Api.logout(); state.user = null; state.favIds = new Set();
      renderChrome(parseHash().parts[0] || "");
      toast("Вы вышли из аккаунта");
      if (["my", "favorites", "new", "edit"].indexOf(parseHash().parts[0]) !== -1) location.hash = "#/"; else route();
      return;
    }

    if (t.hasAttribute("data-fav")) {
      if (!state.user) { toast("Войдите, чтобы добавлять в избранное", "error"); goLogin(); return; }
      const id = Number(t.getAttribute("data-fav"));
      const wasOn = t.getAttribute("aria-pressed") === "true";
      t.disabled = true;
      try {
        if (wasOn) { await Api.removeFavorite(id); state.favIds.delete(id); }
        else {
          try { await Api.addFavorite(id); } catch (e) { if (e.status !== 409) throw e; } // 409 — уже в избранном
          state.favIds.add(id);
        }
        if (parseHash().parts[0] === "favorites") { route(); toast("Убрано из избранного"); }
        else {
          document.querySelectorAll('[data-fav="' + id + '"]').forEach(function (b) { b.setAttribute("aria-pressed", String(!wasOn)); });
          toast(wasOn ? "Убрано из избранного" : "Добавлено в избранное");
        }
      } catch (e) { toast(e.message, "error"); }
      finally { t.disabled = false; }
      return;
    }

    if (t.hasAttribute("data-delete")) {
      if (!window.confirm("Удалить объявление? Это действие нельзя отменить.")) return;
      t.disabled = true;
      try {
        await Api.deleteAd(t.getAttribute("data-delete"));
        toast("Объявление удалено");
        if (parseHash().parts[0] === "my") route(); else location.hash = "#/my";
      } catch (e) { toast(e.message, "error"); t.disabled = false; }
    }
  });

  // фильтры: отправка формы меняет адрес, а адрес перерисовывает результаты
  document.addEventListener("submit", function (ev) {
    if (ev.target.id !== "filter-form") return;
    ev.preventDefault();
    const f = ev.target.elements, obj = {};
    FILTER_KEYS.forEach(function (k) { obj[k] = f[k].value.trim(); });
    if (obj.sort === "new") obj.sort = "";
    const target = hashFor("/", obj);
    if (location.hash === target) route(); else location.hash = target;
  });

  /* ---------- Запуск ---------- */

  window.addEventListener("hashchange", route);
  (async function start() {
    $app.innerHTML = loadingHtml();
    await refreshAuth();
    route();
  })();
})();
