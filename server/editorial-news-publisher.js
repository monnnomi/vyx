import { createHash, timingSafeEqual } from "node:crypto";
import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { safeURL, validateRecord } from "./editorial-store.js";
import { fail, json } from "./http.js";
import { validMediaBytes } from "./media.js";

const digest = value => createHash("sha256").update(value).digest();
const PNG_LIMIT = 750 * 1024;
const allowed = new Set([
  "openai.com", "developers.openai.com", "platform.openai.com",
  "anthropic.com", "docs.anthropic.com", "claude.com", "platform.claude.com",
  "deepmind.google", "blog.google", "ai.google.dev", "developers.googleblog.com",
  "deepseek.com", "api-docs.deepseek.com", "qwen.ai", "qwenlm.github.io",
  "alibabacloud.com", "help.aliyun.com",
  "huggingface.co", "minimax.io", "platform.minimax.io",
  "kimi.com", "moonshot.ai", "platform.moonshot.ai", "z.ai", "docs.z.ai"
]);
const githubOwners = new Set([
  "openai", "anthropics", "google-deepmind", "google", "google-gemini", "deepseek-ai",
  "qwenlm", "huggingface", "minimax-ai", "moonshotai", "zai-org"
]);
const hfOwners = new Set([
  "openai", "google", "deepseek-ai", "qwen", "huggingface", "minimaxai",
  "moonshotai", "zai-org"
]);

function canonicalSource(value) {
  const clean = new URL(safeURL(value, { local: false }) || "https://invalid.invalid");
  const host = clean.hostname.toLowerCase().replace(/^www\./, "");
  const first = clean.pathname.split("/")[1]?.toLowerCase();
  if (clean.port || clean.pathname === "/" ||
      !(host === "github.com" ? githubOwners.has(first) :
        host === "huggingface.co" ? hfOwners.has(first) ||
          (first === "blog" && (hfOwners.has(clean.pathname.split("/")[2]?.toLowerCase()) ||
          !clean.pathname.split("/").filter(Boolean)[2])) :
        allowed.has(host)))
    fail(400, "Укажите прямой первоисточник.");
  clean.hostname = host;
  clean.hash = "";
  clean.search = "";
  clean.pathname = clean.pathname.replace(/\/+$/, "");
  return clean.href;
}

function coverBytes(value) {
  if (typeof value !== "string" || value.length > Math.ceil(PNG_LIMIT / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
    fail(400, "Нужна обложка PNG до 750 КиБ в base64.");
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > PNG_LIMIT || bytes.length < 33 || bytes.toString("base64") !== value ||
      !validMediaBytes(bytes, "image/png") || bytes.toString("ascii", 12, 16) !== "IHDR")
    fail(400, "Некорректная обложка PNG.");
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (width < 600 || height < 300 || width > 2400 || height > 1600)
    fail(400, "Недопустимый размер обложки.");
  return bytes;
}

export async function publishWatchedNews(req, res, store, throttle) {
  const key = process.env.VYX_NEWS_PUBLISH_TOKEN;
  if (!key || !/^[a-f0-9]{64}$/.test(key))
    fail(404, "Автопубликация не подключена.");
  if (req.method !== "POST") fail(405, "Метод не поддерживается.");
  throttle(req, "news-publisher", 20);
  const authorization = req.headers.authorization || "";
  if (!/^Bearer [a-f0-9]{64}$/.test(authorization) ||
      !timingSafeEqual(digest(key), digest(authorization.slice(7))))
    fail(401, "Нет доступа.");
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || ""))
    fail(415, "Отправьте JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1100000) fail(413, "Материал слишком большой.");
    chunks.push(chunk);
  }
  let p;
  try { p = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { fail(400, "Некорректный JSON."); }
  if (!p || Array.isArray(p) || typeof p !== "object")
    fail(400, "Некорректный материал.");
  const source = canonicalSource(p.sourceUrl);
  const published = Date.parse(p.sourcePublishedAt);
  const now = Date.now();
  if (!Number.isFinite(published) || published < now - 6 * 3600000 || published > now + 5 * 60000)
    fail(400, "Дата первоисточника вне окна автопубликации.");
  const event = p.eventKey;
  if (typeof event !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event) ||
      event.length < 8 || event.length > 84)
    fail(400, "Некорректный идентификатор события.");
  const slug = event;
  const records = store.all();
  const existing = records.find(r => {
    if (r.kind !== "news") return false;
    if (r.slug === slug) return true;
    try { return !!r.data.officialURL && canonicalSource(r.data.officialURL) === source; }
    catch { return false; }
  });
  if (existing) {
    if (existing.status !== "published")
      fail(409, "Материал уже есть в редакторе и не опубликован.");
    return json(res, 200, { duplicate: true, url: "/news/" + existing.slug });
  }
  const today = new Date(now).toISOString().slice(0, 10);
  if (records.filter(r => r.kind === "news" && r.createdAt.startsWith(today) &&
      r.data.cover.startsWith("/editorial-media/auto-")).length >= 6)
    fail(429, "Дневной лимит автопубликации достигнут.");
  const category = records.find(r => r.kind === "category" &&
    r.slug === p.category && r.status === "published");
  if (!category || !["title","summary","body","coverAlt","seoTitle","seoDescription","focusQuery","searchQueries"]
      .every(field => typeof p[field] === "string" && p[field].trim()) || p.body.length > 12000)
    fail(400, "Заполните текст, обложку, категорию и SEO.");
  const bytes = coverBytes(p.coverPng);
  const folder = join(store.root, "media");
  const filename = "auto-" + digest(source + "\n" + event).toString("hex").slice(0, 32) + ".png";
  const location = join(folder, filename);
  const record = {
    kind: "news", slug, status: "published",
    data: {
      title:p.title, summary:p.summary, body:p.body, coverAlt:p.coverAlt,
      seoTitle:p.seoTitle, seoDescription:p.seoDescription, focusQuery:p.focusQuery,
      searchQueries:p.searchQueries, categories:[category.id], author:"VYX",
      cover:"/editorial-media/" + filename, officialURL:source
    }
  };
  validateRecord(record);
  mkdirSync(folder, { recursive:true, mode:0o700 });
  writeFileSync(location, bytes, { flag:"wx", mode:0o600 });
  try {
    const saved = store.save(record);
    return json(res, 201, { duplicate:false, url:"/news/" + saved.slug });
  } catch (error) {
    try { unlinkSync(location); } catch {}
    throw error;
  }
}
