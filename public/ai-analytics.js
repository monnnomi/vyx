"use strict";
(() => {
  const config = document.getElementById("vyx-analytics-config");
  try {
    if (JSON.parse(config?.textContent)?.enabled !== true) return;
  } catch { return; }
  const english = document.documentElement?.lang === "en";
  const tr = (ru, en) => english ? en : ru;
  // Both languages share the same content IDs. Never send topic IDs or branch names.
  const route = location.pathname.replace(/^\/en(?=\/|$)/, "") || "/";
  const path = route.startsWith("/forum/") ? "/forum" : route === "/index.html" ? "/" : route;
  // Never send arbitrary URLs, even if a private page accidentally includes this script.
  if (!/^\/(?:(?:news|guides|reviews|tools|categories)(?:\/[a-z0-9-]{1,100})?|api-access|forum|search|about|terms|privacy|disclosure)?$/.test(path)) return;

  const consentKey = "vyx-analytics-consent-v2";
  const oldKey = "vyx-analytics-consent-v1";
  const visitorKey = "vyx-analytics-visitor-v2";
  const lifetime = 90 * 86400000;
  const blocked = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
  const article = document.querySelector(".article-content");
  let page = null;
  let choice = "unset";

  function savedChoice() {
    try {
      const current = localStorage.getItem(consentKey);
      if (current === "granted" || current === "denied") return current;
      if (localStorage.getItem(oldKey) === "denied") return "denied";
      return "unset";
    } catch { return choice; }
  }
  function randomId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  }
  function visitor() {
    const now = Date.now();
    try {
      const saved = JSON.parse(localStorage.getItem(visitorKey));
      if (typeof saved?.id === "string" && /^[a-f0-9]{32}$/.test(saved.id) && Number.isSafeInteger(saved.expires) &&
          saved.expires > now && saved.expires <= now + lifetime) return saved;
    } catch {}
    const next = { id: randomId(), expires: now + lifetime };
    try { localStorage.setItem(visitorKey, JSON.stringify(next)); } catch {}
    return next;
  }

  // Classify locally. The campaign string and referring URL never enter the payload.
  function source() {
    const campaign = new URL(location.href).searchParams.get("utm_source")?.trim().toLowerCase();
    let host = campaign;
    if (!host) {
      if (!document.referrer) return "direct";
      try {
        const ref = new URL(document.referrer);
        if (ref.origin === location.origin) return "internal";
        host = ref.hostname;
      } catch { return "other"; }
    }
    if (/(^|\.)(chatgpt|openai|claude|perplexity|grok|deepseek|copilot\.microsoft|gemini\.google)(\.(com|ai))?$/.test(host) ||
        /^(ai|gemini|copilot)$/.test(host)) return "ai";
    if (/(^|\.)google(\.(com?\.)?[a-z]{2,3})?$/.test(host)) return "google";
    if (/(^|\.)(yandex(\.[a-z]{2,3})?|ya\.ru)$/.test(host)) return "yandex";
    if (/(^|\.)(telegram(\.org|\.me)?|t\.me|tg)$/.test(host)) return "telegram";
    if (/(^|\.)(bing|baidu|duckduckgo|yahoo|brave|ecosia)(\.(com|org))?$/.test(host) || host === "search") return "search";
    if (/(^|\.)(x|twitter|vk|facebook|instagram|reddit|youtube|linkedin|tiktok|social)(\.com|\.ru)?$/.test(host) ||
        /^(t\.co|youtu\.be|vk\.cc)$/.test(host)) return "social";
    return "other";
  }

  function measure() {
    if (page.since === null) return;
    const now = performance.now();
    page.elapsed = Math.min(86400000, page.elapsed + Math.max(0, now - page.since));
    page.since = now;
    if (article && page.depth < 100) {
      const { top, height } = article.getBoundingClientRect();
      if (height > 0) page.depth = Math.max(page.depth, Math.min(100, Math.floor(100 * (window.innerHeight - top) / height)));
    }
  }
  function send(event, partner) {
    if (!page || choice !== "granted" || page.since === null) return;
    if (Date.now() >= page.visitor.expires) {
      // A long-lived tab must not send an expired identifier or delete a newer one.
      try {
        if (JSON.parse(localStorage.getItem(visitorKey))?.id === page.visitor.id) localStorage.removeItem(visitorKey);
      } catch {}
      return;
    }
    const seconds = Math.floor(page.elapsed / 1000);
    const { view, source, depth } = page;
    if (event === "engagement" && seconds === page.lastSeconds && depth === page.lastDepth) return;
    page.lastSeconds = seconds;
    page.lastDepth = depth;
    const body = JSON.stringify({ event, visitor: page.visitor.id, view, path, source, seconds, depth, partner });
    fetch("/api/analytics", {
      method: "POST", mode: "same-origin", credentials: "omit", referrerPolicy: "origin",
      redirect: "error", keepalive: true, headers: { "Content-Type": "application/json" }, body,
    }).catch(() => {});
  }
  function progress() {
    measure();
    const seconds = Math.floor(page.elapsed / 1000);
    if (article && seconds >= 30 && page.depth >= 50 && !page.read) {
      page.read = true;
      send("article_read");
    }
    if (page.read && page.depth >= 90 && !page.finished) {
      page.finished = true;
      send("article_finish");
    }
    if (seconds - page.lastSeconds >= 60) send("engagement");
  }

  function partnerId(url) {
    return url.origin === location.origin && url.pathname.match(/^\/go\/([a-z0-9-]{1,100})$/)?.[1];
  }
  function impression(partner) {
    if (partner && !page.seen.has(partner)) {
      page.seen.add(partner);
      send("affiliate_impression", partner);
    }
  }
  function observePartners() {
    if (typeof IntersectionObserver !== "function") return;
    const current = page;
    page.observer = new IntersectionObserver(entries => {
      if (page !== current || page.since === null || document.visibilityState !== "visible") return;
      measure();
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
          impression(partnerId(new URL(entry.target.href)));
          page.observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.5 });
    for (const link of document.querySelectorAll('a[href^="/go/"]')) page.observer.observe(link);
  }

  function pause() {
    if (!page || page.since === null) return;
    progress();
    send("engagement");
    page.since = null;
    clearInterval(page.timer);
    page.observer?.disconnect();
  }
  function start() {
    if (choice !== "granted" || document.visibilityState !== "visible" || typeof fetch !== "function" ||
        typeof crypto === "undefined" || !crypto.getRandomValues) return;
    if (!page) {
      page = { visitor: visitor(), view: randomId(), source: source(), elapsed: 0, depth: 0, since: performance.now(), seen: new Set() };
      measure();
      send("page_view");
      if (document.querySelector('form[role="search"]') && new URL(location.href).searchParams.get("q")?.trim()) send("content_search");
    } else if (page.since === null) {
      page.since = performance.now();
    } else return;
    page.timer = setInterval(progress, 1000);
    observePartners();
  }
  function apply(value) {
    choice = blocked ? "denied" : value;
    document.getElementById("ai-analytics-consent")?.remove();
    if (choice === "granted") return start();
    if (page) {
      clearInterval(page.timer);
      page.observer?.disconnect();
      page = null;
    }
    try { localStorage.removeItem(visitorKey); } catch {}
    if (choice === "unset") open();
  }

  function open() {
    if (document.getElementById("ai-analytics-consent")) return;
    const box = document.createElement("aside");
    box.id = "ai-analytics-consent";
    box.className = "ai-analytics-consent";
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", tr("Настройки аналитики", "Analytics settings"));
    box.innerHTML = blocked
      ? `<strong>${tr("Аналитика отключена", "Analytics is off")}</strong>
         <p>${tr("VYX учитывает запрет отслеживания в вашем браузере.", "VYX respects your browser’s request to disable tracking.")}</p>
         <div><button class="button secondary" data-ai-consent="close">${tr("Закрыть", "Close")}</button></div>`
      : `<strong>${tr("Аналитика VYX", "VYX analytics")}</strong>
         <p>${tr("Разрешить VYX учитывать просмотры, чтение, клики и примерный город, если его удастся определить? Случайный идентификатор хранится в браузере до 90 дней. Выбор можно изменить внизу страницы.",
                 "Allow VYX to measure page views, reading activity and clicks, and estimate your city when possible? We store a random ID in your browser for up to 90 days. You can change your choice in the footer.")}
         <a href="${tr("/privacy", "/en/privacy")}">${tr("Подробнее", "Learn more")}</a></p>
         <div><button class="button secondary" data-ai-consent="denied">${tr("Отклонить", "Decline")}</button>
         <button class="button primary" data-ai-consent="granted">${tr("Разрешить", "Allow")}</button></div>`;
    document.body.appendChild(box);
  }
  document.addEventListener("click", event => {
    const target = event.target;
    const value = target.closest("[data-ai-consent]")?.dataset.aiConsent;
    if (value === "close") return document.getElementById("ai-analytics-consent")?.remove();
    if (!blocked && (value === "granted" || value === "denied")) {
      try { localStorage.setItem(consentKey, value); } catch {}
      return apply(value);
    }
    if (target.closest("[data-analytics-settings]")) return open();
    if (!page || page.since === null) return;
    measure();
    const button = target.closest("button");
    if (button?.hasAttribute("data-save") && button.getAttribute("aria-pressed") === "true") send("article_save");
    if (button?.hasAttribute("data-share")) send("share_click");
    if (button?.hasAttribute("data-copy-code")) send("code_copy_click");
    const link = target.closest("a[href]");
    if (!link) return;
    let url;
    try { url = new URL(link.href); } catch { return; }
    const partner = partnerId(url);
    if (partner) {
      impression(partner);
      send("affiliate_click", partner);
    } else if (url.origin === location.origin && ["/feed.xml", "/en/feed.xml"].includes(url.pathname)) send("rss_open");
    else if (url.protocol === "https:" && url.origin !== location.origin && article?.contains(link)) send("tool_visit");
  });

  window.addEventListener("storage", event => {
    if (event.key === consentKey || event.key === null) apply(savedChoice());
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return pause();
    const current = savedChoice();
    if (current !== choice) apply(current);
    else start();
  });
  window.addEventListener("pagehide", pause);
  window.addEventListener("pageshow", event => { if (event.persisted) apply(savedChoice()); });
  window.VYXAIAnalytics = { open, preference: () => choice };
  // Revoke the old vendor grant in legacy tabs, without converting it into a new grant.
  try { if (localStorage.getItem(oldKey) === "granted") localStorage.removeItem(oldKey); } catch {}
  apply(savedChoice());
})();
