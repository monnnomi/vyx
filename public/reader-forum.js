"use strict";
(() => {
  const page = document.querySelector("[data-forum]");
  const account = document.querySelector("[data-reader-login]");
  if (!page || !account) return;
  const english = document.documentElement.lang === "en";
  const tr = (ru, en) => english ? en : ru;

  const topic = Number(page.dataset.topic);
  const composer = page.querySelector("[data-compose]");
  const confirm = page.querySelector("[data-confirm]");
  const access = page.querySelector("[data-access]");
  const status = page.querySelector("[data-status]");
  const start = page.querySelectorAll("[data-open]");
  const posts = page.querySelectorAll("[data-post]");
  const text = composer.querySelector("textarea");
  const length = composer.querySelector("[data-length]");
  const reported = new Set();
  let login = null, pending = false, writing = false, current = null, draftAuthor = null;
  // Cached pages can contain deleted or moderated posts and disabled submission controls.
  window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });

  function compose() {
    pending = false;
    if (writing || composer.open || !login) return;
    if (draftAuthor && draftAuthor !== login) composer.querySelector("form").reset();
    draftAuthor = login;
    composer.querySelector("[data-writer]").textContent = login;
    composer.querySelector('[role="alert"]').textContent = "";
    length.textContent = text.value.length + " / 4000";
    composer.showModal();
  }

  function signIn(register = false) {
    if (login) return compose();
    pending = true;
    document.dispatchEvent(new CustomEvent("vyx:login", { detail: { register } }));
  }

  // The account dialog can switch from login to registration without ending the intent.
  document.addEventListener("close", event => {
    if (!pending || !event.target.matches?.(".reader-dialog") ||
        document.querySelector(".reader-dialog[open]")) return;
    if (login) compose();
    else pending = false;
  }, true);

  function updatePost(post) {
    const button = post.querySelector("[data-post-action]");
    const mine = post.dataset.author === login;
    const sent = reported.has(post);
    button.hidden = !login || sent;
    button.textContent = mine ? tr("Удалить", "Delete") : tr("Пожаловаться", "Report");
    post.querySelector('[role="status"]').textContent = sent ? tr("Жалоба отправлена в редакцию.", "Report sent to the editors.") : "";
  }

  function identify(value) {
    if (value !== login) {
      reported.clear();
      if (composer.open || confirm.open) {
        composer.close();
        confirm.close();
        status.textContent = tr("Аккаунт изменился. Проверьте имя перед публикацией.", "Your account has changed. Check your username before posting.");
      }
    }
    login = value;
    access.hidden = !!login;
    posts.forEach(updatePost);
    if (login && pending && !document.querySelector(".reader-dialog[open]")) compose();
  }
  document.addEventListener("vyx:reader", event => identify(event.detail?.user?.login ?? null));
  if (account.hasAttribute("data-reader-ready")) {
    identify(account.classList.contains("is-member") ? account.textContent : null);
  } else access.hidden = false;
  start.forEach(node => {
    node.hidden = false;
    node.onclick = () => signIn();
  });
  page.querySelector("[data-sign-in]").onclick = () => signIn();
  page.querySelector("[data-register]").onclick = () => signIn(true);
  text.oninput = () => { length.textContent = text.value.length + " / 4000"; };

  for (const post of posts) {
    post.querySelector("[data-post-action]").onclick = () => {
      if (!login || writing) return;
      const mine = post.dataset.author === login;
      const id = Number(post.dataset.post);
      const object = id === topic ? tr("тему", "topic") : tr("ответ", "reply");
      current = { post, id, action: mine ? "delete" : "report" };
      confirm.querySelector("h2").textContent = (mine ? tr("Удалить ", "Delete this ") : tr("Пожаловаться на ", "Report this ")) + object + "?";
      confirm.querySelector("[data-reason]").textContent = !mine ? tr("Редакция проверит сообщение.", "Our editors will review this post.")
        : id === topic ? tr("Тема и все ответы будут удалены без возможности восстановления.", "This permanently deletes the topic and all its replies.")
        : tr("Ответ будет удалён без возможности восстановления.", "This permanently deletes your reply.");
      confirm.querySelector('[role="alert"]').textContent = "";
      confirm.querySelector('[type="submit"]').textContent = mine ? tr("Удалить", "Delete") : tr("Отправить жалобу", "Send report");
      confirm.showModal();
    };
  }

  function payload(form) {
    if (form.closest("dialog") === confirm) return { action: current.action, id: current.id };
    const fields = form.elements;
    if (topic) return { action: "reply", topic, text: text.value.trim() };
    return { action: "create", board: fields.namedItem("board").value,
      title: fields.namedItem("title").value.trim(), text: text.value.trim() };
  }

  function go(path) {
    if (typeof path !== "string" || !/^\/forum\/(?:[a-z]+|t\/\d+)(?:\?page=\d+)?(?:#post-\d+)?$/.test(path))
      throw new Error(tr("Публикация обработана. Обновите страницу для проверки результата.", "Request processed. Refresh the page to see the result."));
    if (english) path = "/en" + path;
    const url = new URL(path, location.origin);
    if (url.pathname === location.pathname && url.search === location.search) {
      // A hash-only navigation would leave the old server-rendered reply list on screen.
      history.replaceState(null, "", path);
      location.reload();
    } else location.assign(path);
  }

  for (const dialog of [composer, confirm]) {
    const form = dialog.querySelector("form");
    const error = form.querySelector('[role="alert"]');
    dialog.querySelector("[data-close]").onclick = () => dialog.close();
    dialog.oncancel = event => { if (writing) event.preventDefault(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (writing || !login) return;
      const body = { ...payload(form), asLogin: login };
      writing = true;
      error.textContent = "";
      for (const control of form.elements) control.disabled = true;
      let leaving = false;
      try {
        const response = await fetch("/api/forum", {
          method: "POST", mode: "same-origin", credentials: "same-origin", redirect: "error", cache: "no-store",
          headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout?.(20000),
          body: JSON.stringify(body),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          error.textContent = english ? window.VYXReaderError?.(data.error) || "Please try again." : data.error || "Действие не выполнено. Попробуйте ещё раз.";
          if (response.status === 401 || response.status === 409)
            document.dispatchEvent(new CustomEvent("vyx:refresh"));
          return;
        }
        if (body.action === "report") {
          dialog.close();
          if (login === body.asLogin) {
            reported.add(current.post);
            updatePost(current.post);
          }
        } else {
          form.reset();
          dialog.close();
          go(data.path);
          leaving = true;
        }
      } catch {
        const target = dialog.open ? error : status;
        target.textContent = tr("Не удалось подтвердить результат. Проверьте соединение и обновите страницу.", "Couldn’t confirm the result. Check your connection and refresh the page.");
      } finally {
        if (!leaving) {
          writing = false;
          for (const control of form.elements) control.disabled = false;
        }
      }
    };
  }
})();
