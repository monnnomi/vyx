import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorialStore } from "../server/editorial-store.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "vyx-news-motion-"));
  const store = createEditorialStore(directory);
  const editorial = createEditorialHandler({ directory, store, authenticate: async () => null });
  const server = createStandaloneServer({ editorial, handlers: {} });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const get = async (path, type = /^text\/html\b/) => {
    const response = await fetch(base + path, { redirect: "error" });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), type, path);
    return response.text();
  };
  const publish = (slug, title, cover = "/ai-mark.svg", kind = "news") =>
    store.save({
      slug, kind, status: "published",
      data: { title, cover, coverAlt: "Обложка " + slug, author: "VYX", summary: "Описание", body: "Текст публикации." },
    });
  return { get, publish };
}

function assertAssets(html) {
  assert.match(html, /<link\b[^>]*href="\/news-motion\.css(?:\?[^"]*)?"/);
  assert.match(html, /<script\b[^>]*src="\/news-motion\.js(?:\?[^"]*)?"/);
}

test("news scripts and styles are public and scoped to the news experience", async t => {
  const { get, publish } = await fixture(t);
  publish("test-guide", "Гайд", "/ai-mark.svg", "guide");
  assert.ok((await get("/news-motion.js", /^(?:application|text)\/javascript\b/)).trim());
  const css = await get("/news-motion.css", /^text\/css\b/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  for (const path of ["/guides", "/guides/test-guide", "/search", "/editor"]) {
    assert.doesNotMatch(await get(path), /news-motion\.(?:css|js)|news-emblem|lead-replay|--story-image:/, path);
  }
  const home = await get("/");
  assertAssets(home);
  assert.match(home, /<button[^>]*class="news-emblem"[^>]*aria-label="[^"]+"/);
  assert.doesNotMatch(home, /lead-replay|lead-visual/);
});

test("only the unfiltered lead gets a replay button and each news link pairs with its own article", async t => {
  const { get, publish } = await fixture(t);
  // Sharing one source file across stories must not create duplicate transition names.
  for (let i = 0; i < 13; i++) publish("story-" + i, "Новость " + i);
  for (const path of ["/", "/news"]) {
    const html = await get(path);
    assertAssets(html);
    if (path === "/news") assert.doesNotMatch(html, /news-emblem/);
    const cards = html.match(/<article class="news-card[^"]*">[\s\S]*?<\/article>/g);
    assert.equal(cards.length, path === "/" ? 6 : 12);
    const [first, ...others] = cards;
    assert.equal(html.match(/class="lead-replay"/g)?.length, 1);
    assert.match(first, /data-scene="light"/);
    // The accessible replay control is a sibling of the cover link, hidden without JS.
    assert.match(first, /<a [^>]*class="news-image"[^>]*><img [^>]*fetchpriority="high"[^>]*><\/a>\s*<button [^>]*class="lead-replay"[^>]*hidden[^>]*aria-label="[^"]+"/);
    assert.doesNotMatch(others.join(""), /lead-replay|lead-visual|lead-read/);
    const names = new Set();
    for (const card of cards) {
      const link = card.match(/<a class="news-image" href="([^"]+)"[^>]*--story-image:([\w-]+)/);
      assert.ok(link, "each cover has a link and transition name");
      const [, href, name] = link;
      assert.ok(card.includes('<h2><a href="' + href + '">'));
      assert.ok(!names.has(name), name);
      names.add(name);
      if (card === first) assert.ok(card.includes('class="lead-read" href="' + href + '"'));
      const page = await get(href);
      assertAssets(page);
      assert.doesNotMatch(page, /news-emblem|lead-replay|lead-visual/);
      assert.equal(page.match(/<img class="article-cover"[^>]*--story-image:([\w-]+)/)?.[1], name);
    }
  }
  for (const path of ["/news?page=2", "/news?q=" + encodeURIComponent("Новость")]) {
    const html = await get(path);
    assertAssets(html);
    assert.match(html, /class="news-image"[^>]*--story-image:/);
    assert.doesNotMatch(html, /news-emblem|lead-replay|lead-visual|lead-read/);
  }
});

test("the textile scene retains the original image, alt and article link", async t => {
  const { get, publish } = await fixture(t);
  publish("fabric", "ComfyUI добавила бесшовные текстуры");
  for (const path of ["/", "/news"]) {
    const html = await get(path);
    assert.match(html, /data-scene="silk"/);
    assert.match(html, /<a [^>]*href="\/news\/fabric"[^>]*><img src="\/ai-mark\.svg"[^>]*alt="Обложка fabric"/);
  }
});

test("no replay or orphaned transition without a cover, even for a textile story", async t => {
  const { get, publish } = await fixture(t);
  publish("no-image", "ComfyUI добавила бесшовные текстуры", "");
  for (const path of ["/", "/news", "/news/no-image"]) {
    const html = await get(path);
    assert.doesNotMatch(html, /lead-visual|lead-replay|--story-image:|class="article-cover"/);
    if (path !== "/news/no-image") assert.match(html, /<h2><a href="\/news\/no-image">/);
    else assert.match(html, /Текст публикации/);
  }
});
