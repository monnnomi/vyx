import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEditorialHandler } from "../server/editorial.js";
import { createEditorialStore } from "../server/editorial-store.js";
import { createStandaloneServer } from "../server/standalone.js";
import { fail } from "../server/http.js";

const forum = "/api/forum";
const readers = "/api/comments";
const moderation = "/api/editorial?action=forum";
const editor = "editor=local";
const foreign = "https://other.invalid";
const topic = {
  action: "create", board: "gpt", title: "Как сравнить ответы моделей?",
  text: "Какие критерии вы используете при оценке?",
};

async function site(t) {
  const root = await mkdtemp(join(tmpdir(), "vyx-reader-forum-"));
  const store = createEditorialStore(root);
  const editorial = createEditorialHandler({
    directory: root, store,
    authenticate: async req => {
      if (req.headers.cookie !== editor) fail(401, "Войдите в редакцию.");
      return { id: "local-editor" };
    },
  });
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const previous = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = base;
  t.after(async () => {
    if (previous === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previous;
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
    editorial.closeAnalytics();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  async function page(path, status = 200) {
    const res = await fetch(base + path, { redirect: "manual" });
    assert.equal(res.status, status, path);
    return res.text();
  }
  async function request(path, body, cookie = "", origin = base) {
    const res = await fetch(base + path, {
      redirect: "manual", headers: { cookie, origin, "content-type": "application/json" },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    return { status: res.status, data: await res.json(), cookie: res.headers.get("set-cookie")?.split(";")[0] };
  }
  async function ok(...args) {
    const result = await request(...args);
    assert.equal(result.status, 200, result.data.error || args[0]);
    return result;
  }
  async function deny(...args) {
    const { status, data } = await request(...args);
    assert.ok(status >= 400 && status < 500 && status !== 429, `Unexpected status ${status} for ${args[0]}`);
    assert.ok(data.error);
    return status;
  }
  async function register(login) {
    const { cookie } = await ok(readers, { action: "register", login, password: randomUUID() });
    assert.ok(cookie);
    return { login, cookie };
  }
  async function write(user, body) {
    const { data } = await ok(forum, { ...body, asLogin: user.login }, user.cookie);
    assert.equal(data.ok, true);
    if (body.action === "report") return;
    assert.match(data.path, /^\/forum(?:\/|$)/);
    if (body.action === "delete") return data.path;
    const match = body.action === "create" ? data.path.match(/^\/forum\/t\/([1-9]\d*)$/)
      : data.path.match(/^\/forum\/t\/[1-9]\d*(?:\?page=\d+)?#post-([1-9]\d*)$/);
    assert.ok(match, data.path);
    if (body.action === "reply") assert.equal(data.path.split(/[?#]/)[0], "/forum/t/" + body.topic);
    return { id: Number(match[1]), path: data.path };
  }
  const queue = async (filter, suffix = "") =>
    (await ok(moderation + "&filter=" + filter + suffix, undefined, editor)).data;
  const moderate = async (action, id) =>
    assert.deepEqual((await ok(moderation, { action, id }, editor)).data, { ok: true });
  return { store, page, ok, deny, register, write, queue, moderate };
}

test("guests can read all six boards and threads, but cannot post, delete or report even with a guest cookie", async t => {
  const { store, page, ok, deny, register, write, queue } = await site(t);
  const index = await page("/forum");
  assert.match(await page("/"), /href="\/forum"/);
  assert.match(index, /src="\/reader-forum.js"/);
  assert.match(index, /href="\/reader-forum.css"/);
  assert.match(await page("/editor"), /href="\/editor\?section=forum"/);
  for (const board of ["general", "gpt", "claude", "deepseek", "gemini", "local"]) {
    assert.ok(index.includes("/forum/" + board), board);
    await page("/forum/" + board);
  }
  for (const path of ["/topics", "/topics/1", "/api/vyx"]) await page(path, 410);
  await deny(forum);
  const reader = await register("Ирина");
  const thread = await write(reader, topic);
  assert.ok((await page("/forum/gpt")).includes(thread.path));
  assert.ok(!(await page("/forum/claude")).includes(thread.path));
  assert.ok((await page(thread.path)).includes(topic.text));
  const news = store.save({ kind: "news", slug: "demo", status: "published",
    data: { title: "Пример новости", author: "VYX", body: "Текст новости" } });
  const { cookie } = await ok(readers, { action: "add", article: news.id, text: "Гостевой отзыв" });
  assert.ok(cookie);
  for (const guest of ["", cookie]) {
    for (const body of [
      { ...topic, title: "Вопрос гостя" }, { action: "reply", topic: thread.id, text: "Ответ гостя" },
      { action: "report", id: thread.id }, { action: "delete", id: thread.id },
    ]) await deny(forum, { ...body, asLogin: guest ? reader.login : null }, guest);
  }
  assert.deepEqual((await queue("published")).counts, { published: 1, hidden: 0, reported: 0 });
});

test("forum escapes text, keeps replies on their own thread and rejects duplicate submissions", async t => {
  const { page, register, write, deny, queue } = await site(t);
  const user = await register("Kira67");
  const data = { ...topic, title: "Символы <title> & HTML", text: "Как вывести <strong>пример</strong>?" };
  const a = await write(user, data);
  const b = await write(user, { ...topic, board: "local" });
  const reply = { action: "reply", topic: a.id, text: "Нужен <em>текст</em>." };
  const answer = await write(user, reply);
  const html = await page(answer.path);
  assert.match(html, /&lt;title&gt; &amp; HTML/);
  assert.match(html, /&lt;strong&gt;пример&lt;\/strong&gt;/);
  assert.match(html, /&lt;em&gt;текст&lt;\/em&gt;/);
  assert.doesNotMatch(html, /<strong>пример|<em>текст/);
  assert.ok(html.includes(`id="post-${answer.id}"`));
  assert.doesNotMatch(await page(b.path), /Нужен|&lt;strong&gt;пример/);
  await page("/forum/t/" + answer.id, 404);
  await deny(forum, { ...data, asLogin: user.login }, user.cookie);
  await deny(forum, { ...reply, asLogin: user.login }, user.cookie);
  await deny(forum, { ...reply, topic: answer.id, text: "Ответ на ответ", asLogin: user.login }, user.cookie);
  assert.equal((await queue("published")).counts.published, 3);
});

test("forum writes require the current account and same origin and only authors can remove their posts", async t => {
  const { page, register, write, ok, deny, queue } = await site(t);
  const a = await register("Алина");
  const b = await register("Nikita");
  const thread = await write(a, topic);
  const reply = { action: "reply", topic: thread.id, text: "Сравниваю по времени и качеству." };
  assert.equal(await deny(forum, { ...reply, asLogin: b.login }, b.cookie, foreign), 403);
  await deny(forum, { ...reply, asLogin: a.login }, b.cookie);
  assert.equal(await deny(readers, { action: "logout", asLogin: a.login }, b.cookie), 409);
  const comment = await write(b, reply);
  await deny(forum, { action: "delete", id: thread.id, asLogin: b.login }, b.cookie);
  await deny(forum, { action: "delete", id: comment.id, asLogin: a.login }, a.cookie);
  await deny(forum, { action: "report", id: thread.id, asLogin: a.login }, a.cookie);
  await write(b, { action: "delete", id: comment.id });
  assert.ok(!(await page(thread.path)).includes(reply.text));
  await write(b, { ...reply, text: "Дополнительное мнение" });
  await ok(readers, { action: "logout", asLogin: b.login }, b.cookie);
  await deny(forum, { ...reply, text: "После выхода", asLogin: b.login }, b.cookie);
  await write(a, { action: "delete", id: thread.id });
  await page(thread.path, 404);
  assert.equal((await queue("published")).items.length, 0);
  assert.equal((await queue("hidden")).items.length, 0);
});

test("only editors moderate reports, hiding and restoring a topic preserves replies and their own visibility", async t => {
  const { page, register, write, deny, queue, moderate } = await site(t);
  const a = await register("Mira");
  const b = await register("Anton");
  const thread = await write(a, topic);
  const reply = { action: "reply", topic: thread.id, text: "Учитываю стабильность результата" };
  const answer = await write(b, reply);
  await write(b, { action: "report", id: thread.id });
  await write(a, { action: "report", id: answer.id });
  await write(a, { action: "report", id: answer.id });
  const hide = { action: "hide", id: thread.id };
  await deny(moderation + "&filter=reported");
  await deny(moderation + "&filter=reported", undefined, a.cookie);
  await deny(moderation, hide, b.cookie);
  assert.equal(await deny(moderation, hide, editor, foreign), 403);
  const reported = await queue("reported");
  assert.equal(reported.counts.reported, 2);
  const item = reported.items.find(row => row.id === answer.id);
  assert.equal(item.isTopic, false);
  assert.equal(item.author, b.login);
  assert.equal(item.article.title, topic.title);
  assert.ok(item.article.path.startsWith(thread.path));
  assert.equal(item.reports, 1);
  assert.equal(reported.items.find(row => row.id === thread.id).isTopic, true);
  await moderate("dismiss", answer.id);
  assert.equal((await queue("reported")).counts.reported, 1);
  await moderate("hide", answer.id);
  assert.ok(!(await page(thread.path)).includes(reply.text));
  await moderate("hide", thread.id);
  assert.ok((await queue("hidden")).items.some(row => row.id === thread.id && row.hidden));
  assert.ok(!(await page("/forum/gpt")).includes(thread.path));
  assert.ok(!(await page("/forum")).includes(topic.title));
  await page(thread.path, 404);
  await deny(forum, { ...reply, text: "Новое мнение", asLogin: b.login }, b.cookie);
  await moderate("restore", thread.id);
  assert.ok(!(await page(thread.path)).includes(reply.text));
  await moderate("restore", answer.id);
  assert.ok((await page(thread.path)).includes(reply.text));
  await moderate("hide", thread.id);
  await page(thread.path, 404);
  await deny(forum, { action: "report", id: answer.id, asLogin: a.login }, a.cookie);
  assert.equal((await queue("published")).items.find(row => row.id === answer.id).article.path, null);
  await moderate("restore", thread.id);
  assert.ok((await page(thread.path)).includes(reply.text));
});

test("forum rejects unknown boards, invalid lengths and promotional links", async t => {
  const { register, deny, queue } = await site(t);
  const user = await register("Читатель");
  for (const invalid of [
    { board: "unknown" }, { title: "абв" }, { title: "а".repeat(141) }, { text: " " },
    { text: "я".repeat(4001) }, { text: "Переход https://example.org" }, { title: "Тема https://example.org" },
  ]) await deny(forum, { ...topic, ...invalid, asLogin: user.login }, user.cookie);
  assert.equal((await queue("published")).items.length, 0);
});

test("forum pagination covers older topics and links directly to the new reply on its own page", async t => {
  const { register, write, page, store, queue, moderate } = await site(t);
  const reader = await register("Михаил");
  const thread = await write(reader, topic);
  // Seed the page boundary in temporary SQLite without exhausting user posting quotas.
  const seed = store.db.prepare(`INSERT INTO forum_posts(topic,board,title,text,owner,author,created)
    SELECT ?,board,?,?,owner,author,created+? FROM forum_posts WHERE id=?`);
  for (let n = 1; n <= 20; n++) {
    seed.run(null, "Сравнение номер " + n, "Вопрос " + n, -n, thread.id);
    seed.run(thread.id, null, "Предыдущий ответ " + n, 0, thread.id);
  }
  const answer = await write(reader, { action: "reply", topic: thread.id, text: "Двадцать первый ответ" });
  assert.ok((await page(answer.path)).includes(`id="post-${answer.id}"`));
  const [first, second] = await Promise.all([page(thread.path), page(thread.path + "?page=2")]);
  const ids = html => [...html.matchAll(/id="post-(\d+)"/g)].map(match => Number(match[1])).filter(id => id !== thread.id);
  assert.equal(ids(first).length, 20);
  assert.equal(ids(second).length, 1);
  assert.equal(new Set([...ids(first), ...ids(second)]).size, 21);
  const board = await page("/forum/gpt");
  const older = await page("/forum/gpt?page=2");
  assert.ok(board.includes("?page=2"));
  for (let n = 1; n <= 20; n++) {
    const pattern = new RegExp("Сравнение номер " + n + "(?![0-9])");
    assert.notEqual(pattern.test(board), pattern.test(older));
  }
  const recent = await queue("published");
  assert.ok(recent.next);
  assert.equal(recent.items.find(row => row.id === answer.id).article.path, answer.path);
  const earlier = await queue("published", "&before=" + recent.next);
  const seen = new Set(recent.items.map(row => row.id));
  assert.ok(earlier.items.length > 0 && earlier.items.every(row => !seen.has(row.id)));
  await moderate("hide", ids(first)[0]);
  await page(thread.path + "?page=2", 404);
  assert.equal((await queue("published")).items.find(row => row.id === answer.id).article.path,
    thread.path + "#post-" + answer.id);
  const another = await write(reader, { action: "reply", topic: thread.id, text: "Продолжение" });
  const last = await write(reader, { action: "reply", topic: thread.id, text: "Итог" });
  assert.equal(await write(reader, { action: "delete", id: another.id }), thread.path + "?page=2");
  assert.equal(await write(reader, { action: "delete", id: last.id }), thread.path);
});
