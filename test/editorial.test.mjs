import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createEditorialStore, safeURL } from "../server/editorial-store.js";
import { markdown } from "../server/editorial-markdown.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";
import { fail } from "../server/http.js";
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
async function fixture(t) {
  const folder = await mkdtemp(join(tmpdir(), "vyx-editorial-test-"));
  const store = createEditorialStore(folder);
  t.after(async () => {
    store.close();
    await rm(folder, { recursive: true, force: true });
  });
  return store;
}
const guide = (slug = "sample") => ({
  kind: "guide",
  slug,
  status: "published",
  data: {
    title: "Проверяемый гайд",
    summary: "Описание материала",
    body: "## Первый шаг\nТекст\n\n```javascript\nconst example = 1;\n```",
    author: "Редактор",
  },
});
test("content survives reopening, schedules remain private until due, stale updates cannot overwrite and URLs redirect", async (t) => {
  const store = await fixture(t);
  const record = store.save(guide());
  assert.ok(store.visible(record));
  assert.throws(
    () => store.save({ ...record, version: 0 }),
    (e) => e.status === 409,
  );
  const renamed = store.save({ ...record, slug: "renamed" });
  assert.equal(store.redirect("/guides/sample"), record.id);
  assert.equal(renamed.version, 2);
  const schedule = store.save({
    ...guide("scheduled"),
    status: "scheduled",
    publishedAt: new Date(Date.now() + 100000).toISOString(),
  });
  assert.equal(store.visible(schedule), false);
  store.db
    .prepare("UPDATE records SET published_at=? WHERE id=?")
    .run(new Date(Date.now() - 10000).toISOString(), schedule.id);
  assert.equal(store.visible(store.get(schedule.id)), true);
  assert.throws(
    () => store.save({ ...guide("bad-date"), publishedAt: "wrong" }),
    (e) => e.status === 400,
  );
  const second = createEditorialStore(store.root);
  assert.equal(second.get(record.id).slug, "renamed");
  second.close();
});
test("Markdown cannot execute HTML or unsafe URLs and supports tables, code, headings and notes", () => {
  for (const source of [
    "<script>alert(1)</script>",
    "[bad](javascript:alert(1))",
    "![x](data:text/html,test)",
    '<img onerror="alert(1)" src=x>',
  ]) {
    const { html } = markdown(source);
    assert.doesNotMatch(
      html,
      /<script|<img[^>]*onerror|href="javascript:|src="data:/,
    );
  }
  assert.throws(
    () => safeURL("https://user:password@example.com"),
    (e) => e.status === 400,
  );
  assert.throws(
    () => safeURL("//example.com"),
    (e) => e.status === 400,
  );
  const { html, toc } = markdown(
    '## Шаг\n> [!WARNING] Проверка\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst value = "<tag>";\n```',
  );
  assert.equal(toc.length, 1);
  assert.match(html, /<table>/);
  assert.match(html, /syntax-token/);
  assert.match(html, /data-copy-code/);
  assert.match(html, /class="callout warning"/);
  assert.doesNotMatch(html, /<tag>/);
});
test("SSR, CMS authorization, CSRF, public visibility, central referral updates, rate limits and source attribution work end to end", async (t) => {
  const store = await fixture(t),
    editorial = createEditorialHandler({
      directory: store.root,
      store,
      authenticate: async (req) => {
        if (req.headers.cookie !== "editor=yes") fail(401, "Войдите");
        return { id: "editor" };
      },
    });
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port,
    previous = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = base;
  t.after(() => {
    if (previous === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previous;
  });
  const post = (body, origin = base) =>
    fetch(base + "/api/editorial", {
      method: "POST",
      headers: {
        cookie: "editor=yes",
        "Content-Type": "application/json",
        Origin: origin,
      },
      body: JSON.stringify(body),
    });
  assert.equal((await fetch(base + "/api/editorial")).status, 401);
  assert.equal(
    (await post({ action: "save", record: guide() }, "https://evil.test"))
      .status,
    403,
  );
  assert.equal(
    (
      await post({
        action: "save",
        record: {
          ...guide(),
          data: { ...guide().data, categories: ["missing"] },
        },
      })
    ).status,
    400,
  );
  const saved = await (await post({ action: "save", record: guide() })).json();
  const record = saved.record;
  const page = await fetch(base + "/guides/sample");
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /Первый шаг/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /<html lang="ru"/);
  const draft = store.save({ ...guide("private"), status: "draft" });
  assert.equal((await fetch(base + "/guides/private")).status, 404);
  assert.ok(
    !(await (await fetch(base + "/sitemap.xml")).text()).includes(
      "/guides/private",
    ),
  );
  assert.equal((await fetch(base + "/guides?page=400")).status, 404);
  const partner = store.save({
    kind: "partner",
    slug: "partner",
    status: "published",
    data: {
      title: "Программа",
      referralURL: "https://example.com/first",
      active: true,
    },
  });
  store.save({ ...record, data: { ...record.data, partners: [partner.id] } });
  let result = await fetch(
    base + "/go/" + partner.id + "?source=" + record.id,
    { redirect: "manual" },
  );
  assert.equal(result.headers.get("location"), "https://example.com/first");
  assert.equal(store.stats()[0].source_id, record.id);
  store.save({
    ...partner,
    data: { ...partner.data, referralURL: "https://example.com/new" },
  });
  result = await fetch(base + "/go/" + partner.id + "?url=https://evil.test", {
    redirect: "manual",
  });
  assert.equal(result.headers.get("location"), "https://example.com/new");
  assert.match(
    await (await fetch(base + "/guides/sample")).text(),
    /rel="sponsored nofollow noopener"/,
  );
  for (let i = 0; i < 5; i++)
    result = await fetch(base + "/go/" + partner.id, { redirect: "manual" });
  assert.equal(result.status, 429);
  const updated = store.get(partner.id);
  store.save({ ...updated, status: "archived" });
  assert.equal(
    (await fetch(base + "/go/" + partner.id, { redirect: "manual" })).status,
    404,
  );
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLXcAAAAASUVORK5CYII=",
    "base64",
  );
  const uploaded = await fetch(base + "/api/editorial?action=upload", {
    method: "POST",
    headers: {
      cookie: "editor=yes",
      Origin: base,
      "Content-Type": "image/png",
    },
    body: png,
  });
  assert.equal(uploaded.status, 200);
  const file = await uploaded.json();
  assert.deepEqual(
    Buffer.from(await (await fetch(base + file.url)).arrayBuffer()),
    png,
  );
  const fake = await fetch(base + "/api/editorial?action=upload", {
    method: "POST",
    headers: {
      cookie: "editor=yes",
      Origin: base,
      "Content-Type": "image/png",
    },
    body: "<script>bad</script>",
  });
  assert.equal(fake.status, 415);
  assert.equal((await fetch(base + "/search?q=Проверяемый")).status, 200);
  const missing = await fetch(base + "/missing-editorial-page");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Открыть поиск/);
  const preview = await (
    await post({
      action: "preview",
      record: {
        ...guide(),
        data: { ...guide().data, title: "Предпросмотр полного материала" },
      },
    })
  ).json();
  assert.match(preview.html, /Предпросмотр полного материала/);
  assert.match(preview.html, /В этом материале/);
  assert.equal(store.all().filter((r) => r.kind === "guide").length, 2);
  const inline = markdown("[Текст](partner:sample)", {
    partnerLink: () => ({ href: "/go/example" }),
  }).html;
  assert.match(inline, /rel="sponsored nofollow noopener"/);
});

test("editorial backup restores a consistent database and media archive", async (t) => {
  const store = await fixture(t);
  const record = store.save(guide());
  await mkdir(join(store.root, "media"));
  await writeFile(join(store.root, "media", "sample.bin"), "media");
  await mkdir(join(store.root, "media-variants", "w640"), { recursive: true });
  await writeFile(join(store.root, "media-variants", "w640", "copy.webp"), "copy");
  const destination = join(store.root, "..", "backup-" + record.id);
  t.after(() => rm(destination, { recursive: true, force: true }));
  const result = spawnSync(
    process.execPath,
    ["scripts/editorial-backup.mjs", destination],
    {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, VYX_EDITORIAL_DIR: store.root },
      encoding: "utf8",
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const restored = new DatabaseSync(join(destination, "content.sqlite"), {
    readOnly: true,
  });
  assert.equal(
    restored.prepare("SELECT slug FROM records WHERE id=?").get(record.id).slug,
    "sample",
  );
  restored.close();
  const archive = spawnSync(
    "/usr/bin/tar",
    ["-tzf", join(destination, "editorial-media.tar.gz")],
    { encoding: "utf8" },
  );
  assert.equal(archive.status, 0);
  assert.match(archive.stdout, /media\/sample.bin/);
  // Image copies are rebuilt on demand and stay out of the backup.
  assert.doesNotMatch(archive.stdout, /media-variants/);
});
