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

const api = "/api/comments";
const moderation = "/api/editorial?action=comments";
const admin = "editor=local";
const foreign = "https://other.invalid";
const entry = (kind, slug = "sample") => ({
  kind, slug, status: "published",
  data: { title: "Тестовый материал", summary: "Описание", author: "VYX", body: "Текст публикации" },
});

async function site(t) {
  const root = await mkdtemp(join(tmpdir(), "vyx-discussion-"));
  const store = createEditorialStore(root);
  const news = store.save(entry("news"));
  const guide = store.save(entry("guide"));
  const review = store.save(entry("review"));
  const editorial = createEditorialHandler({
    directory: root, store,
    authenticate: async req => {
      if (req.headers.cookie !== admin) fail(401, "Войдите в редакцию.");
      return { id: "local-editor" };
    },
  });
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const previous = process.env.PUBLIC_APP_URL;
  const base = "http://127.0.0.1:" + server.address().port;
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
  const page = async (path, cookie = "") => {
    const response = await fetch(base + path, { headers: { cookie } });
    assert.equal(response.status, 200, path);
    return response.text();
  };
  const request = async (path, payload, cookie = "", origin = base) => {
    const response = await fetch(base + path, payload === undefined ? { headers: { cookie } } : {
      method: "POST", headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie") };
  };
  const ok = async (...args) => {
    const result = await request(...args);
    assert.equal(result.status, 200, result.data.error || args[0]);
    return result;
  };
  const reject = async (...args) => {
    const { status, data } = await request(...args);
    assert.ok(status >= 400 && status < 500, `Unexpected status ${status} for ${args[0]}`);
    assert.deepEqual(Object.keys(data), ["error"]);
    return status;
  };
  const list = async (id, cookie, suffix = "") =>
    (await ok(api + "?article=" + id + suffix, undefined, cookie)).data;
  const queue = async filter => (await ok(moderation + "&filter=" + filter, undefined, admin)).data;
  return { store, news, guide, review, page, request, ok, reject, list, queue };
}

function sessionCookie({ cookie, data }) {
  assert.match(cookie, /; HttpOnly/i);
  assert.match(cookie, /; Secure/i);
  assert.match(cookie, /; SameSite=(Lax|Strict)/i);
  const pair = cookie.split(";")[0];
  assert.ok(!pair.startsWith("vyx_session="));
  assert.ok(!JSON.stringify(data).includes(pair.split("=")[1]));
  return pair;
}

test("only publicly visible editorial articles support discussion, including after a slug change", async t => {
  const { store, news, guide, review, page, ok, reject, list, queue } = await site(t);
  let guest;
  for (const [section, article] of [["news", news], ["guides", guide], ["reviews", review]]) {
    const html = await page("/" + section + "/sample");
    assert.match(html, /id="comments"/);
    assert.ok(html.includes(`data-discussion="${article.id}"`));
    assert.equal(html.match(/\bdata-article-like\b/g)?.length, 2);
    assert.equal((await list(article.id)).total, 0);
    const added = await ok(api, { action: "add", article: article.id, text: "Обсуждаем " + article.kind }, guest);
    guest ??= sessionCookie(added);
    await ok(api, { action: "like", article: article.id, asLogin: null, liked: true }, guest);
    assert.equal((await list(article.id, guest)).liked, true);
    assert.equal((await list(article.id)).total, 1);
  }
  const tool = store.save(entry("tool"));
  for (const path of ["/", "/news", "/tools/sample", "/editor"]) {
    assert.doesNotMatch(await page(path), /data-discussion=|id="comments"|data-article-like/);
  }
  const preview = await ok("/api/editorial", { action: "preview", record: news }, admin);
  assert.doesNotMatch(preview.data.html, /data-discussion=|id="comments"|data-article-like/);
  const renamed = store.save({ ...news, slug: "updated" });
  assert.ok((await page("/news/updated")).includes(`data-discussion="${news.id}"`));
  assert.equal((await list(renamed.id)).items[0].text, "Обсуждаем news");
  assert.equal((await list(renamed.id, guest)).liked, true);
  assert.ok((await queue("published")).items.some(c => c.article.path === "/news/updated"));
  const archived = store.save({ ...renamed, status: "archived" });
  const draft = store.save({ ...entry("review", "draft"), status: "draft" });
  const future = store.save({ ...entry("guide", "later"), status: "scheduled",
    publishedAt: new Date(Date.now() + 86400000).toISOString() });
  for (const article of [archived.id, draft.id, future.id, tool.id, randomUUID()]) {
    await reject(api + "?article=" + article);
    await reject(api, { action: "add", article, text: "Недоступная запись" });
    await reject(api, { action: "like", article, asLogin: null, liked: true }, guest);
  }
});

test("reader login survives a new session, logout invalidates the old one and readers cannot moderate", async t => {
  const { news, ok, reject, list, page } = await site(t);
  const credentials = { login: "Читатель_1", password: randomUUID() };
  assert.deepEqual((await ok(api)).data, { user: null });
  const result = await ok(api, { action: "register", ...credentials });
  const cookie = sessionCookie(result);
  const account = { user: { login: credentials.login } };
  assert.deepEqual(result.data, account);
  assert.deepEqual((await ok(api, undefined, cookie)).data, account);
  await reject(api, { action: "register", ...credentials, login: credentials.login.toLowerCase() });
  const article = news.id;
  await ok(api, { action: "add", article, text: "Комментарий читателя" }, cookie);
  const [comment] = (await list(article, cookie)).items;
  assert.equal(comment.author, credentials.login);
  assert.equal(comment.mine, true);
  assert.equal(comment.guest, false);
  assert.doesNotMatch(await page("/news/sample", cookie), /Читатель_1/);
  await reject(moderation + "&filter=published", undefined, cookie);
  await reject(moderation, { action: "hide", id: comment.id }, cookie);
  assert.equal(await reject(api, { action: "logout" }, cookie, foreign), 403);
  assert.deepEqual((await ok(api, { action: "logout" }, cookie)).data, { user: null });
  assert.deepEqual((await ok(api, undefined, cookie)).data, { user: null });
  const remove = { action: "delete", article, id: comment.id };
  await reject(api, remove, cookie);
  await reject(api, { action: "login", ...credentials, password: randomUUID() });
  const session = sessionCookie(await ok(api, { action: "login", ...credentials }));
  assert.notEqual(cookie, session);
  assert.equal((await list(article, session)).items[0].mine, true);
  await ok(api, remove, session);
  assert.equal((await list(article)).total, 0);
});

test("guest authorship, reply context, pagination and deletion are scoped to one discussion", async t => {
  const { news, review, ok, reject, list } = await site(t);
  const article = news.id;
  const text = "Первое впечатление";
  const guest = sessionCookie(await ok(api, { action: "add", article, text }));
  const [parent] = (await list(article, guest)).items;
  assert.equal(parent.guest, true);
  assert.equal(parent.mine, true);
  assert.match(parent.author, /^Гость/);
  const reply = { action: "add", article, parent: parent.id, text: "Согласен!" };
  await reject(api, { ...reply, article: review.id });
  const other = sessionCookie(await ok(api, reply));
  const { total, items: [child, original] } = await list(article, other);
  assert.equal(total, 2);
  assert.equal(original.mine, false);
  assert.equal(child.mine, true);
  assert.equal(child.replyTo.id, parent.id);
  assert.equal(child.replyTo.text, text);
  assert.deepEqual((await list(article, other, "&before=" + child.id)).items, [original]);
  const remove = { action: "delete", article, id: parent.id };
  await reject(api, remove, other);
  await reject(api, { ...remove, article: review.id }, guest);
  await ok(api, remove, guest);
  const remaining = await list(article);
  assert.equal(remaining.total, 1);
  assert.equal(remaining.items[0].mine, false);
  assert.ok(!JSON.stringify(remaining).includes(text));
  await reject(api, { ...reply, text: "Поздний ответ" }, other);
});

test("only the editor can see reports, dismiss them, hide comments and restore them", async t => {
  const { guide, ok, reject, list, page, queue } = await site(t);
  const article = guide.id;
  const text = "Текст скрытого сообщения";
  await ok(api, { action: "add", article, text });
  const [{ id }] = (await list(article)).items;
  await ok(api, { action: "add", article, parent: id, text: "Вопрос" });
  const report = { action: "report", article, id };
  const reporter = sessionCookie(await ok(api, report));
  assert.equal((await list(article, reporter)).items[1].reported, true);
  assert.equal((await list(article)).items[1].reported, false);
  await reject(moderation + "&filter=reported");
  const reports = await queue("reported");
  assert.deepEqual(reports.counts, { published: 2, reported: 1, hidden: 0 });
  assert.equal(reports.items.length, 1);
  assert.equal(reports.items[0].reports, 1);
  assert.equal(reports.items[0].article.path, "/guides/sample");
  const hide = { action: "hide", id };
  assert.equal(await reject(moderation, hide, admin, foreign), 403);
  await ok(moderation, hide, admin);
  const hidden = await queue("hidden");
  assert.equal(hidden.items[0].text, text);
  assert.equal(hidden.items[0].reports, 1);
  assert.ok(!JSON.stringify(await list(article)).includes(text));
  assert.ok(!(await page("/editor?section=comments")).includes(text));
  await ok(moderation, { action: "restore", id }, admin);
  assert.deepEqual((await queue("published")).counts, { published: 2, reported: 0, hidden: 0 });
  assert.equal((await list(article, reporter)).items[1].reported, false);
  await ok(api, report);
  await ok(moderation, { action: "dismiss", id }, admin);
  assert.equal((await queue("reported")).items.length, 0);
  assert.equal((await list(article)).total, 2);
});

test("invalid logins, cross-site writes, links, empty and oversized comments are rejected", async t => {
  const { news, ok, reject, list } = await site(t);
  const password = randomUUID();
  for (const login of ["ab", "123nick", "Tест", "Ник с пробелом"]) {
    await reject(api, { action: "register", login, password });
  }
  await reject(api, { action: "register", login: "Reader", password: "short" });
  const add = { action: "add", article: news.id, text: "Проверка" };
  assert.equal(await reject(api, add, "", foreign), 403);
  for (const text of [" ", "а".repeat(2001), "Ссылка https://example.org", "asp.net/path", "https://ASP.NET", null]) {
    await reject(api, { ...add, text });
  }
  assert.equal((await list(news.id)).total, 0);
  await ok(api, { ...add, text: "На ASP.NET это работает? Проверил на ML.NET и VB.NET." });
});

test("stale login, repeated messages and reports stay scoped to the author and the session", async t => {
  const { news, ok, reject, list, queue, store } = await site(t);
  const add = { action: "add", article: news.id, text: "Обсудим?", asLogin: null };
  const guest = sessionCookie(await ok(api, add));
  await reject(api, add, guest);
  const id = (await list(news.id)).items[0].id;
  const credentials = { login: "Kira67", password: randomUUID() };
  const login = sessionCookie(await ok(api, { action: "register", ...credentials }, guest));
  const both = guest + "; " + login;
  await reject(api, add, both);
  await reject(api, { ...add, asLogin: credentials.login }, guest);
  await ok(api, { ...add, asLogin: credentials.login, text: "Добрый день!" }, both);
  const flag = { action: "report", article: news.id, id };
  await reject(api, flag, guest);
  await ok(api, flag, both);
  await ok(api, flag, both);
  assert.equal((await queue("reported")).items[0].reports, 1);
  assert.equal((await list(news.id, both)).items[1].mine, false);
  await ok(api, {action:"logout"}, both);
  const after = await list(news.id, both);
  assert.equal(after.user, null);
  assert.equal(after.items[1].mine, true);
  assert.equal(after.items[0].mine, false);
  assert.ok(!JSON.stringify(after).includes(credentials.password));
  assert.deepEqual(Object.keys(after.items[0]).sort(), ["author","createdAt","guest","id","liked","likes","mine","replyTo","reported","text"]);
  store.db.exec("UPDATE reader_sessions SET expires=0");
  assert.equal((await list(news.id, guest)).items[1].mine, false);
  await reject(api, { action: "delete", article: news.id, id }, guest);
});

test("discussion is paginated, read-only until posting and rate limited even without cookies", async t => {
  const { news, ok, list, queue, reject, store } = await site(t);
  assert.equal((await ok(api + "?article=" + news.id)).cookie, null);
  for (let n = 0; n < 12; n++)
    await ok(api, { action: "add", article: news.id, text: "Отзыв " + n });
  assert.equal(await reject(api, { action: "add", article: news.id, text: "Ещё один" }), 429);
  store.db.exec("INSERT INTO reader_comments(article,owner,author,text,created) SELECT article,owner,author,text,created FROM reader_comments");
  const latest = await list(news.id);
  assert.equal(latest.total, 24);
  assert.equal(latest.items.length, 20);
  assert.equal((await queue("published")).next, latest.next);
  const earlier = await list(news.id, "", "&before=" + latest.next);
  assert.equal(earlier.next, null);
  assert.equal(new Set([...latest.items,...earlier.items].map(r => r.id)).size, 24);
});

test("article likes require a confirmed guest cookie and persist separately for each reader across logins", async t => {
  const { news, ok, request, reject, list } = await site(t);
  const article = news.id;
  const like = { action: "like", article, liked: true, asLogin: null };
  const unlike = { ...like, liked: false };
  const startGuest = async () => {
    const first = await request(api, like);
    assert.equal(first.status, 202);
    assert.deepEqual(first.data, { needsSession: true });
    return sessionCookie(first);
  };
  const guest = await startGuest();
  assert.equal((await list(article, guest)).likes, 0);
  assert.equal(await reject(api, like, guest, foreign), 403);
  await reject(api, { ...like, liked: "false" }, guest);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await ok(api, like, guest)).data, { ok: true, likes: 1, liked: true });
  }
  const anonymous = await ok(api, unlike);
  assert.equal(anonymous.cookie, null);
  assert.deepEqual(anonymous.data, { ok: true, likes: 1, liked: false });
  const other = await startGuest();
  assert.equal((await list(article, other)).liked, false);
  assert.equal((await ok(api, like, other)).data.likes, 2);
  const credentials = { login: "Lena42", password: randomUUID() };
  const account = sessionCookie(await ok(api, { action: "register", ...credentials }, guest));
  const both = guest + "; " + account;
  const memberLike = { ...like, asLogin: credentials.login };
  assert.equal((await list(article, both)).liked, false);
  await reject(api, like, both);
  assert.equal((await ok(api, memberLike, both)).data.likes, 3);
  await ok(api, { action: "logout" }, both);
  await reject(api, memberLike, both);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await ok(api, unlike, guest)).data, { ok: true, likes: 2, liked: false });
  }
  const again = sessionCookie(await ok(api, { action: "login", ...credentials }));
  assert.equal((await list(article, again)).liked, true);
  assert.equal((await ok(api, memberLike, again)).data.likes, 2);
});

test("comment likes are independent of article likes and respect ownership, visibility and moderation", async t => {
  const { store, guide, review, ok, reject, list } = await site(t);
  const article = guide.id;
  const guest = sessionCookie(await ok(api, { action: "add", article, text: "Полезный разбор" }));
  const [{ id }] = (await list(article)).items;
  const like = { action: "like", article, id, liked: true, asLogin: null };
  await reject(api, { ...like, article: review.id }, guest);
  await reject(api, { ...like, id: 0 }, guest);
  await reject(api, { ...like, id: null }, guest);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual((await ok(api, like, guest)).data, { ok: true, likes: 1, liked: true });
  }
  const publicView = await list(article);
  assert.equal(publicView.likes, 0);
  assert.equal(publicView.items[0].likes, 1);
  assert.equal(publicView.items[0].liked, false);
  await ok(moderation, { action: "hide", id }, admin);
  await reject(api, { ...like, liked: false }, guest);
  await ok(moderation, { action: "restore", id }, admin);
  assert.equal((await list(article, guest)).items[0].liked, true);
  assert.deepEqual((await ok(api, { ...like, liked: false }, guest)).data, { ok: true, likes: 0, liked: false });
  await ok(api, like, guest);
  await ok(api, { action: "delete", article, id }, guest);
  await reject(api, like, guest);
  assert.equal(store.db.prepare("SELECT count(*) n FROM reader_comment_likes WHERE target=?").get(id).n, 0);
});
