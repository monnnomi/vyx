"use strict";
(() => {
  const root = document.documentElement;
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
        notify("Скопировано");
      } catch {
        notify("Копирование недоступно. Выделите текст вручную.");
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
            ? "Сохранено в этом браузере"
            : "Удалено из сохранённого",
        );
      } catch {
        notify("Хранилище браузера недоступно");
      }
    }
  });
  // Historical hash URLs continue to resolve to the preserved community app.
  if (
    location.pathname === "/" &&
    (/^#(?:topics|profile|feed|rooms|giveaways|tournament|settings|messages)/.test(
      location.hash,
    ) ||
      new URLSearchParams(location.search).has("auth") ||
      new URLSearchParams(location.search).has("post") ||
      new URLSearchParams(location.search).has("topic"))
  )
    location.replace("/archive" + location.search + location.hash);
})();
