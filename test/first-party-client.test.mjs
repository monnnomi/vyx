import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { webcrypto } from "node:crypto";

const script = await readFile(new URL("../public/ai-analytics.js", import.meta.url), "utf8");
const consent = "vyx-analytics-consent-v2", legacy = "vyx-analytics-consent-v1", marker = "vyx-analytics-visitor-v2";
const partner = "12345678-9abc-4def-b012-123456789abc";
const partnerLink = { href: "https://joinvyx.com/go/" + partner + "?source=PRIVATE-SOURCE" };

function browse({ path = "/guides/test", referrer = "https://x.com/PRIVATE?auth=SECRET", campaign,
  enabled = true, storage = new Map(), navigator = {}, visible = true, article = true, search = false,
  brokenStorage = false, reject = false, initial = 1700000000000 } = {}) {
  const elements = new Map(), requests = [], intervals = new Set(), observers = [];
  const doc = {}, win = {};
  let now = initial, articleTop = 100;
  const location = new URL("https://joinvyx.com" + path + "?q=PRIVATE-QUERY&code=SECRET#PRIVATE-FRAGMENT");
  if (campaign) location.searchParams.set("utm_source", campaign);
  const localStorage = {
    getItem(key) { if (brokenStorage) throw Error(); return storage.get(key) ?? null; },
    setItem(key, value) { if (brokenStorage) throw Error(); storage.set(key, value); },
    removeItem(key) { if (brokenStorage) throw Error(); storage.delete(key); },
  };
  const window = { innerHeight: 800, addEventListener(name, fn) { win[name] = fn; } };
  const document = {
    visibilityState: visible ? "visible" : "hidden",
    referrer,
    addEventListener(name, fn) { doc[name] = fn; },
    getElementById(id) { return id === "vyx-analytics-config" ? { textContent: JSON.stringify({ enabled }) } : elements.get(id); },
    createElement(tag) {
      assert.equal(tag, "aside");
      return { setAttribute() {}, remove() { elements.delete(this.id); } };
    },
    body: { appendChild(el) { elements.set(el.id, el); } },
    querySelector(selector) {
      if (article && selector === ".article-content") return { getBoundingClientRect: () => ({ top: articleTop, height: 1000 }), contains: () => true };
      if (search && selector === 'form[role="search"]') return {};
      return null;
    },
    querySelectorAll: selector => selector === 'a[href^="/go/"]' ? [partnerLink] : [],
  };
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target) { assert.equal(target, partnerLink); }
    unobserve() {}
    disconnect() { this.closed = true; }
  }
  runInNewContext(script, {
    document, window, navigator, localStorage, location, URL, crypto: webcrypto, IntersectionObserver,
    performance: { now: () => now - initial }, Date: { now: () => now },
    setInterval(fn, delay) { assert.equal(delay, 1000); intervals.add(fn); return fn; },
    clearInterval(fn) { intervals.delete(fn); },
    fetch(url, opts) {
      requests.push({ url, opts, data: JSON.parse(opts.body) });
      return reject ? Promise.reject(new Error("offline")) : Promise.resolve();
    },
  });
  const click = selectors => doc.click({ target: { closest: selector => selectors[selector] || null } });
  return {
    elements, storage, requests, observers, intervals, window, win, click,
    show(on) { document.visibilityState = on ? "visible" : "hidden"; doc.visibilitychange(); },
    tick(times) { for (let i = 0; i < times; i++) { now += 1000; intervals.forEach(fn => fn()); } },
    choose(value) { click({ "[data-ai-consent]": { dataset: { aiConsent: value } } }); },
    scroll(y) { articleTop = 100 - y; },
    events() { return requests.map(r => r.data.event); },
    payload() { return requests.map(r => r.data); },
  };
}
const optedIn = () => new Map([[consent, "granted"]]);

test("only a fresh opt-in starts first-party, credential-free collection without query, raw source, or links", () => {
  const b = browse({ storage: new Map([[legacy, "granted"]]) });
  assert.equal(b.elements.size, 1);
  assert.equal(b.storage.has(legacy), false);
  assert.equal(b.storage.has(marker), false);
  b.tick(100);
  b.click({ "a[href]": partnerLink });
  assert.deepEqual(b.events(), []);
  b.choose("granted");
  b.choose("granted");
  assert.deepEqual(b.events(), ["page_view"]);
  const { url, opts, data } = b.requests[0];
  assert.equal(url, "/api/analytics");
  assert.equal(opts.method, "POST");
  assert.equal(opts.mode, "same-origin");
  assert.equal(opts.headers["Content-Type"], "application/json");
  assert.equal(opts.credentials, "omit");
  assert.equal(opts.referrerPolicy, "origin");
  assert.equal(opts.keepalive, true);
  assert.equal(opts.redirect, "error");
  assert.deepEqual(Object.keys(data).sort(), ["depth","event","path","seconds","source","view","visitor"]);
  assert.match(data.visitor, /^[a-f0-9]{32}$/);
  assert.match(data.view, /^[a-f0-9]{32}$/);
  assert.equal(data.path, "/guides/test");
  assert.equal(data.source, "social");
  assert.equal(data.seconds, 0);
  assert.doesNotMatch(JSON.stringify(b.requests), /SECRET|PRIVATE|x\.com/);
});

test("respects earlier denial, browser opt-outs, unavailable storage, private routes and disabled previews", () => {
  for (const options of [{ storage: new Map([[legacy, "denied"]]) }, { storage: new Map([[consent, "denied"]]) },
    { navigator: { doNotTrack: "1" }, storage: optedIn() }, { navigator: { globalPrivacyControl: true }, storage: optedIn() },
    ...["/api", "/api/editorial", "/editor", "/editor/analytics", "/admin", "/preview-login", "/archive", "/guides/private/name"].map(path => ({ path, storage: optedIn() })),
    { enabled: false, storage: optedIn() }]) {
    const b = browse(options);
    assert.deepEqual(b.events(), []);
    assert.equal(b.elements.size, 0);
    assert.equal(b.storage.has(marker), false);
  }
  const isolated = browse({ brokenStorage: true, reject: true });
  assert.deepEqual(isolated.events(), []);
  isolated.choose("granted");
  assert.deepEqual(isolated.events(), ["page_view"]);
  assert.equal(isolated.storage.size, 0);
});

test("identifiers are scoped to a view and 90 days per browser, cleared on withdrawal across tabs", () => {
  const storage = optedIn();
  const a = browse({ storage }), b = browse({ storage });
  const first = a.payload()[0];
  assert.equal(b.payload()[0].visitor, first.visitor);
  assert.notEqual(b.payload()[0].view, first.view);
  const expires = JSON.parse(storage.get(marker)).expires;
  assert.equal(expires, 1700000000000 + 90 * 86400000);
  assert.notEqual(browse({ storage, initial: expires }).payload()[0].visitor, first.visitor);
  a.click({ "[data-analytics-settings]": {} });
  a.choose("denied");
  b.win.storage({ key: consent, newValue: "denied" });
  assert.equal(storage.has(marker), false);
  for (const tab of [a, b]) {
    assert.equal(tab.window.VYXAIAnalytics.preference(), "denied");
    assert.equal(tab.intervals.size, 0);
    assert.equal(tab.observers[0].closed, true);
    tab.click({ "a[href]": partnerLink });
    tab.win.pagehide();
    tab.tick(90);
    assert.deepEqual(tab.events(), ["page_view"]);
  }
  b.choose("granted");
  assert.notEqual(b.payload().at(-1).visitor, first.visitor);
  assert.notEqual(b.payload().at(-1).view, first.view);
});

test("measures visible time, depth and read milestones once, without back/forward or hidden duplicates", () => {
  const b = browse({ storage: optedIn(), visible: false });
  b.tick(90);
  assert.deepEqual(b.events(), []);
  b.show(true);
  b.tick(29);
  assert.deepEqual(b.events(), ["page_view"]);
  b.show(false);
  b.win.pagehide();
  b.tick(80);
  assert.deepEqual(b.events(), ["page_view", "engagement"]);
  assert.equal(b.payload().at(-1).seconds, 29);
  b.show(true);
  b.win.pageshow({ persisted: true });
  b.tick(1);
  assert.equal(b.payload().at(-1).event, "article_read");
  assert.equal(b.payload().at(-1).depth, 70);
  b.scroll(200);
  b.tick(1);
  assert.equal(b.payload().at(-1).event, "article_finish");
  b.scroll(0);
  b.tick(60);
  assert.equal(b.payload().at(-1).depth, 90);
  assert.equal(b.payload().at(-1).seconds, 91);
  b.show(false);
  assert.deepEqual(b.events(), ["page_view", "engagement", "article_read", "article_finish", "engagement"]);
  assert.equal(new Set(b.payload().map(x => x.view)).size, 1);
});

test("only visible partner links count once per view, and clicks send just the partner identifier", () => {
  const b = browse({ storage: optedIn() });
  const notify = ratio => b.observers.at(-1).callback([{ isIntersecting: true, intersectionRatio: ratio, target: partnerLink }]);
  notify(0.01);
  assert.deepEqual(b.events(), ["page_view"]);
  notify(0.5);
  notify(1);
  b.click({ "a[href]": partnerLink });
  b.click({ "a[href]": { href: "https://other.example/go/another?ref=SECRET" } });
  b.click({ "a[href]": { href: "https://joinvyx.com/feed.xml" } });
  assert.deepEqual(b.events(), ["page_view", "affiliate_impression", "affiliate_click", "tool_visit", "rss_open"]);
  assert.equal(b.payload()[1].partner, partner);
  assert.equal(b.payload()[2].partner, partner);
  assert.doesNotMatch(JSON.stringify(b.requests), /SECRET|PRIVATE|other\.example/);
});

test("search counts, action clicks and source groups do not leak names, raw campaigns or search terms", () => {
  for (const path of ["/search","/guides","/reviews","/news","/tools","/categories/coding"]) {
    const b = browse({ storage: optedIn(), article: false, search: true, path });
    b.tick(60);
    assert.deepEqual(b.events(), ["page_view", "content_search", "engagement"]);
    assert.doesNotMatch(JSON.stringify(b.requests), /PRIVATE|SECRET/);
  }
  for (const [site, expected] of [["", "direct"], ["joinvyx.com", "internal"], ["google.co.uk", "google"], ["ya.ru", "yandex"],
    ["t.me", "telegram"], ["chatgpt.com", "ai"], ["gemini.google.com", "ai"], ["bing.com", "search"], ["evilgoogle.com", "other"]]) {
    const b = browse({ storage: optedIn(), referrer: site ? "https://" + site + "/SECRET" : "" });
    assert.equal(b.payload()[0].source, expected, site);
  }
  const b = browse({ storage: optedIn(), campaign: "telegram" });
  assert.equal(b.payload()[0].source, "telegram");
  for (const flag of ["data-copy-code", "data-share", "data-save"])
    b.click({ button: { hasAttribute: attr => attr === flag, getAttribute: () => "true" } });
  assert.deepEqual(b.events(), ["page_view", "code_copy_click", "share_click", "article_save"]);
});

test("withdrawal while a tab was suspended stops analytics on resume and expires a long-lived visitor", () => {
  const b = browse({ storage: optedIn() });
  b.show(false);
  b.storage.set(consent, "denied");
  b.show(true);
  b.tick(65);
  assert.deepEqual(b.events(), ["page_view"]);
  assert.equal(b.storage.has(marker), false);

  const storage = optedIn();
  storage.set(marker, JSON.stringify({ id: "c".repeat(32), expires: 1700000000000 + 3000 }));
  const c = browse({ storage });
  c.tick(65);
  assert.deepEqual(c.events(), ["page_view"]);
  assert.equal(storage.has(marker), false);
});
