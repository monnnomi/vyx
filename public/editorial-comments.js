(() => {
  "use strict";
  const root = document.getElementById("editor-comments");
  if (!root) return;

  const params = new URLSearchParams(location.search);
  const forum = params.get("section") === "forum";
  const section = forum ? "forum" : "comments";
  const api = "/api/editorial?action=" + section;
  const subject = forum ? "сообщения форума" : "комментарии";
  const scope = forum ? "сообщений форума" : "комментариев";
  const labels = { published: "Опубликованные", reported: "С жалобами", hidden: "Скрытые" };
  const notices = {
    hide: "Комментарий скрыт. Его можно восстановить во вкладке «Скрытые».",
    restore: "Комментарий снова виден читателям.",
    dismiss: "Жалобы отклонены. Комментарий остался в обсуждении.",
  };
  const empty = forum ? {
    published: ["Пока нет сообщений", "Здесь появятся темы форума и ответы участников."],
    reported: ["Жалоб нет", "Здесь появятся темы и ответы, на которые пожаловались участники."],
    hidden: ["Нет скрытых сообщений", "Здесь можно восстановить темы и ответы, которые скрыла редакция."],
  } : {
    published: ["Пока нет комментариев", "Здесь появятся комментарии к новостям, обзорам и гайдам."],
    reported: ["Жалоб нет", "Здесь появятся комментарии, на которые пожаловались читатели."],
    hidden: ["Нет скрытых комментариев", "Здесь можно восстановить комментарии, которые скрыла редакция."],
  };
  const dates = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Yekaterinburg", dateStyle: "medium", timeStyle: "short",
  });
  const plurals = new Intl.PluralRules("ru-RU");
  const count = n => n.toLocaleString("ru-RU");
  const initial = params.get("filter");
  let filter = Object.hasOwn(labels, initial) ? initial : "published";
  let cursors = [null];
  let busy = false;

  root.innerHTML = `
    <nav class="ec-sections" aria-label="Разделы модерации">
      <a class="ec-back" href="/editor">← В редакцию</a>
      <a href="/editor?section=comments"${forum ? "" : ' aria-current="page"'}>Комментарии</a>
      <a href="/editor?section=forum"${forum ? ' aria-current="page"' : ""}>Форум</a>
    </nav>
    <div class="ec-heading">
      <h1>${forum ? "Форум" : "Комментарии"}</h1>
      <button type="button" class="button secondary" data-refresh>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5v6h-6M20 11a8 8 0 1 0-2 7"/></svg>
        Обновить
      </button>
    </div>
    <nav class="ec-filters" aria-label="Фильтр ${scope}"></nav>
    <p class="ec-feedback" role="status"></p>
    <div class="ec-results"></div>`;
  const filters = root.querySelector(".ec-filters");
  const feedback = root.querySelector(".ec-feedback");
  const results = root.querySelector(".ec-results");
  const refresh = root.querySelector("[data-refresh]");

  function element(tag, value, css) {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (value != null) node.textContent = value;
    return node;
  }
  function button(label, fn, css = "button secondary") {
    const node = element("button", label, css);
    node.type = "button";
    node.addEventListener("click", fn);
    return node;
  }
  function notice(action, item) {
    if (!forum) return notices[action];
    if (action === "dismiss") return item.isTopic ? "Жалобы на тему отклонены." : "Жалобы на ответ отклонены.";
    if (action === "hide") return item.isTopic ? "Тема скрыта вместе со всеми ответами." : "Ответ скрыт.";
    if (item.isTopic) return "Тема восстановлена. Отдельно скрытые ответы остались скрытыми.";
    return item.article.path ? "Ответ восстановлен." : "Ответ восстановлен. Он появится на сайте после восстановления темы.";
  }
  function comment(item) {
    const card = element("article", null, "ec-item");
    card.tabIndex = -1;
    const meta = element("header", null, "ec-meta");
    const avatar = element("span", item.guest ? "Г" : item.author.slice(0, 1).toUpperCase(), "ec-avatar");
    avatar.setAttribute("aria-hidden", "true");
    if (item.guest) avatar.classList.add("ec-guest");
    const time = element("time", dates.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    meta.append(avatar, element("h2", item.author), time);
    if (item.reports) {
      const unit = { one: "жалоба", few: "жалобы" }[plurals.select(item.reports)] || "жалоб";
      meta.append(element("span", count(item.reports) + " " + unit, "ec-flag"));
    }
    const { path, title } = item.article;
    const visible = forum
      ? /^\/forum\/t\/[1-9]\d*(?:\?page=[1-9]\d*)?(?:#post-[1-9]\d*)?$/.test(path)
      : /^\/(news|reviews|guides)\/[a-z0-9-]+$/.test(path);
    const source = element(visible ? "a" : "span", title, "ec-source");
    if (visible) {
      source.href = forum ? path : path + "#comments";
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.append(" ↗");
    } else source.append(forum ? " · Тема скрыта" : " · Материал недоступен");
    card.append(meta);
    if (forum) {
      const context = element("div", null, "ec-board");
      context.append(element("strong", item.isTopic ? "Тема" : "Ответ"), element("span", item.boardName));
      card.append(context);
    }
    card.append(source);
    if (item.replyTo) {
      const quote = element("blockquote");
      quote.append(element("strong", (forum ? "Ответ на сообщение " : "Ответ на комментарий ") + item.replyTo.author), element("p", item.replyTo.text));
      card.append(quote);
    }
    const actions = element("div", null, "ec-actions");
    const act = action => () => update(filter, cursors, { action, item }, card);
    const object = forum ? (item.isTopic ? " тему" : " ответ") : "";
    if (item.hidden) {
      actions.append(button("Восстановить" + object, act("restore")));
      if (item.reports) actions.append(element("span", "При восстановлении жалобы будут сняты."));
    } else {
      actions.append(button("Скрыть" + object, act("hide")));
      if (item.reports) actions.append(button("Отклонить жалобы", act("dismiss")));
      if (forum && item.isTopic) actions.append(element("span", "Вместе с темой скроются все ответы."));
    }
    card.append(element("p", item.text, "ec-text"), actions);
    return card;
  }

  function draw(data) {
    filters.replaceChildren(...Object.entries(labels).map(([key, title]) => {
      const tab = button(title, () => update(key, [null]), "ec-filter");
      tab.dataset.filter = key;
      if (key === "reported" && data.counts[key]) tab.classList.add("ec-attention");
      tab.setAttribute("aria-pressed", String(key === filter));
      tab.append(element("span", count(data.counts[key])));
      return tab;
    }));
    const hint = element("p", "Сначала новые · Екатеринбург (UTC+5)", "ec-hint");
    results.replaceChildren(hint, ...data.items.map(comment));
    if (!data.items.length) {
      const box = element("section", null, "empty-state");
      const [headline, subtitle] = empty[filter];
      box.append(element("h2", headline), element("p", subtitle));
      results.replaceChildren(box);
    }
    if (cursors.length > 1 || data.next) {
      const pages = element("nav", null, "ec-pages");
      pages.setAttribute("aria-label", "Страницы " + scope);
      if (cursors.length > 1) pages.append(button("← Новее", () => update(filter, cursors.slice(0, -1))));
      pages.append(element("span", "Стр. " + cursors.length));
      if (data.next) pages.append(button("Старее →", () => update(filter, [...cursors, data.next])));
      results.append(pages);
    }
  }

  async function request(url, change) {
    const options = { cache: "no-store", credentials: "same-origin", signal: AbortSignal.timeout(20000) };
    if (change) Object.assign(options, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
    });
    const res = await fetch(url, options);
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw Object.assign(new Error(), { status: res.status, reason: data?.error });
    }
    return res.json();
  }

  async function update(key, pages, change, card) {
    if (busy) return;
    busy = true;
    const position = [...results.querySelectorAll(".ec-item")].indexOf(card);
    const paging = pages.length !== cursors.length;
    const focusFilter = paging || filters.contains(document.activeElement);
    const focusRefresh = document.activeElement === refresh;
    const toggle = state => root.querySelectorAll("button").forEach(el => { el.disabled = state; });
    toggle(true);
    results.setAttribute("aria-busy", "true");
    feedback.textContent = change ? "Сохраняем решение…" : "Загружаем " + subject + "…";
    let success = "";
    try {
      if (change) {
        await request(api, { action: change.action, id: change.item.id });
        success = notice(change.action, change.item);
      }
      const load = () => request(api + "&filter=" + key + (pages.at(-1) ? "&before=" + pages.at(-1) : ""));
      let data = await load();
      if (!data.items.length && pages.length > 1) {
        pages = [null];
        data = await load();
      }
      filter = key;
      cursors = pages;
      history.replaceState(null, "", "/editor?section=" + section + "&filter=" + filter);
      draw(data);
      feedback.textContent = success;
      toggle(false);
      const selected = filters.querySelector('[aria-pressed="true"]');
      if (card) {
        const cards = results.querySelectorAll(".ec-item");
        (cards[position] || cards[cards.length - 1] || selected).focus();
      } else if (focusFilter) selected.focus();
      else if (focusRefresh) refresh.focus();
      if (paging) filters.scrollIntoView({ block: "start" });
    } catch (error) {
      filters.replaceChildren();
      results.replaceChildren();
      feedback.textContent = success;
      const box = element("section", null, "empty-state");
      box.setAttribute("role", "alert");
      if (error.status === 401) {
        const login = element("a", "Войти через X", "button primary");
        login.href = "/api/auth/x?returnTo=%2Fadmin";
        box.append(element("h2", "Войдите как администратор"), login);
      } else if (error.status === 403) {
        box.append(element("h2", "Нет доступа к редакции"));
      } else {
        const title = change && !success ? "Не удалось подтвердить действие" : "Не удалось загрузить " + subject;
        box.append(element("h2", title), element("p", error.reason || "Обновите список, чтобы проверить текущее состояние."));
      }
      results.append(box);
    } finally {
      toggle(false);
      results.removeAttribute("aria-busy");
      busy = false;
    }
  }
  refresh.addEventListener("click", () => update(filter, [null]));
  update(filter, cursors);
})();
