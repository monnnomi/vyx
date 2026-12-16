"use strict";
(() => {
  const account = document.querySelector("[data-reader-login]");
  if (!account) return;
  const section = document.querySelector("[data-discussion]");
  const article = section?.dataset.discussion;
  const articleLikes = document.querySelectorAll("[data-article-like]");
  const jump = document.querySelector("[data-comment-link]");
  const endpoint = "/api/comments";
  let changes, pendingSession = false;
  try {
    changes = new BroadcastChannel("vyx-reader-session");
    changes.onmessage = () => {
      pendingSession = true;
      if (!writing) document.querySelector(".reader-dialog[data-sign-out][open]")?.close();
      syncSession();
    };
  } catch { /* The server also checks the active author at submission. */ }
  let user = null, reply = null, next = null, revision = 0, ready = false, writing = false;

  function syncSession() {
    if (pendingSession && !writing && !document.querySelector(".reader-dialog[open]")) refresh();
  }

  function element(tag, classes, text) {
    const node = document.createElement(tag);
    if (classes) node.className = classes;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(label, click, classes = "rc-action") {
    const node = element("button", classes, label);
    node.type = "button";
    node.addEventListener("click", click);
    return node;
  }
  async function request(payload, query = "") {
    let response, data;
    try {
      response = await fetch(endpoint + query, {
        mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error",
        referrerPolicy: "origin", signal: AbortSignal.timeout?.(20000),
        ...(payload && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }),
      });
      data = await response.json();
    } catch {
      throw new Error("Не удалось получить ответ от VYX. Проверьте соединение и обновите данные.");
    }
    if (!response.ok) throw Object.assign(new Error(data.error || "Запрос не выполнен."), { status: response.status });
    return data;
  }

  // Dialogs are built on demand. Closing one also discards its password field.
  function modal(title, submitLabel, action) {
    const dialog = element("dialog", "reader-dialog");
    dialog.setAttribute("aria-labelledby", "reader-heading");
    const form = element("form");
    form.method = "post";
    const titleNode = element("h2", "", title);
    titleNode.id = "reader-heading";
    const dismiss = button("×", () => dialog.close(), "rc-close");
    dismiss.setAttribute("aria-label", "Закрыть");
    const body = element("div", "rc-fields");
    const error = element("p", "rc-error");
    error.setAttribute("role", "alert");
    const submit = element("button", "button primary", submitLabel);
    submit.type = "submit";
    const footer = element("div", "rc-footer");
    form.append(dismiss, titleNode, body, error, submit, footer);
    dialog.append(form);
    document.body.append(dialog);
    dialog.onclose = () => {
      dialog.remove();
      syncSession();
    };
    dialog.oncancel = event => { if (submit.disabled) event.preventDefault(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (writing) return;
      writing = true;
      error.textContent = "";
      const buttons = [...form.querySelectorAll("button")];
      buttons.forEach(b => b.disabled = true);
      try {
        const focus = await action();
        dialog.close();
        focus?.focus();
      } catch (e) {
        error.textContent = e.message;
      } finally {
        writing = false;
        buttons.forEach(b => b.disabled = false);
        if (section) updateForm();
        syncSession();
      }
    };
    return { dialog, body, footer };
  }

  function showAccount(register = false) {
    if (writing) return;
    if (!ready) return refresh().then(() => { if (ready) showAccount(register); });
    const signOut = user?.login;
    const action = signOut ? "logout" : register ? "register" : "login";
    const { dialog, body, footer } = modal(
      signOut ? "Ваш аккаунт" : register ? "Регистрация в VYX" : "Вход в VYX",
      signOut ? "Выйти" : register ? "Создать аккаунт" : "Войти",
      async () => {
        const credentials = signOut ? { asLogin: signOut } : {
          login: body.querySelector("[name=login]").value.trim(),
          password: body.querySelector("[name=password]").value,
        };
        const data = await request({ action, ...credentials });
        identity(data.user);
        changes?.postMessage("refresh");
        await refresh();
        if (data.user && !user) {
          const note = register ? "Аккаунт создан. " : "";
          throw new Error(note + "Чтобы войти, разрешите сайту VYX сохранять файлы cookie.");
        }
      },
    );
    if (signOut) {
      dialog.dataset.signOut = "";
      body.append(element("p", "rc-name", user.login), element("p", "rc-hint", "После выхода можно комментировать как гость."));
    } else {
      body.innerHTML = `
        <label>Логин<input name="login" required minlength="3" maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label>Пароль<input name="password" type="password" required minlength="10" maxlength="128"></label>
      `;
      const login = body.querySelector("[name=login]");
      const pass = body.querySelector("[name=password]");
      if (register) {
        login.autofocus = true;
        pass.autocomplete = "new-password";
        const hint = element("p", "rc-hint", "От 3 до 24 знаков. Начните с буквы. Можно использовать кириллицу или латиницу, цифры, дефис и подчёркивание.");
        hint.id = "rc-login-help";
        body.querySelector("label").after(hint);
        login.setAttribute("aria-describedby", hint.id);
        const info = element("p", "rc-hint", "От 10 до 128 символов. Сохраните пароль. Восстановления по почте нет.");
        info.id = "rc-password-help";
        pass.setAttribute("aria-describedby", info.id);
        body.append(info);
      } else {
        // Keep saved credentials for other VYX forms out of the initial dialog.
        // The close button takes initial focus. Tab or a tap enables normal input.
        login.form.autocomplete = login.autocomplete = pass.autocomplete = "off";
        login.readOnly = pass.readOnly = true;
        function startEntry() {
          if (!login.readOnly) return;
          login.value = pass.value = "";
          login.readOnly = pass.readOnly = false;
        }
        for (const input of [login, pass]) {
          input.addEventListener("pointerdown", startEntry, { once: true });
          input.addEventListener("focus", startEntry, { once: true });
        }
        // Read-only inputs do not participate in native required-field checks.
        login.form.querySelector("[type=submit]").addEventListener("click", startEntry, { once: true });
      }
      const reveal = button("Показать пароль", () => {
        pass.type = pass.type === "password" ? "text" : "password";
        reveal.textContent = pass.type === "password" ? "Показать пароль" : "Скрыть пароль";
      });
      body.append(reveal);
      footer.append(button(register ? "Уже есть аккаунт? Войти" : "Зарегистрироваться", () => {
        dialog.close();
        showAccount(!register);
      }));
      if (section) footer.append(button("Продолжить как гость", () => {
        dialog.close();
        field.focus();
      }));
    }
    dialog.showModal();
  }

  account.hidden = false;
  account.setAttribute("aria-haspopup", "dialog");
  account.onclick = () => showAccount();
  document.addEventListener("vyx:login", async event => {
    // A fast click may precede the initial session lookup. A member can already
    // continue in the forum composer when refresh() announces their identity.
    if (!ready) await refresh();
    if (ready && !user && !document.querySelector(".reader-dialog[open]"))
      showAccount(Boolean(event.detail?.register));
  });
  document.addEventListener("vyx:refresh", () => refresh());
  let field, send, speaker, message, status, list, more, count, retry, quote;

  function identity(value) {
    if (section && value?.login !== user?.login) {
      list.replaceChildren();
      articleLikes.forEach(node => node.hidden = true);
      clearLikeError();
    }
    user = value;
    account.textContent = user ? user.login : "Войти";
    account.title = user ? "Аккаунт · " + user.login : "Вход или регистрация";
    account.classList.toggle("is-member", Boolean(user));
    account.dataset.readerReady = "true";
    document.dispatchEvent(new CustomEvent("vyx:reader", { detail: { user } }));
    if (!section) return;
    section.querySelector(".rc-cookie-note").hidden = !!user || navigator.cookieEnabled !== false;
    speaker.replaceChildren(avatar(user?.login, !user), element("strong", "rc-name", user?.login || "Гость"));
    if (user) {
      speaker.append(button("Аккаунт", () => showAccount()));
    } else {
      speaker.append(button("Войти", () => showAccount()), button("Регистрация", () => showAccount(true)));
    }
  }

  function avatar(name, guest) {
    const icon = element("span", "rc-avatar");
    icon.setAttribute("aria-hidden", "true");
    if (guest) {
      icon.classList.add("is-guest");
      icon.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 6 0 0 1 15 0"/></svg>';
    } else {
      icon.textContent = name.slice(0, 1).toUpperCase();
    }
    return icon;
  }

  function setReply(item) {
    reply = item;
    quote.hidden = !item;
    quote.replaceChildren();
    if (item) quote.append(element("span", "", "Ответ для " + item.author), button("Отменить", () => {
      setReply(null);
      field.focus();
    }));
    send.textContent = item ? "Ответить" : "Отправить";
  }
  function notice(text, bad = false) {
    message.classList.toggle("rc-error", bad);
    message.textContent = text;
  }

  function clearLikeError() {
    document.querySelector(".rc-like-error")?.remove();
  }

  function setLikesBusy(busy) {
    for (const node of document.querySelectorAll(".rc-like")) node.disabled = busy;
  }

  function renderLike(node, { liked, likes }, animate = false) {
    if (!Number.isSafeInteger(likes) || typeof liked !== "boolean") {
      node.hidden = true;
      return;
    }
    if (!node.querySelector(".rc-like-count")) {
      const comment = node.hasAttribute("data-comment-like");
      node.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round"><path d="M12 20.7C10.7 19.65 2.25 14.15 2.25 8.65A5.35 5.35 0 0 1 12 5.6a5.35 5.35 0 0 1 9.75 3.05C21.75 14.15 13.3 19.65 12 20.7Z"/></svg>';
      if (node.hasAttribute("data-like-footer")) node.append("Нравится");
      node.append(element("span", "rc-like-count"));
      node.setAttribute("aria-label", comment ? "Нравится комментарий" : "Нравится материал");
      node.onclick = () => toggleLike(node);
    }
    const number = likes.toLocaleString("ru-RU");
    node.querySelector(".rc-like-count").textContent = number;
    node.setAttribute("aria-pressed", String(liked));
    node.setAttribute("aria-description", "Отметок «Нравится» — " + number);
    node.title = liked ? "Снять отметку «Нравится»" : "Нравится";
    node.classList.toggle("rc-like-pop", animate && liked);
    node.hidden = false;
  }

  async function toggleLike(node) {
    if (writing || !ready || node.disabled) return;
    const id = Number(node.dataset.commentLike) || undefined;
    const payload = {
      action: "like", article, id, liked: node.getAttribute("aria-pressed") !== "true", asLogin: user?.login ?? null,
    };
    const focused = document.activeElement === node;
    writing = true;
    setLikesBusy(true);
    more.disabled = true;
    updateForm();
    clearLikeError();
    try {
      // On a first guest action, confirm that the browser retained the session.
      let data = await request(payload);
      if (data.needsSession) data = await request(payload);
      if (data.needsSession) throw new Error("Чтобы ставить лайки, разрешите сайту VYX сохранять файлы cookie.");
      if (id) renderLike(node, data, true);
      else articleLikes.forEach(target => renderLike(target, data, true));
    } catch (e) {
      if ([401, 403, 404, 409].includes(e.status)) await refresh();
      const target = id ? list.querySelector('[data-comment-like="' + id + '"]') : node;
      const error = element("span", "rc-error rc-like-error", e.message);
      error.setAttribute("role", "alert");
      (target?.parentElement || speaker).append(error);
      if (!target) error.scrollIntoView({ block: "nearest" });
    } finally {
      writing = false;
      setLikesBusy(false);
      more.disabled = false;
      updateForm();
      if (focused && document.activeElement === document.body) node.focus({ preventScroll: true });
      syncSession();
    }
  }

  function confirmAction(item) {
    if (writing) return;
    const deleting = item.mine;
    const { dialog, body, footer } = modal(
      deleting ? "Удалить комментарий?" : "Пожаловаться на комментарий?",
      deleting ? "Удалить" : "Отправить жалобу",
      async () => {
        await request({ action: deleting ? "delete" : "report", article, id: item.id });
        if (deleting && reply?.id === item.id) setReply(null);
        await refresh();
        notice(deleting ? "Комментарий удалён." : "Жалоба отправлена в редакцию.");
        return message;
      },
    );
    body.append(element("p", "rc-summary", item.text), element("p", "rc-hint",
      deleting ? "Комментарий исчезнет из обсуждения." : "Редакция проверит сообщение."));
    const cancel = button("Отмена", () => dialog.close());
    cancel.autofocus = true;
    footer.append(cancel);
    dialog.showModal();
  }

  const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });
  function comment(item) {
    const row = element("li", "rc-item");
    const head = element("div", "rc-byline");
    const time = element("time", "", date.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    head.append(element("strong", "rc-name", item.author));
    if (item.mine) head.append(element("span", "rc-mine", "Вы"));
    head.append(time);
    const main = element("div", "rc-body");
    main.append(head);
    if (item.replyTo) {
      const excerpt = element("blockquote", "rc-excerpt");
      excerpt.append(element("strong", "", item.replyTo.author), element("span", "", item.replyTo.text));
      main.append(excerpt);
    }
    const actions = element("div", "rc-row rc-item-actions");
    const like = element("button", "rc-like");
    like.type = "button";
    like.dataset.commentLike = item.id;
    renderLike(like, item);
    actions.append(like);
    actions.append(button("Ответить", () => {
      if (writing) return;
      setReply(item);
      field.focus();
      quote.scrollIntoView({ block: "nearest" });
    }));
    actions.append(item.reported ? element("span", "", "Жалоба отправлена")
      : button(item.mine ? "Удалить" : "Пожаловаться", () => confirmAction(item), "rc-action rc-minor"));
    main.append(element("p", "rc-text", item.text), actions);
    row.append(avatar(item.author, item.guest), main);
    return row;
  }

  async function refresh(before = null) {
    pendingSession = false;
    const version = ++revision;
    const query = article ? "?article=" + encodeURIComponent(article) + (before ? "&before=" + before : "") : "";
    if (section) {
      setLikesBusy(true);
      more.disabled = true;
      retry.hidden = true;
    }
    try {
      const data = await request(null, query);
      if (version !== revision) return;
      if (before && user?.login !== data.user?.login) return refresh();
      ready = true;
      identity(data.user);
      if (!section) return;
      articleLikes.forEach(node => renderLike(node, data));
      const number = data.total.toLocaleString("ru-RU");
      count.textContent = number;
      if (jump) jump.textContent = "Комментарии · " + number;
      const rows = data.items.map(comment);
      if (before) list.append(...rows);
      else list.replaceChildren(...rows);
      status.textContent = data.total ? "" : "Пока нет комментариев. Начните обсуждение.";
      next = data.next;
      more.hidden = !next;
      more.disabled = false;
      if (before && rows.length) rows[0].querySelector("button")?.focus({ preventScroll: true });
      updateForm();
    } catch (e) {
      if (version !== revision) return;
      if (!section) {
        account.textContent = "Повторить вход";
        account.title = e.message;
        return;
      }
      status.textContent = e.message;
      retry.hidden = false;
      more.hidden = true;
    } finally {
      if (section && version === revision) setLikesBusy(false);
    }
  }

  function updateForm() {
    send.disabled = !ready || !field.value.trim() || writing;
    section.querySelector(".rc-counter").textContent = field.value.length + " / 2000";
  }
  if (section) {
    section.innerHTML = `
      <h2>Комментарии <span class="rc-count"></span></h2>
      <form class="rc-composer" method="post">
        <div class="rc-row rc-speaker"></div>
        <p class="rc-hint rc-cookie-note" hidden>Браузер блокирует cookie. После отправки вы не сможете удалить гостевой комментарий.</p>
        <div class="rc-row rc-reply" hidden></div>
        <textarea rows="3" required maxlength="2000" aria-label="Ваш комментарий"
          aria-describedby="rc-guidance" placeholder="Напишите комментарий…"></textarea>
        <div class="rc-row rc-controls">
          <span id="rc-guidance">Без ссылок и рекламы</span>
          <span class="rc-counter"></span>
          <button type="submit" class="button primary" disabled>Отправить</button>
        </div>
      </form>
      <p class="rc-message" role="status" tabindex="-1"></p>
      <p class="rc-status" role="status">Загружаем комментарии…</p>
      <button class="button secondary rc-retry" type="button" hidden>Обновить комментарии</button>
      <ul class="rc-list"></ul>
      <button class="button secondary rc-more" type="button" hidden>Показать ещё</button>
    `;
    const find = selector => section.querySelector(selector);
    field = find("textarea");
    send = find("[type=submit]");
    speaker = find(".rc-speaker");
    quote = find(".rc-reply");
    message = find(".rc-message");
    status = find(".rc-status");
    count = find(".rc-count");
    list = find(".rc-list");
    more = find(".rc-more");
    retry = find(".rc-retry");
    more.onclick = () => refresh(next);
    retry.onclick = () => refresh();
    field.oninput = () => {
      updateForm();
      notice("");
    };
    field.onkeydown = event => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing && !send.disabled) {
        event.preventDefault();
        field.form.requestSubmit();
      }
    };
    field.form.onsubmit = async event => {
      event.preventDefault();
      const text = field.value.trim();
      if (writing || !ready || !text) return;
      writing = field.readOnly = true;
      updateForm();
      notice("Отправляем…");
      try {
        await request({ action: "add", article, text, parent: reply?.id, asLogin: user?.login ?? null });
        field.value = "";
        setReply(null);
        notice("Комментарий опубликован.");
        await refresh();
        message.focus();
      } catch (e) {
        notice(e.message, true);
        if ([401, 403, 404, 409].includes(e.status)) await refresh();
      } finally {
        writing = field.readOnly = false;
        updateForm();
        syncSession();
      }
    };
    updateForm();
  }
  refresh();
  window.addEventListener("pageshow", event => { if (event.persisted) refresh(); });
})();
