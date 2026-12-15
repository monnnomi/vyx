import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorialStore } from "../server/editorial-store.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";
import { fail } from "../server/http.js";

const vendors = /googletagmanager|google-analytics|analytics\.google|mc\.yandex|mc\.webvisor|googleMeasurementId|yandexCounterId/i;
const sample = {
  event: "page_view", visitor: "1".repeat(32), view: "2".repeat(32), path: "/guides/test",
  source: "telegram", seconds: 0, depth: 0,
};

function closeTestServer(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

async function site(t, enabled = true) {
  const root = await mkdtemp(join(tmpdir(), "vyx-analytics-test-"));
  const store = createEditorialStore(root);
  const snapshot = join(root, "ops.json");
  await writeFile(snapshot, JSON.stringify({
    version: 1, generatedAt: "2026-12-15T11:00:00Z", privateField: "SECRET-OPS",
    today: { news: { found: 5, published: 1, privateField: "SECRET-OP" } }, week: {},
  }));
  const partner = store.save({
    kind: "partner", slug: "partner", status: "published",
    data: { title: "Тестовый партнёр", referralURL: "https://example.com/SECRET-URL", active: true },
  });
  const guide = {
    kind: "guide", slug: "test", status: "published",
    data: { title: "Тестовый гайд", author: "VYX", summary: "Описание", body: "Текст", partners: [partner.id] },
  };
  store.save(guide);
  store.save({ ...guide, slug: "draft", status: "draft", data: { ...guide.data, title: "SECRET-DRAFT" } });
  const lookups = [];
  const geography = {
    get(ip) {
      lookups.push(ip);
      return { country: { iso_code: "RU" }, city: { names: { ru: "Екатеринбург" } },
        location: { latitude: 56.838, longitude: 60.605 } };
    },
  };
  const editorial = createEditorialHandler({
    directory: root, store, analyticsOptions: { enabled, geography, snapshot },
    authenticate: async req => {
      if (req.headers.cookie !== "editor=yes") fail(401, "Войдите");
      return { id: "editor" };
    },
  });
  const previous = process.env.PUBLIC_APP_URL;
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  process.env.PUBLIC_APP_URL = base;
  t.after(async () => {
    if (previous === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previous;
    await closeTestServer(server);
    editorial.closeAnalytics();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  const dashboard = (params = "", authorized = true) => fetch(base + "/api/editorial?action=analytics" + params, {
    headers: authorized ? { cookie: "editor=yes" } : {},
  });
  const collect = (body = {}, headers = {}, query = "") => fetch(base + "/api/analytics" + query, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, "user-agent": "TestBrowser/PRIVATE-UA",
      "x-forwarded-for": "192.0.2.10", ...headers },
    body: typeof body === "string" ? body : JSON.stringify({ ...sample, ...body }),
  });
  return { base, dashboard, collect, partner, lookups };
}

test("editor shell contains no traffic data, reports require an authenticated editor and cannot be cached", async t => {
  const { base, collect, dashboard } = await site(t);
  assert.equal((await collect()).status, 204);
  const shell = await fetch(base + "/editor?section=analytics");
  assert.equal(shell.status, 200);
  assert.match(shell.headers.get("cache-control"), /private,no-store/);
  const html = await shell.text();
  assert.match(html, /noindex/);
  assert.match(html, /editorial-dashboard\.js/);
  assert.doesNotMatch(html, /vyx-analytics-config|ai-analytics\.js|Тестовый гайд|SECRET|visitors|telegram|firstSeen/);
  const anonymous = await dashboard("", false);
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(await anonymous.json()), ["error"]);
  assert.equal((await dashboard("&period=invalid")).status, 400);
  const response = await dashboard();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const report = await response.json();
  assert.equal(report.period, "7d");
  assert.equal(report.totals.views, 1);
  assert.equal(report.catalog[sample.path].title, "Тестовый гайд");
  assert.equal(report.ops.today.news.found, 5);
  assert.doesNotMatch(JSON.stringify(report), /SECRET|PRIVATE-UA|192\.0\.2\.10|\/guides\/draft|1{32}|2{32}/);
});

test("collector rejects unknown pages, private fields, bogus engagement, bots, unsupported requests and foreign origins", async t => {
  const { base, collect, dashboard } = await site(t);
  assert.equal((await fetch(base + "/api/analytics")).status, 405);
  for (const [status, payload, headers, query] of [
    [403, {}, { origin: "https://other.invalid" }], [403, {}, { origin: "null" }], [403, {}, { "sec-fetch-site": "cross-site" }],
    [415, {}, { "content-type": "text/plain" }], [415, {}, {}, "?query=PRIVATE"],
    [413, { other: "x".repeat(1500) }], [400, "{"], [400, "null"],
    [400, { path: "/editor" }], [400, { path: "/api/editorial" }], [400, { path: "/guides/missing" }],
    [400, { path: "/guides/draft" }], [400, { path: "/search?q=PRIVATE" }], [400, { query: "PRIVATE" }],
    [400, { source: "https://example.org/" }], [400, { visitor: "invalid" }], [400, { event: "unknown" }],
    [400, { event: "article_read", seconds: 29, depth: 100 }], [400, { event: "article_finish", seconds: 30, depth: 89 }],
    [400, { event: "affiliate_impression", partner: "unknown" }], [400, { event: "affiliate_click" }],
    [400, {}, { "user-agent": "ExampleCrawler" }],
  ]) {
    const response = await collect(payload, headers, query);
    assert.equal(response.status, status, JSON.stringify([payload, headers, query]));
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal((await (await dashboard()).json()).totals.views, 0);
});

test("DNT, GPC and disabled analytics skip storage and local IP lookup", async t => {
  const { collect, dashboard, lookups } = await site(t);
  for (const headers of [{ dnt: "1" }, { "sec-gpc": "1" }]) {
    const response = await collect({}, headers);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal(lookups.length, 0);
  assert.equal((await (await dashboard()).json()).totals.views, 0);
  await t.test("disabled", async t => {
    const off = await site(t, false);
    assert.equal((await off.collect()).status, 204);
    assert.equal(off.lookups.length, 0);
    const report = await (await off.dashboard()).json();
    assert.equal(report.active, false);
    assert.equal(report.totals.views, 0);
  });
});

test("same-origin events produce private, deduplicated aggregates for views, reading, partners and approximate cities", async t => {
  const { collect, dashboard, partner, lookups } = await site(t);
  for (const body of [
    {}, {}, { event: "article_read", seconds: 30, depth: 50 }, { event: "article_finish", seconds: 70, depth: 95 },
    { event: "affiliate_impression", partner: partner.id }, { event: "affiliate_click", partner: partner.id },
    { event: "affiliate_click", partner: partner.id }, { event: "engagement", seconds: 81, depth: 100 },
  ]) {
    const response = await collect(body);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
  }
  assert.equal(lookups[0], "192.0.2.10");
  const report = await (await dashboard()).json();
  assert.equal(report.geo, true);
  assert.deepEqual(report.cities, []);
  assert.equal(report.online, 1);
  assert.equal(report.pages[0].path, sample.path);
  assert.equal(report.pages[0].seconds, 81);
  assert.equal(report.pages[0].reads, 1);
  assert.equal(report.pages[0].finishes, 1);
  assert.equal(report.pages[0].clicks, 1);
  assert.equal(report.partnersById[partner.id], "Тестовый партнёр");
  assert.deepEqual(report.partners, [{ partner: partner.id, path: sample.path, impressions: 1, clicks: 1 }]);
  assert.deepEqual(report.sources, [{ label: "telegram", visitors: 1, views: 1 }]);
  for (const digit of ["3", "4"]) {
    assert.equal((await collect({ visitor: digit.repeat(32), view: digit.repeat(32) })).status, 204);
  }
  const combined = await (await dashboard("&period=30d")).json();
  assert.equal(combined.totals.visitors, 3);
  assert.equal(combined.totals.views, 3);
  assert.deepEqual(combined.cities, [{ label: "Екатеринбург", country: "RU", lat: 57, lon: 61, visitors: 3, views: 3 }]);
});

test('SEO metadata is unique, empty sections wait for content, schemas and consent scripts respect page visibility',async t=>{
 const previous=process.env.NODE_ENV, disabled=process.env.VYX_ANALYTICS_DISABLED;process.env.NODE_ENV='production';delete process.env.VYX_ANALYTICS_DISABLED;
 const root=await mkdtemp(join(tmpdir(),'vyx-seo-'));const store=createEditorialStore(root);
 const editorial=createEditorialHandler({directory:root,store});
 const server=createStandaloneServer({editorial,handlers:{}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await closeTestServer(server);editorial.closeAnalytics();store.close();await rm(root,{recursive:true,force:true});if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;if(disabled===undefined)delete process.env.VYX_ANALYTICS_DISABLED;else process.env.VYX_ANALYTICS_DISABLED=disabled;});
 const base='http://127.0.0.1:'+server.address().port;
 const get=async path=>{const r=await fetch(base+path);return {response:r,html:await r.text()};};
 for(const path of ['/reviews','/guides','/news','/tools']){const {html}=await get(path);assert.match(html,/noindex,follow/);assert.match(html,/id="vyx-analytics-config"/);assert.match(html,/ai-analytics\.js/);}
 const before=(await get('/sitemap.xml')).html;assert.doesNotMatch(before,/<loc>[^<]+\/(?:guides|reviews|tools)<\/loc>/);
 const category=store.all().find(r=>r.slug==='coding');
 store.save({kind:'guide',slug:'real-guide',status:'published',data:{title:'Как использовать Codex',author:'VYX',summary:'Практика с Codex',body:'## Начало\nПример',categories:[category.id]}});
 const descriptions=[];
 for(const path of ['/','/guides','/categories/coding','/about']){
  const {response,html}=await get(path);assert.equal(response.status,200);assert.doesNotMatch(html,/<meta name="robots" content="noindex/);
  const description=html.match(/name="description" content="([^"]+)"/)?.[1];assert.ok(description,path);descriptions.push(description);
  const schema=JSON.parse(html.match(/type="application\/ld\+json">(.*?)<\/script>/s)[1]);assert.ok(schema['@graph'].every(Boolean));
  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /(?:^|;\s*)script-src 'self'(?:;|$)/);
  assert.match(csp, /(?:^|;\s*)connect-src 'self'(?:;|$)/);
  assert.doesNotMatch(csp + html, vendors);
  const config = JSON.parse(html.match(/id="vyx-analytics-config">(.*?)<\/script>/s)[1]);
  assert.deepEqual(config, { enabled: true });
 }
 assert.equal(new Set(descriptions).size,descriptions.length);
 const article=(await get('/guides/real-guide')).html;const schema=JSON.parse(article.match(/type="application\/ld\+json">(.*?)<\/script>/s)[1]);assert.equal(schema['@graph'][0].author['@type'],'Organization');
 const sitemap=(await get('/sitemap.xml')).html;assert.match(sitemap,/<lastmod>/);assert.match(sitemap,/\/guides\/real-guide/);assert.doesNotMatch(sitemap,/<loc>[^<]+\/reviews<\/loc>/);
 for(const path of ['/editor','/missing-article','/topics']){const {html}=await get(path);assert.doesNotMatch(html,/ai-analytics\.js|vyx-analytics-config/);}
 const script=await get('/ai-analytics.js');assert.equal(script.response.status,200);assert.match(script.html,/vyx-analytics-consent-v2/);assert.doesNotMatch(script.html,vendors);
});
