"use strict";
(() => {
  const account = document.querySelector("[data-reader-login]");
  if (!account) return;
  const english = document.documentElement.lang === "en";
  const tr = (ru, en) => english ? en : ru;
  const locale = tr("ru-RU", "en-US");
  // Only the generated guest alias is language dependent.
  const author = name => english ? name.replace(/^Гость ([A-F0-9]{6})$/, "Guest $1") : name;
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
      throw new Error(tr("Не удалось получить ответ от VYX. Проверьте соединение и обновите данные.", "VYX didn’t respond. Check your connection and refresh the page."));
    }
    if (!response.ok) {
      const message = english ? window.VYXReaderError?.(data.error) || "Request failed." : data.error || "Запрос не выполнен.";
      throw Object.assign(new Error(message), { status: response.status });
    }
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
    dismiss.setAttribute("aria-label", tr("Закрыть", "Close"));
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
      signOut ? tr("Ваш аккаунт", "Your account") : register ? tr("Регистрация в VYX", "Create a VYX account") : tr("Вход в VYX", "Sign in to VYX"),
      signOut ? tr("Выйти", "Sign out") : register ? tr("Создать аккаунт", "Create account") : tr("Войти", "Sign in"),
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
          const note = register ? tr("Аккаунт создан. ", "Account created. ") : "";
          throw new Error(note + tr("Чтобы войти, разрешите сайту VYX сохранять файлы cookie.", "Allow cookies on VYX to sign in."));
        }
      },
    );
    if (signOut) {
      dialog.dataset.signOut = "";
      body.append(element("p", "rc-name", user.login), element("p", "rc-hint", tr("После выхода можно комментировать как гость.", "You can still comment as a guest after signing out.")));
    } else {
      body.innerHTML = `
        <label>${tr("Логин", "Username")}<input name="login" required minlength="3" maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
        <label>${tr("Пароль", "Password")}<input name="password" type="password" required minlength="10" maxlength="128"></label>
      `;
      const login = body.querySelector("[name=login]");
      const pass = body.querySelector("[name=password]");
      if (register) {
        login.autofocus = true;
        pass.autocomplete = "new-password";
        const hint = element("p", "rc-hint", tr("От 3 до 24 знаков. Начните с буквы. Можно использовать кириллицу или латиницу, цифры, дефис и подчёркивание.",
          "Use 3–24 characters, starting with a letter. Choose either Latin or Cyrillic letters. Digits, hyphens and underscores are allowed."));
        hint.id = "rc-login-help";
        body.querySelector("label").after(hint);
        login.setAttribute("aria-describedby", hint.id);
        const info = element("p", "rc-hint", tr("От 10 до 128 символов. Сохраните пароль. Восстановления по почте нет.",
          "Use 10–128 characters. Save your password. Email recovery is unavailable."));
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
      const reveal = button(tr("Показать пароль", "Show password"), () => {
        pass.type = pass.type === "password" ? "text" : "password";
        reveal.textContent = pass.type === "password" ? tr("Показать пароль", "Show password") : tr("Скрыть пароль", "Hide password");
      });
      body.append(reveal);
      footer.append(button(register ? tr("Уже есть аккаунт? Войти", "Already have an account? Sign in") : tr("Зарегистрироваться", "Sign up"), () => {
        dialog.close();
        showAccount(!register);
      }));
      if (section) footer.append(button(tr("Продолжить как гость", "Continue as guest"), () => {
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
    account.textContent = user ? user.login : tr("Войти", "Sign in");
    account.title = user ? tr("Аккаунт · ", "Account · ") + user.login : tr("Вход или регистрация", "Sign in or sign up");
    account.classList.toggle("is-member", Boolean(user));
    account.dataset.readerReady = "true";
    document.dispatchEvent(new CustomEvent("vyx:reader", { detail: { user } }));
    if (!section) return;
    section.querySelector(".rc-cookie-note").hidden = !!user || navigator.cookieEnabled !== false;
    speaker.replaceChildren(avatar(user?.login, !user), element("strong", "rc-name", user?.login || tr("Гость", "Guest")));
    if (user) {
      speaker.append(button(tr("Аккаунт", "Account"), () => showAccount()));
    } else {
      speaker.append(button(tr("Войти", "Sign in"), () => showAccount()), button(tr("Регистрация", "Sign up"), () => showAccount(true)));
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
    if (item) quote.append(element("span", "", tr("Ответ для ", "Replying to ") + author(item.author)), button(tr("Отменить", "Cancel"), () => {
      setReply(null);
      field.focus();
    }));
    send.textContent = item ? tr("Ответить", "Reply") : tr("Отправить", "Post comment");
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
      if (node.hasAttribute("data-like-footer")) node.append(tr("Нравится", "Like"));
      node.append(element("span", "rc-like-count"));
      node.setAttribute("aria-label", comment ? tr("Нравится комментарий", "Like comment") : tr("Нравится материал", "Like article"));
      node.onclick = () => toggleLike(node);
    }
    const number = likes.toLocaleString(locale);
    node.querySelector(".rc-like-count").textContent = number;
    node.setAttribute("aria-pressed", String(liked));
    node.setAttribute("aria-description", tr("Отметок «Нравится» — ", "Likes · ") + number);
    node.title = liked ? tr("Снять отметку «Нравится»", "Unlike") : tr("Нравится", "Like");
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
      if (data.needsSession) throw new Error(tr("Чтобы ставить лайки, разрешите сайту VYX сохранять файлы cookie.", "Allow cookies on VYX to like articles and comments."));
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
      deleting ? tr("Удалить комментарий?", "Delete this comment?") : tr("Пожаловаться на комментарий?", "Report this comment?"),
      deleting ? tr("Удалить", "Delete") : tr("Отправить жалобу", "Send report"),
      async () => {
        await request({ action: deleting ? "delete" : "report", article, id: item.id });
        if (deleting && reply?.id === item.id) setReply(null);
        await refresh();
        notice(deleting ? tr("Комментарий удалён.", "Comment deleted.") : tr("Жалоба отправлена в редакцию.", "Report sent to the editors."));
        return message;
      },
    );
    body.append(element("p", "rc-summary", item.text), element("p", "rc-hint",
      deleting ? tr("Комментарий исчезнет из обсуждения.", "Your comment will disappear from the discussion.") : tr("Редакция проверит сообщение.", "Our editors will review this comment.")));
    const cancel = button(tr("Отмена", "Cancel"), () => dialog.close());
    cancel.autofocus = true;
    footer.append(cancel);
    dialog.showModal();
  }

  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  function comment(item) {
    const row = element("li", "rc-item");
    const head = element("div", "rc-byline");
    const time = element("time", "", date.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    head.append(element("strong", "rc-name", author(item.author)));
    if (item.mine) head.append(element("span", "rc-mine", tr("Вы", "You")));
    head.append(time);
    const main = element("div", "rc-body");
    main.append(head);
    if (item.replyTo) {
      const excerpt = element("blockquote", "rc-excerpt");
      excerpt.append(element("strong", "", author(item.replyTo.author)), element("span", "", item.replyTo.text));
      main.append(excerpt);
    }
    const actions = element("div", "rc-row rc-item-actions");
    const like = element("button", "rc-like");
    like.type = "button";
    like.dataset.commentLike = item.id;
    renderLike(like, item);
    actions.append(like);
    actions.append(button(tr("Ответить", "Reply"), () => {
      if (writing) return;
      setReply(item);
      field.focus();
      quote.scrollIntoView({ block: "nearest" });
    }));
    actions.append(item.reported ? element("span", "", tr("Жалоба отправлена", "Reported"))
      : button(item.mine ? tr("Удалить", "Delete") : tr("Пожаловаться", "Report"), () => confirmAction(item), "rc-action rc-minor"));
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
      const number = data.total.toLocaleString(locale);
      count.textContent = number;
      if (jump) jump.textContent = tr("Комментарии · ", "Comments · ") + number;
      const rows = data.items.map(comment);
      if (before) list.append(...rows);
      else list.replaceChildren(...rows);
      status.textContent = data.total ? "" : tr("Пока нет комментариев. Начните обсуждение.", "No comments yet. Start the discussion.");
      next = data.next;
      more.hidden = !next;
      more.disabled = false;
      if (before && rows.length) rows[0].querySelector("button")?.focus({ preventScroll: true });
      updateForm();
    } catch (e) {
      if (version !== revision) return;
      if (!section) {
        account.textContent = tr("Повторить вход", "Try again");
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
      <h2>${tr("Комментарии", "Comments")} <span class="rc-count"></span></h2>
      <form class="rc-composer" method="post">
        <div class="rc-row rc-speaker"></div>
        <p class="rc-hint rc-cookie-note" hidden>${tr("Браузер блокирует cookie. После отправки вы не сможете удалить гостевой комментарий.", "Your browser blocks cookies. You won’t be able to delete a guest comment after posting it.")}</p>
        <div class="rc-row rc-reply" hidden></div>
        <textarea rows="3" required maxlength="2000" aria-label="${tr("Ваш комментарий", "Your comment")}"
          aria-describedby="rc-guidance" placeholder="${tr("Напишите комментарий…", "Write a comment…")}"></textarea>
        <div class="rc-row rc-controls">
          <span id="rc-guidance">${tr("Без ссылок и рекламы", "No links or ads")}</span>
          <span class="rc-counter"></span>
          <button type="submit" class="button primary" disabled>${tr("Отправить", "Post comment")}</button>
        </div>
      </form>
      <p class="rc-message" role="status" tabindex="-1"></p>
      <p class="rc-status" role="status">${tr("Загружаем комментарии…", "Loading comments…")}</p>
      <button class="button secondary rc-retry" type="button" hidden>${tr("Обновить комментарии", "Reload comments")}</button>
      <ul class="rc-list"></ul>
      <button class="button secondary rc-more" type="button" hidden>${tr("Показать ещё", "Show more")}</button>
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
      notice(tr("Отправляем…", "Posting…"));
      try {
        await request({ action: "add", article, text, parent: reply?.id, asLogin: user?.login ?? null });
        field.value = "";
        setReply(null);
        notice(tr("Комментарий опубликован.", "Comment posted."));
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
