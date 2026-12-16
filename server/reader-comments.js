import { fail, hash, json, sameOrigin } from "./http.js";
import { createReaderAccounts } from "./reader-accounts.js";
import { sections } from "./editorial-store.js";

const pageSize = 20;
const kinds = new Set(["news", "guide", "review"]);
const visible = "c.hidden=0";
const reported = "EXISTS (SELECT 1 FROM reader_reports r WHERE r.comment_id=c.id)";

function checkedId(id) {
  if (!Number.isSafeInteger(id) || id < 1) fail(400, "Некорректный номер комментария.");
  return id;
}
function cursor(params) {
  if (!params.has("before")) return Number.MAX_SAFE_INTEGER;
  const id = params.get("before");
  if (!/^[1-9][0-9]{0,15}$/.test(id)) fail(400, "Некорректная страница.");
  return checkedId(Number(id));
}
function textOf(value) {
  const text = typeof value === "string" ? value.trim().normalize("NFC").replace(/\r\n?/g, "\n") : "";
  if (!text || text.length > 2000 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text) ||
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text))
    fail(400, "Напишите комментарий длиной до 2 000 символов.");
  // Programming discussions often mention frameworks whose names look like domains.
  const clean = text.normalize("NFKC").replace(/\p{Cf}/gu, "")
    .replace(/(?<![\p{L}\p{N}_.@/])(?:ASP|ML|VB)\.NET(?=$|[\s!?,;»)\]]|\.(?:\s|$))/giu, "");
  if (/(?:https?|ftp):|www\.|(?:^|[^\p{L}\p{N}_])[\p{L}\p{N}-]{1,63}\.(?:com|ru|рф|me|net|org|io|app|dev|pro|xyz|shop|online|ai|link|co|site|click|top)(?![\p{L}\p{N}_])/iu.test(clean))
    fail(400, "Уберите ссылки из комментария.");
  return text;
}

function present(row) {
  return {
    id: row.id, author: row.author, guest: row.owner.startsWith("g:"),
    text: row.text, createdAt: new Date(row.created).toISOString(),
    replyTo: row.parentId ? { id: row.parentId, author: row.parentName, text: row.excerpt } : null,
  };
}

function likeStore(db, table) {
  const put = db.prepare(`INSERT INTO ${table}(target,owner) VALUES(?,?) ON CONFLICT(target,owner) DO NOTHING`);
  const remove = db.prepare(`DELETE FROM ${table} WHERE target=? AND owner=?`);
  const totals = db.prepare(`SELECT count(*) likes, coalesce(max(owner=?),0) liked FROM ${table} WHERE target=?`);
  function read(target, owner) {
    const row = totals.get(owner, target);
    return { likes: row.likes, liked: !!row.liked };
  }
  return {
    read,
    set(target, owner, liked) {
      if (owner) (liked ? put : remove).run(target, owner);
      return read(target, owner);
    },
  };
}

export function createReaderComments(store) {
  const { db } = store;
  const accounts = createReaderAccounts(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS reader_comments(
      id INTEGER PRIMARY KEY AUTOINCREMENT, article TEXT NOT NULL REFERENCES records(id),
      owner TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL,
      parent INTEGER REFERENCES reader_comments(id) ON DELETE SET NULL,
      created INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS reader_article_list ON reader_comments(article,hidden,id);
    CREATE INDEX IF NOT EXISTS reader_moderation ON reader_comments(hidden,id);
    CREATE INDEX IF NOT EXISTS reader_duplicate ON reader_comments(owner,created);
    CREATE INDEX IF NOT EXISTS reader_replies ON reader_comments(parent);
    CREATE TABLE IF NOT EXISTS reader_reports(
      comment_id INTEGER REFERENCES reader_comments(id) ON DELETE CASCADE,
      reporter TEXT NOT NULL, PRIMARY KEY(comment_id,reporter)
    );
    CREATE TABLE IF NOT EXISTS reader_article_likes(
      target TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
      owner TEXT NOT NULL, PRIMARY KEY(target,owner)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS reader_comment_likes(
      target INTEGER NOT NULL REFERENCES reader_comments(id) ON DELETE CASCADE,
      owner TEXT NOT NULL, PRIMARY KEY(target,owner)
    ) WITHOUT ROWID;
  `);
  const articleLikes = likeStore(db, "reader_article_likes");
  const commentLikes = likeStore(db, "reader_comment_likes");
  const summary = db.prepare(`SELECT count(*) FILTER(WHERE ${visible}) published,
    count(*) FILTER(WHERE ${visible} AND ${reported}) reported,
    count(*) FILTER(WHERE c.hidden=1) hidden FROM reader_comments c`);
  const page = `SELECT c.*, p.id AS parentId, p.author AS parentName, substr(p.text,1,160) AS excerpt`;
  const join = `FROM reader_comments c LEFT JOIN reader_comments p
    ON p.id=c.parent AND p.article=c.article AND p.hidden=0`;
  const publicList = db.prepare(`${page}, EXISTS(SELECT 1 FROM reader_reports r WHERE r.comment_id=c.id AND r.reporter=?) flagged,
    (SELECT count(*) FROM reader_comment_likes l WHERE l.target=c.id) likes,
    EXISTS(SELECT 1 FROM reader_comment_likes l WHERE l.target=c.id AND l.owner=?) liked
    ${join} WHERE c.article=? AND ${visible} AND c.id<? ORDER BY c.id DESC LIMIT ?`);
  const count = db.prepare("SELECT count(*) AS n FROM reader_comments WHERE article=? AND hidden=0");
  const lookup = db.prepare("SELECT article,owner,hidden FROM reader_comments WHERE id=?");
  const unflag = db.prepare("DELETE FROM reader_reports WHERE comment_id=?");
  function target(article) {
    if (typeof article !== "string" || !store.publicRecords().some(r => r.id === article && kinds.has(r.kind)))
      fail(404, "Обсуждение не найдено.");
    return article;
  }
  function discussion(req, params) {
    const { user, owner } = accounts.identify(req);
    if (!params.has("article")) return { user };
    const id = target(params.get("article"));
    const rows = publicList.all(owner, owner, id, cursor(params), pageSize + 1);
    return {
      ...articleLikes.read(id, owner),
      user, total: count.get(id).n, next: rows.length > pageSize ? rows[pageSize - 1].id : null,
      items: rows.slice(0, pageSize).map(row => ({
        ...present(row), mine: row.owner === owner, reported: !!row.flagged,
        likes: row.likes, liked: !!row.liked,
      })),
    };
  }
  function find(article, id) {
    const row = lookup.get(checkedId(id));
    if (!row || row.hidden || row.article !== article) fail(404, "Комментарий больше не доступен.");
    return row;
  }

  function post(req, res, body, throttle) {
    const article = target(body.article);
    const identity = accounts.identify(req);
    const { action, id, parent = null } = body;
    if (action === "like") {
      throttle(req, "reader-likes", 40);
      if (typeof body.liked !== "boolean") fail(400, "Укажите, нужно ли поставить лайк.");
      if ("asLogin" in body && body.asLogin !== (identity.user?.login ?? null))
        fail(409, "Аккаунт изменился. Проверьте имя и повторите действие.");
      const onComment = "id" in body;
      if (onComment) find(article, id);
      // Only count a guest after the browser has returned its session cookie.
      if (body.liked && !identity.owner) {
        throttle(req, "reader-new-guest", 12, 300);
        accounts.writer(req, res, identity);
        return { needsSession: true };
      }
      const owner = identity.owner && accounts.writer(req, res, identity);
      const likes = onComment ? commentLikes : articleLikes;
      return { ok: true, ...likes.set(onComment ? id : article, owner, body.liked) };
    }
    if (action === "add") {
      throttle(req, "comment-add", 12);
      throttle(req, "comment-hour", 60, 3600);
      if ("asLogin" in body && body.asLogin !== (identity.user?.login ?? null))
        fail(409, "Аккаунт изменился. Проверьте имя и отправьте комментарий ещё раз.");
      const text = textOf(body.text);
      if (parent !== null) find(article, parent);
      const owner = accounts.writer(req, res, identity), now = Date.now();
      if (db.prepare(`SELECT 1 FROM reader_comments WHERE owner=? AND created>? AND article=? AND text=? AND parent IS ?`)
        .get(owner, now - 600000, article, text, parent)) fail(409, "Вы уже отправили этот комментарий.");
      const author = identity.user?.login ?? "Гость " + hash(owner + article).slice(0, 6).toUpperCase();
      db.prepare(`INSERT INTO reader_comments(article,owner,author,text,parent,created) VALUES(?,?,?,?,?,?)`)
        .run(article, owner, author, text, parent, now);
    } else if (action === "delete") {
      const row = lookup.get(checkedId(id));
      if (!row || row.article !== article || row.owner !== identity.owner)
        fail(403, "Можно удалять только свои комментарии.");
      db.prepare("DELETE FROM reader_comments WHERE id=?").run(id);
    } else if (action === "report") {
      throttle(req, "comment-report", 12, 300);
      const comment = find(article, id);
      if (identity.owner === comment.owner) fail(400, "Это ваш комментарий.");
      const owner = accounts.writer(req, res, identity);
      db.prepare("INSERT OR IGNORE INTO reader_reports VALUES(?,?)").run(id, owner);
    } else fail(400, "Неизвестное действие.");
    return { ok: true };
  }

  function queue(params) {
    const filter = params.get("filter") || "published";
    const where = { published: visible, hidden: "c.hidden=1", reported: visible + " AND " + reported };
    if (!Object.hasOwn(where, filter)) fail(400, "Неизвестный раздел комментариев.");
    const rows = db.prepare(`${page}, (SELECT count(*) FROM reader_reports r WHERE r.comment_id=c.id) reports
      ${join} WHERE ${where[filter]} AND c.id<? ORDER BY c.id DESC LIMIT ?`).all(cursor(params), pageSize + 1);
    const live = new Set(store.publicRecords().map(r => r.id));
    return {
      counts: summary.get(), next: rows.length > pageSize ? rows[pageSize - 1].id : null,
      items: rows.slice(0, pageSize).map(row => {
        const record = store.get(row.article);
        return { ...present(row), hidden: !!row.hidden, reports: row.reports,
          article: { title: record?.data.title || "Материал удалён",
            path: live.has(row.article) ? "/" + sections[record.kind] + "/" + record.slug : null } };
      }),
    };
  }
  function moderate({ action, id }) {
    const row = lookup.get(checkedId(id));
    if (!row) fail(404, "Комментарий удалён.");
    if (!["hide", "restore", "dismiss"].includes(action)) fail(400, "Неизвестное действие.");
    if ((action === "restore") !== !!row.hidden) fail(409, "Комментарий уже изменён. Обновите список.");
    db.exec("BEGIN IMMEDIATE");
    try {
      if (action !== "dismiss")
        db.prepare("UPDATE reader_comments SET hidden=? WHERE id=?").run(action === "hide" ? 1 : 0, id);
      if (action !== "hide") unflag.run(id);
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
    if (req.method === "GET") {
      throttle(req, "comments-read", 180);
      return json(res, 200, editor ? queue(url.searchParams) : discussion(req, url.searchParams));
    }
    if (req.method !== "POST") fail(405, "Метод не поддерживается.");
    sameOrigin(req);
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
      fail(403, "Отправьте запрос с сайта VYX.");
    throttle(req, "comments-write", 45);
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) fail(415, "Ожидается JSON.");
    const body = await input(req, 12000);
    if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Проверьте запрос.");
    if (editor) return json(res, 200, moderate(body));
    if (["register", "login", "logout"].includes(body.action))
      return json(res, 200, await accounts.authenticate(req, res, body, throttle));
    const result = post(req, res, body, throttle);
    json(res, result.needsSession ? 202 : 200, result);
  }
  return { handle, reportCount: () => summary.get().reported };
}
