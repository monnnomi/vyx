import { fail, json } from "./http.js";
import { readerAction, readerText } from "./reader-input.js";

const boards = [
  ["general", "Общее", "Выбор нейросети, новости и опыт работы с ИИ"],
  ["gpt", "GPT", "ChatGPT, Codex и API OpenAI"],
  ["claude", "Claude", "Claude Code, Cowork и проекты Anthropic"],
  ["deepseek", "DeepSeek", "Модели DeepSeek, рассуждения и работа с кодом"],
  ["gemini", "Gemini", "Gemini, AI Studio и инструменты Google"],
  ["local", "Локальные модели", "Запуск на своём компьютере, железо и оптимизация"],
].map(([slug, name, description]) => ({ slug, name, description }));
const names = new Map(boards.map(b => [b.slug, b.name]));
const pageSize = 20;
const number = /^[1-9]\d{0,15}$/;
const topicPath = /^\/forum\/t\/([1-9]\d{0,15})$/;

// Only the new AI routes are allowed through the retired community boundary.
export function isForumPath(path) {
  return path === "/forum" || topicPath.test(path) ||
    (path.startsWith("/forum/") && names.has(path.slice(7)));
}

function validId(id) {
  if (!Number.isSafeInteger(id) || id < 1) fail(400, "Проверьте номер сообщения.");
  return id;
}
function pagination(params, total) {
  const value = params.get("page") ?? "1";
  const page = Number(value), pages = Math.max(1, Math.ceil(total / pageSize));
  if (!number.test(value) || !Number.isSafeInteger(page) || page > pages) fail(404, "Страница не найдена.");
  return { page, pages, total };
}
const pageSuffix = n => n > 1 ? "?page=" + n : "";
const topicURL = id => "/forum/t/" + id;
const iso = value => new Date(value).toISOString();
const message = row => ({ id: row.id, author: row.author, text: row.text, createdAt: iso(row.created) });
const topic = row => ({
  ...message(row), board: row.board, title: row.title, replyCount: row.replyCount,
  updatedAt: iso(row.lastTime ?? row.created), lastAuthor: row.lastAuthor ?? row.author,
});

export function createReaderForum({ db }, accounts) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS forum_posts(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      topic INTEGER REFERENCES forum_posts(id) ON DELETE CASCADE,
      board TEXT NOT NULL, title TEXT, text TEXT NOT NULL,
      owner TEXT NOT NULL, author TEXT NOT NULL, created INTEGER NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      CHECK ((topic IS NULL) = (title IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS forum_thread ON forum_posts(topic,hidden,id);
    CREATE INDEX IF NOT EXISTS forum_boards ON forum_posts(board,id) WHERE topic IS NULL AND hidden=0;
    CREATE INDEX IF NOT EXISTS forum_by_owner ON forum_posts(owner,created);
    CREATE INDEX IF NOT EXISTS forum_visibility ON forum_posts(hidden,id);
    CREATE TABLE IF NOT EXISTS forum_reports(
      post INTEGER NOT NULL REFERENCES forum_posts(id) ON DELETE CASCADE,
      reporter TEXT NOT NULL, PRIMARY KEY(post,reporter)
    ) WITHOUT ROWID;
  `);
  const counts = db.prepare("SELECT board,count(*) n FROM forum_posts WHERE topic IS NULL AND hidden=0 GROUP BY board");
  const overview = `SELECT t.*, last.author AS lastAuthor, last.created AS lastTime,
    (SELECT count(*) FROM forum_posts r WHERE r.topic=t.id AND r.hidden=0) replyCount
    FROM forum_posts t LEFT JOIN forum_posts last ON last.id=(
      SELECT r.id FROM forum_posts r WHERE r.topic=t.id AND r.hidden=0 ORDER BY r.id DESC LIMIT 1
    ) WHERE t.topic IS NULL AND t.hidden=0`;
  const topics = db.prepare(overview + " AND (? IS NULL OR t.board=?) ORDER BY coalesce(last.id,t.id) DESC LIMIT ? OFFSET ?");
  const one = db.prepare(overview + " AND t.id=?");
  const replies = db.prepare("SELECT * FROM forum_posts WHERE topic=? AND hidden=0 ORDER BY id LIMIT ? OFFSET ?");
  const lookup = db.prepare("SELECT * FROM forum_posts WHERE id=?");
  const position = db.prepare("SELECT count(*) n FROM forum_posts WHERE topic=? AND hidden=0 AND id<=?");
  const insert = db.prepare("INSERT INTO forum_posts(topic,board,title,text,owner,author,created) VALUES(?,?,?,?,?,?,?)");
  const duplicate = db.prepare(`SELECT 1 FROM forum_posts WHERE owner=? AND created>? AND topic IS ? AND board=?
    AND (text=? OR title=?) LIMIT 1`);
  function page(url) {
    const all = new Map(counts.all().map(row => [row.board, row.n]));
    const list = boards.map(b => ({ ...b, count: all.get(b.slug) || 0 }));
    const match = url.pathname.match(topicPath);
    if (match) {
      const row = one.get(validId(Number(match[1])));
      if (!row) fail(404, "Тема не найдена.");
      const paging = pagination(url.searchParams, row.replyCount);
      return { boards: list, board: row.board, topic: topic(row), ...paging,
        replies: replies.all(row.id, pageSize, (paging.page - 1) * pageSize).map(message) };
    }
    const board = url.pathname === "/forum" ? null : url.pathname.slice(7);
    if (board && !names.has(board)) fail(404, "Ветка не найдена.");
    const total = board ? all.get(board) || 0 : list.reduce((sum, b) => sum + b.count, 0);
    const paging = pagination(url.searchParams, total);
    return { boards: list, board, ...paging,
      topics: topics.all(board, board, pageSize, (paging.page - 1) * pageSize).map(topic) };
  }

  function post(req, body, throttle) {
    const { user, owner } = accounts.identify(req);
    if (!user) fail(401, "Войдите в аккаунт VYX, чтобы писать на форуме.");
    if (body.asLogin !== user.login) fail(409, "Аккаунт изменился. Проверьте имя и повторите действие.");
    const { action } = body;
    if (action === "create" || action === "reply") {
      const creating = action === "create";
      const parent = creating ? null : one.get(validId(body.topic));
      if (!creating && !parent) fail(404, "Тема больше не доступна.");
      const board = creating ? body.board : parent.board;
      if (!names.has(board)) fail(400, "Выберите ветку форума.");
      const title = creating ? readerText(typeof body.title === "string" ? body.title.replace(/\s+/gu, " ") : "", {
        min: 4, max: 140, error: "Заголовок должен содержать от 4 до 140 знаков.", source: "заголовка",
      }) : null;
      const text = readerText(body.text, { max: 4000, error: "Напишите сообщение до 4 000 знаков.", source: "сообщения" });
      const now = Date.now(), thread = parent?.id ?? null;
      if (duplicate.get(owner, now - 600000, thread, board, text, title))
        fail(409, creating ? "Вы уже создали такую тему." : "Вы уже отправили этот ответ.");
      if (creating) throttle(req, "forum-create", 6, 600);
      else throttle(req, "forum-reply", 15);
      const id = insert.run(thread, board, title, text, owner, user.login, now).lastInsertRowid;
      if (creating) return { ok: true, path: topicURL(id) };
      const last = Math.ceil((parent.replyCount + 1) / pageSize);
      return { ok: true, path: topicURL(thread) + pageSuffix(last) + "#post-" + id };
    }
    if (action !== "report" && action !== "delete") fail(400, "Неизвестное действие.");
    const row = lookup.get(validId(body.id));
    const parent = row?.topic ? one.get(row.topic) : null;
    if (!row || row.hidden || (row.topic && !parent)) fail(404, "Сообщение больше не доступно.");
    if (action === "report") {
      if (row.owner === owner) fail(400, "Это ваше сообщение.");
      throttle(req, "forum-report", 12, 300);
      db.prepare("INSERT OR IGNORE INTO forum_reports(post,reporter) VALUES(?,?)").run(row.id, owner);
      return { ok: true };
    }
    if (row.owner !== owner) fail(403, "Можно удалять только свои сообщения.");
    db.prepare("DELETE FROM forum_posts WHERE id=?").run(row.id);
    if (!row.topic) return { ok: true, path: "/forum/" + row.board };
    const previous = position.get(row.topic, row.id).n;
    const remaining = Math.min(previous + 1, parent.replyCount - 1);
    return { ok: true, path: topicURL(row.topic) + pageSuffix(Math.ceil(remaining / pageSize)) };
  }

  const reported = "EXISTS (SELECT 1 FROM forum_reports r WHERE r.post=p.id)";
  const summary = db.prepare(`SELECT count(*) FILTER(WHERE hidden=0) published,
    count(*) FILTER(WHERE hidden=0 AND ${reported}) reported, count(*) FILTER(WHERE hidden=1) hidden FROM forum_posts p`);
  function queue(params) {
    const filter = params.get("filter") || "published";
    const where = { published: "p.hidden=0", reported: "p.hidden=0 AND " + reported, hidden: "p.hidden=1" };
    if (!Object.hasOwn(where, filter)) fail(400, "Неизвестный фильтр.");
    const before = params.get("before") ?? String(Number.MAX_SAFE_INTEGER);
    if (!number.test(before)) fail(400, "Некорректная страница.");
    const rows = db.prepare(`SELECT p.*, t.title AS heading, t.hidden AS unavailable,
      (SELECT count(*) FROM forum_reports r WHERE r.post=p.id) reports
      FROM forum_posts p JOIN forum_posts t ON t.id=coalesce(p.topic,p.id)
      WHERE ${where[filter]} AND p.id<? ORDER BY p.id DESC LIMIT ?`).all(validId(Number(before)), pageSize + 1);
    const items = rows.slice(0, pageSize).map(row => {
      let path = row.unavailable ? null : topicURL(row.topic ?? row.id);
      if (path && row.topic && !row.hidden)
        path += pageSuffix(Math.ceil(position.get(row.topic, row.id).n / pageSize)) + "#post-" + row.id;
      return { ...message(row), isTopic: !row.topic, boardName: names.get(row.board),
        article: { title: row.heading, path }, reports: row.reports, hidden: !!row.hidden };
    });
    return { counts: summary.get(), items, next: rows.length > pageSize ? items.at(-1).id : null };
  }

  function moderate({ action, id }) {
    if (!["hide", "restore", "dismiss"].includes(action)) fail(400, "Неизвестное действие.");
    const row = lookup.get(validId(id));
    if (!row) fail(404, "Сообщение удалено.");
    if ((action === "restore") !== !!row.hidden) fail(409, "Статус изменился. Обновите список.");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (action !== "dismiss") db.prepare("UPDATE forum_posts SET hidden=? WHERE id=?").run(action === "hide" ? 1 : 0, id);
      if (action !== "hide") db.prepare("DELETE FROM forum_reports WHERE post=?").run(id);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { ok: true };
  }

  async function handle(req, res, url, throttle, input, editor = false) {
    res.setHeader("Cache-Control", "private,no-store");
    res.setHeader("X-Robots-Tag", "noindex,nofollow");
    if (editor && req.method === "GET") return json(res, 200, queue(url.searchParams));
    if (req.method !== "POST") fail(405, "Метод не поддерживается.");
    const body = await readerAction(req, throttle, input, "forum-write", 24000);
    json(res, 200, editor ? moderate(body) : post(req, body, throttle));
  }
  return { handle, page, reportCount: () => summary.get().reported };
}
