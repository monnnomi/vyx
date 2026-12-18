"use strict";
(() => {
  const root = document.documentElement;
  const tr = (ru, en) => root.lang === "en" ? en : ru;
  try {
    root.dataset.theme = localStorage.getItem("vyx-editorial-theme") || "dark";
  } catch {}
  const notify = (message) => {
    const box = document.querySelector(".toast");
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
    setTimeout(() => {
      box.hidden = true;
    }, 3000);
  };
  if (window.matchMedia("(max-width:768px)").matches)
    document.querySelector(".toc details")?.removeAttribute("open");
  const menu = document.querySelector("#site-navigation"),
    toggle = document.querySelector(".menu-toggle");
  const closeMenu = () => {
    menu?.classList.remove("is-open");
    toggle?.setAttribute("aria-expanded", "false");
    document.body.classList.remove("menu-open");
  };
  toggle?.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    menu.classList.toggle("is-open", open);
    document.body.classList.toggle("menu-open", open);
    if (open) menu.querySelector("a")?.focus();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMenu();
      toggle?.focus();
    }
    if (event.key === "Tab" && menu?.classList.contains("is-open")) {
      const items = [...menu.querySelectorAll("a"), toggle];
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        toggle.focus();
      } else if (!event.shiftKey && document.activeElement === toggle) {
        event.preventDefault();
        items[0].focus();
      }
    }
  });
  window.matchMedia("(min-width:769px)").addEventListener("change", closeMenu);
  for (const button of document.querySelectorAll("[data-save]")) {
    try {
      button.setAttribute(
        "aria-pressed",
        String(
          JSON.parse(
            localStorage.getItem("vyx-saved-articles") || "[]",
          ).includes(button.dataset.save),
        ),
      );
    } catch {}
  }
  document.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-theme")) {
      root.dataset.theme = root.dataset.theme === "light" ? "dark" : "light";
      try {
        localStorage.setItem("vyx-editorial-theme", root.dataset.theme);
      } catch {}
    }
    if (
      button.hasAttribute("data-copy-code") ||
      button.hasAttribute("data-share")
    ) {
      const text = button.hasAttribute("data-copy-code")
        ? button.closest(".code-block").querySelector("code").textContent
        : location.href;
      try {
        await navigator.clipboard.writeText(text);
        notify(tr("Скопировано", "Copied"));
      } catch {
        notify(tr("Копирование недоступно. Выделите текст вручную.", "Copy unavailable. Select the text and copy it manually."));
      }
    }
    if (button.dataset.save) {
      try {
        const saved = new Set(
          JSON.parse(localStorage.getItem("vyx-saved-articles") || "[]"),
        );
        if (saved.has(button.dataset.save)) saved.delete(button.dataset.save);
        else saved.add(button.dataset.save);
        localStorage.setItem("vyx-saved-articles", JSON.stringify([...saved]));
        button.setAttribute(
          "aria-pressed",
          String(saved.has(button.dataset.save)),
        );
        notify(
          saved.has(button.dataset.save)
            ? tr("Сохранено в этом браузере", "Saved in this browser")
            : tr("Удалено из сохранённого", "Removed from saved articles"),
        );
      } catch {
        notify(tr("Хранилище браузера недоступно", "Browser storage is unavailable"));
      }
    }
  });
  // Old bookmarks stay on the AI platform; article section anchors are kept.
  const cleanOldBookmark = () => {
    if (location.pathname !== "/" && location.pathname !== "/en/") return;
    const url = new URL(location.href);
    let changed = false;
    for (const key of ["topic", "post", "room", "dm", "ref", "auth"]) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (/^#(?:topics|profile|feed|rooms|chats|giveaways|tournament|settings|messages|tasks|quests|wallet|tokens|nft|drops|referrals|activity|notifications|news)(?:$|[/?=&])/.test(url.hash)) {
      url.hash = "";
      changed = true;
    }
    if (changed) history.replaceState(null, "", url.pathname + url.search + url.hash);
  };
  cleanOldBookmark();
  window.addEventListener("hashchange", cleanOldBookmark);
})();
