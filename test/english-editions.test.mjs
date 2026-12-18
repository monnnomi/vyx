import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorialStore } from "../server/editorial-store.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";

async function site(t) {
  const directory = await mkdtemp(join(tmpdir(), "vyx-editions-"));
  const store = createEditorialStore(directory);
  const editorial = createEditorialHandler({ directory, store, authenticate: async () => assert.fail("Editor access") });
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const original = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = base;
  // The translator writes through a separate connection while the web server
  // is running. Readers must see updates without restarting the web process.
  const writer = new DatabaseSync(join(directory, "content.sqlite"));
  t.after(async () => {
    if (original === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = original;
    await new Promise(resolve => server.close(resolve));
    editorial.closeAnalytics();
    writer.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  function translate(record, data) {
    writer.prepare("INSERT OR REPLACE INTO record_english(id,version,data,translated_at) VALUES(?,?,?,?)")
      .run(record.id, record.version, JSON.stringify(data), new Date().toISOString());
  }
  function publish(kind, slug, extra = {}) {
    return store.save({ kind, slug, status: "published", data: {
      title: "Заголовок " + slug, summary: "Краткое описание", body: "Текст публикации.", author: "VYX",
      ...extra,
    } });
  }
  async function get(path, status = 200, headers = {}) {
    const res = await fetch(base + path, { redirect: "manual", headers });
    const text = await res.text();
    assert.equal(res.status, status, path);
    return { text, location: res.headers.get("location"), etag: res.headers.get("etag") };
  }
  return { base, store, get, publish, translate };
}

const english = title => ({ title, summary: "English summary", body: "English article text.", author: "VYX" });
const graph = html => JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/s)[1])["@graph"];

function assertPair(html, base, path, lang) {
  const url = base + (lang === "en" ? "/en" : "") + path;
  assert.ok(html.includes(`<html lang="${lang}"`), url);
  assert.ok(html.includes(`rel="canonical" href="${url}"`), url);
  assert.ok(html.includes(`property="og:url" content="${url}"`), url);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, url);
  assert.doesNotMatch(html, /noindex|\/en\/en\//);
  const alternatives = Object.fromEntries([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)]
    .map(([, language, href]) => [language, href]));
  assert.deepEqual(alternatives, { ru: base + path, en: base + "/en" + path, "x-default": base + path });
  const header = html.match(/<header class="site-header">(.+?)<\/header>/s)[1];
  assert.ok(header.includes(`href="${lang === "ru" ? "/en" : ""}${path}"`), "Language switch for " + url);
  const nodes = graph(html);
  assert.equal(nodes[0].inLanguage, lang);
  assert.equal(nodes[0].url, url);
  assert.equal(nodes.find(node => node["@type"] === "WebSite").inLanguage, lang);
}

test("Russian and English pages use distinct URLs, reciprocal SEO links, localized results and shared reader discussions", async t => {
  const { base, store, get, publish, translate } = await site(t);
  translate(store.all().find(r => r.kind === "settings"), { title: "VYX", summary: "VYX AI news and reviews." });
  const category = store.all().find(r => r.kind === "category" && r.slug === "coding");
  translate(category, { title: "Coding" });
  const types = [["guide", "guides"], ["news", "news"], ["review", "reviews"], ["tool", "tools"]];
  for (const [kind, section] of types) {
    const r = publish(kind, "project-" + kind, {
      categories: [category.id], seoTitle: "Заголовок для поиска", seoDescription: "Описание для поиска",
      cover: "/ai-mark.svg", coverAlt: "Обложка",
    });
    translate(r, { ...english("Project " + kind), seoTitle: "SEO project " + kind,
      seoDescription: "Search description", coverAlt: "Cover image" });
    const path = "/" + section + "/" + r.slug;
    const [{ text: ru, etag }, { text: en }] = await Promise.all([get(path), get("/en" + path)]);
    assertPair(ru, base, path, "ru");
    assertPair(en, base, path, "en");
    assert.ok(ru.includes(r.data.title) && ru.includes(r.data.body));
    assert.ok(en.includes("SEO project " + kind) && en.includes("English article text."));
    assert.ok(en.includes('name="description" content="Search description"'));
    assert.ok(en.includes('alt="Cover image"') && en.includes('src="/ai-mark.svg"'));
    assert.ok(en.includes('href="/en/categories/coding"'));
    assert.doesNotMatch(en, /Заголовок|Текст публикации|Описание для поиска/);
    assert.ok((await get("/en/" + section)).text.includes(`href="/en${path}"`));
    await get("/en" + path, 200, { "If-None-Match": etag });
    if (kind !== "tool") {
      for (const text of [ru, en]) assert.ok(text.includes(`data-discussion="${r.id}"`));
      assert.equal(graph(en)[0].mainEntityOfPage, base + "/en" + path);
    }
  }
  const { text: home } = await get("/en/");
  assertPair(home, base, "/", "en");
  assert.match(home, /href="\/en\/news\/project-news"/);
  assert.match(home, /href="\/en\/feed.xml"/);
  assertPair((await get("/")).text, base, "/", "ru");
  assertPair((await get("/en/categories/coding")).text, base, "/categories/coding", "en");
  const { text: results } = await get("/en/search?q=english+article");
  assert.match(results, /href="\/en\/guides\/project-guide"/);
  assert.match(results, /noindex,follow/);
  assert.doesNotMatch(results, /<link rel="alternate" hreflang=/);
  assert.doesNotMatch((await get("/search?q=english+article")).text, /href="\/guides\/project-guide"/);
  const { text: rss } = await get("/en/feed.xml");
  assert.match(rss, /<language>en<\/language>/);
  assert.ok(rss.includes(base + "/en/news/project-news"));
  assert.doesNotMatch(rss, /Заголовок/);
  const { text: map } = await get("/sitemap.xml");
  assert.match(map, /xmlns:xhtml="http:\/\/www.w3.org\/1999\/xhtml"/);
  const entries = [...map.matchAll(/<url>(.*?)<\/url>/gs)].map(m => m[1]);
  for (const prefix of ["", "/en"]) {
    const rows = entries.filter(row => row.includes(`<loc>${base}${prefix}/news/project-news</loc>`));
    assert.equal(rows.length, 1);
    for (const [lang, part] of [["ru", ""], ["en", "/en"], ["x-default", ""]])
      assert.ok(rows[0].includes(`hreflang="${lang}" href="${base}${part}/news/project-news"`));
  }
  await get("/language.css");
  await get("/reader-en.js");
  assert.doesNotMatch((await get("/editor")).text, /language-switch|hreflang=/);
});

test("only complete translations of the current public version appear, update, redirect or leave the English edition", async t => {
  const { store, get, publish, translate } = await site(t);
  const first = publish("news", "cache-entry");
  const url = "/en/news/cache-entry";
  const absent = async () => {
    await get(url, 404);
    const ruSection = (await get("/news")).text;
    assert.ok(ruSection.includes('href="/en/news"'));
    assert.doesNotMatch(ruSection, /hreflang="en"/);
    for (const path of ["/en/news", "/en/", "/en/feed.xml", "/sitemap.xml", "/en/llms.txt"])
      assert.ok(!(await get(path)).text.includes(url), path);
    assert.doesNotMatch((await get("/news/cache-entry")).text, /hreflang="en"/);
  };
  await absent();
  translate(first, { title: "Incomplete" });
  await absent();
  translate(first, english("First edition"));
  const cached = await get(url);
  assert.match(cached.text, /First edition/);
  await get(url, 304, { "If-None-Match": cached.etag });
  translate(first, english("Corrected edition"));
  assert.match((await get(url, 200, { "If-None-Match": cached.etag })).text, /Corrected edition/);
  const updated = store.save({ ...first, data: { ...first.data, title: "Обновлённая новость" } });
  await absent();
  translate(updated, english("Second edition"));
  assert.match((await get("/en/news")).text, /Second edition/);
  const moved = store.save({ ...updated, slug: "final-address" });
  translate(moved, english("Final edition"));
  assert.equal((await get(url, 301)).location, "/en/news/final-address");
  assert.equal((await get(url + "/", 301)).location, url);
  assert.equal((await get("/news/cache-entry", 301)).location, "/news/final-address");
  assert.match((await get("/en/news/final-address")).text, /Final edition/);
  const archived = store.save({ ...moved, status: "archived" });
  translate(archived, english("No longer public"));
  await get(url, 404);
  await get("/en/news/final-address", 404);
  await get("/news/final-address", 404);
  for (const path of ["/en/news", "/en/", "/en/feed.xml", "/sitemap.xml", "/en/llms.txt"])
    assert.doesNotMatch((await get(path)).text, /final-address|cache-entry|No longer public/);
});

test("the English archive paginates independently and never exposes drafts or scheduled stories", async t => {
  const { base, store, get, publish, translate } = await site(t);
  const stories = Array.from({ length: 13 }, (_, i) => publish("news", "story-" + i));
  for (const story of stories.slice(0, 12)) translate(story, english(story.slug));
  for (const status of ["draft", "scheduled"]) {
    const privateRecord = store.save({
      kind: "news", slug: "private-" + status, status,
      publishedAt: new Date(Date.now() + 600000).toISOString(),
      data: { title: "Скрытый материал", author: "VYX", body: "Текст публикации." },
    });
    translate(privateRecord, english(privateRecord.slug));
    await get("/en/news/" + privateRecord.slug, 404);
  }
  assert.equal((await get("/en", 301)).location, "/en/");
  const p = "/news?page=2";
  await get("/en" + p, 404);
  assert.doesNotMatch((await get(p)).text, /hreflang="en"/);
  assert.doesNotMatch((await get("/sitemap.xml")).text, /\/en\/news\?page=2/);
  translate(stories.at(-1), english("Story 13"));
  const first = (await get("/en/news")).text;
  assert.equal((first.match(/<article class="news-card/g) || []).length, 12);
  assert.match(first, /href="\?page=2"/);
  const second = (await get("/en" + p)).text;
  assert.equal((second.match(/<article class="news-card/g) || []).length, 1);
  assertPair(second, base, p, "en");
  assertPair((await get(p)).text, base, p, "ru");
  assert.ok((await get("/sitemap.xml")).text.includes(`<loc>${base}/en${p}</loc>`));
  for (const path of ["/en/", "/en/news", "/en/search?q=private", "/en/feed.xml", "/en/llms.txt", "/sitemap.xml"])
    assert.doesNotMatch((await get(path)).text, /private-(?:draft|scheduled)/);
});

test("partner links, disclosures and same-page language switching survive a partner edit", async t => {
  const { get, store, translate, publish } = await site(t);
  const partner = publish("partner", "brand", { referralURL: "https://example.org/ref", promo:"VYX-EN" });
  const doc = publish("review","ai-service", { partners:[partner.id], body:"[Провайдер](partner:brand)" });
  translate(doc,{...english("An AI service"),body:"[Provider](partner:brand)"});
  await get("/en/reviews/ai-service",404);
  translate(partner,english("AI provider"));
  const path = "/en/reviews/ai-service";
  const {text} = await get(path);
  assert.ok(text.includes("/go/" + partner.id + "?source=" + doc.id));
  assert.ok(text.includes("VYX-EN"));
  assert.match(text,/hreflang="ru" href="[^"]+\/reviews\/ai-service"/);
  assert.doesNotMatch(text,/\/en\/go\//);
  const edited = store.save({...partner, data:{...partner.data, title:"Новая цена"}});
  await get(path,404);
  assert.ok((await get("/reviews/ai-service")).text.includes("/go/" + partner.id));
  translate(edited,english("New pricing"));
  assert.ok((await get(path)).text.includes("New pricing"));
  assert.equal((await get("/en",301)).location,"/en/");
  await get("/en/editor",404);
  await get("/en/api/comments",404);
});
