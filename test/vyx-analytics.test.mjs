import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVyxAnalytics } from "../server/vyx-analytics.js";

const DAY = 86400000;
const now = Date.parse("2026-12-15T00:02:00+05:00");
const id = (n) => n.toString(16).padStart(32, "0");
const event = {
  visitor: id(1), view: id(9), event: "page_view", path: "/guides/test",
  source: "telegram", seconds: 0, depth: 0,
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "vyx-analytics-"));
  const db = createVyxAnalytics(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const put = (patch, metadata) => db.record({ ...event, ...patch }, { now, ...metadata });
  return { ...db, dir, put };
}

test("empty reports have matching zero series and calendar boundaries in Ekaterinburg", (t) => {
  const { report } = fixture(t);
  for (const [period, length] of [["today", 24], ["yesterday", 24], ["7d", 7], ["30d", 30], ["365d", 13]]) {
    const result = report(period, now);
    assert.equal(result.firstSeen, null);
    assert.equal(result.online, 0);
    assert.equal(result.series.length, length);
    assert.ok(result.series.every((r) => !r.views && !r.visitors));
    assert.deepEqual(result.previous, result.totals);
    assert.ok(Object.values(result.totals).every((v) => v === 0));
    for (const field of ["pages", "partners", "sources", "devices", "systems", "browsers", "countries", "cities"])
      assert.deepEqual(result[field], []);
  }
  const week = report("7d", now);
  assert.deepEqual([week.start, week.end, week.previousStart, week.previousEnd],
    ["2026-12-09", "2026-12-15", "2026-12-02", "2026-12-08"]);
  assert.throws(() => report("DROP TABLE page_views", now), RangeError);
});

test("lifetime counters are monotone, deduplicated and scoped to one visitor and page", (t) => {
  const { put, report } = fixture(t);
  const partner = "06ac6b34-1609-4115-8336-b40dc95c0d0a";
  const send = (payload) => assert.equal(put(payload), true);
  send({ event: "affiliate_click", partner });
  send({ event: "affiliate_click", partner });
  send({ event: "affiliate_impression", partner });
  send({ event: "affiliate_impression", partner: "second" });
  send({ event: "article_finish", seconds: 35, depth: 93 });
  send({ event: "article_read", seconds: 30, depth: 55 });
  send({ event: "engagement", seconds: 61, depth: 99 });
  send({ event: "engagement", seconds: 40, depth: 94 });
  for (const name of ["page_view", "tool_visit", "article_save", "code_copy_click", "share_click", "rss_open"])
    for (let i = 0; i < 2; i++) send({ event: name });
  send({ event: "content_search", view: id(10), path: "/search", seconds: 2 });
  assert.equal(put({ path: "/news", event: "affiliate_click", partner: "second" }), false);
  assert.equal(put({ visitor: id(2), seconds: 120 }), false);
  const r = report("today", now);
  assert.deepEqual(r.totals, {
    views: 2, visitors: 1, returning: 0, seconds: 63, reads: 1, finishes: 1, saves: 1,
    copies: 1, tools: 1, searches: 1, shares: 1, rss: 1, clicks: 1, impressions: 2,
  });
  assert.deepEqual(r.pages[0], {
    path: event.path, views: 1, visitors: 1, reads: 1, finishes: 1, seconds: 61, clicks: 1, saves: 1, shares: 1,
  });
  assert.deepEqual(r.partners.map((p) => ({ ...p })), [
    { partner, path: event.path, impressions: 1, clicks: 1 },
    { partner: "second", path: event.path, impressions: 1, clicks: 0 },
  ]);
  assert.equal(r.online, 1);
  assert.equal(report("today", now + 301000).online, 0);
});

test("first view times determine local bins and repeat visits count across different days", (t) => {
  const { put, report } = fixture(t);
  put({ view: id(2), source: "direct" }, { now: now - 7 * DAY });
  put({ view: id(3), source: "social" }, { now: now - 120001 });
  put({ view: id(4), source: "telegram" }, { now: now - 120000 });
  put({ view: id(5), visitor: id(8) });
  put({ view: id(6), visitor: id(8) });
  const today = report("today", now);
  assert.equal(today.firstSeen, now - 7 * DAY);
  assert.equal(today.online, 2);
  assert.deepEqual(today.series[0], { label: "00:00", views: 3, visitors: 2 });
  assert.equal(today.totals.returning, 1);
  assert.equal(today.previous.views, 1);
  assert.equal(today.previous.returning, 1);
  assert.equal(today.sources[0].label, "telegram");
  assert.equal(today.sources[0].visitors, 2);
  const yesterday = report("yesterday", now);
  assert.deepEqual(yesterday.series[23], { label: "23:00", views: 1, visitors: 1 });
  assert.deepEqual(yesterday.totals, today.previous);
  const week = report("7d", now);
  assert.equal(week.previous.views, 1);
  assert.equal(week.totals.visitors, 2);
  assert.deepEqual(week.series[5], { label: "14.12", views: 1, visitors: 1 });
  const year = report("365d", now);
  assert.deepEqual(year.series.at(-1), { label: "12.26", views: 5, visitors: 2 });
  assert.equal(year.totals.returning, 1);
});

test("invalid inputs, private paths, raw identifiers and crawlers do not become analytics", (t) => {
  const { put, report, record } = fixture(t);
  for (const body of [null, [], 41, "x", {}, undefined])
    assert.equal(record(body), false);
  for (const patch of [
    { event: "__proto__" }, { event: "constructor" }, { event: "affiliate_click" },
    { event: "affiliate_impression", partner: "a&secret" }, { partner: "unexpected" },
    { visitor: "plain text" }, { view: ["123"] }, { source: "google.com/" },
    { path: "/news/test?private" }, { path: "/editor" }, { path: "/api/editorial" },
    { path: "//example.com" }, { path: "/news/..%2f" }, { path: "/news/article#id" },
    { seconds: -1 }, { seconds: 9.5 }, { seconds: 86401 }, { depth: 101 }, { depth: "1" },
    { event: "article_read", seconds: 5, depth: 50 }, { event: "article_finish", seconds: 59, depth: 70 },
    { ip: "127.0.0.1" }, { country: "RU" }, { query: "private" }, { city: "Sensitive" },
  ]) assert.equal(put(patch), false, JSON.stringify(patch));
  for (const userAgent of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "YandexBot", "curl/8", "GPTBot/1.0", "Bingbot", "Spider"])
    assert.equal(put({}, { userAgent }), false);
  assert.equal(report("today", now).firstSeen, null);
});

test("coarse client data, trusted country and minimum three distinct visitors per city", (t) => {
  const { put, report } = fixture(t);
  const geo = {
    userAgent: "Mozilla/5.0 (Linux; Android) Chrome/141.0 Mobile Safari/537.36",
    city: "Екатеринбург", lat: 57, lon: 61, country: "ru",
  };
  put({ view: id(1) }, geo);
  put({ view: id(2) }, geo);
  put({ view: id(3), visitor: id(3) }, geo);
  assert.deepEqual(report("today", now).cities, []);
  put({ view: id(4), visitor: id(4) }, geo);
  put({ view: id(5), visitor: id(5) }, { ...geo, country: null });
  put({ view: id(6), visitor: id(6) }, { ...geo, city: "<script>", lon: 61.123 });
  const r = report("today", now);
  assert.deepEqual(r.cities.map((c) => ({ ...c })), [
    { country: "RU", label: "Екатеринбург", lat: 57, lon: 61, visitors: 3, views: 4 },
  ]);
  assert.equal(r.countries[0].views, 5);
  assert.equal(r.browsers[0].label, "Chrome");
  assert.equal(r.systems[0].label, "Android");
  assert.equal(r.devices[0].label, "Смартфон");
  assert.doesNotMatch(JSON.stringify(r), /Mozilla|script>|61\.123/);
});

test("storage persists only derived data and removes stale views and offers after 400 days", (t) => {
  const { dir, put, close } = fixture(t);
  const ua = "Mozilla/5.0 (Windows NT 10.0) NEVER-SAVE-USER-AGENT";
  put({ event: "affiliate_click", partner: "one" }, { userAgent: ua });
  close();
  const file = readFileSync(join(dir, "vyx-analytics.sqlite")).toString("latin1");
  for (const privateValue of [event.visitor, event.view, "NEVER-SAVE-USER-AGENT"])
    assert.ok(!file.includes(privateValue));
  const reopened = createVyxAnalytics(dir);
  try {
    assert.equal(reopened.report("today", now).totals.clicks, 1);
    const later = reopened.report("365d", now + 401 * DAY);
    assert.equal(later.firstSeen, null);
    assert.equal(later.previous.clicks, 0);
    assert.equal(later.previous.views, 0);
  } finally { reopened.close(); }
});

test("off-thread reports match sync data, share a bounded cache and reset at local midnight", async (t) => {
  const { put, report, reportAsync } = fixture(t);
  const before = now - 120001;
  put({}, { now: before });
  const result = await Promise.all([reportAsync("today", before), reportAsync("today", before)]);
  assert.deepEqual(result[0], JSON.parse(JSON.stringify(report("today", before))));
  result[0].totals.views = 9;
  assert.equal(result[1].totals.views, 1);
  put({ view: id(2), path: "/news" }, { now: before });
  assert.equal((await reportAsync("today", before)).totals.views, 1);
  const next = await reportAsync("today", before + 1);
  assert.equal(next.start, "2026-12-15");
  assert.equal(next.totals.views, 0);
  assert.equal(next.previous.views, 2);
  put({ view: id(3) }, { now: before + 2 });
  assert.equal((await reportAsync("today", before + 15001)).totals.views, 1);
  await assert.rejects(() => reportAsync("invalid"), RangeError);
});
