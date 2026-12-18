import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { fail } from "./http.js";

export const kinds = [
  "review",
  "news",
  "guide",
  "tool",
  "partner",
  "category",
  "tag",
  "settings",
  "api-plan",
];
export const sections = {
  review: "reviews",
  news: "news",
  guide: "guides",
  tool: "tools",
  category: "categories",
};
export const initialCategories = [
  ["assistants", "AI-ассистенты"],
  ["language-models", "Языковые модели"],
  ["coding", "Программирование"],
  ["agents", "AI-агенты"],
  ["images", "Генерация изображений"],
  ["video", "Генерация видео"],
  ["audio", "Генерация аудио"],
  ["automation", "Автоматизация"],
  ["business", "AI для бизнеса"],
  ["api", "API и разработка"],
  ["local", "Локальные нейросети"],
  ["open-source", "Open Source"],
  ["productivity", "Продуктивность"],
  ["education", "Образование"],
  ["infrastructure", "AI-инфраструктура"],
];
export function safeURL(value, { local = true } = {}) {
  if (!value) return "";
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    /[\x00-\x20\\]/.test(value)
  )
    fail(400, "Некорректная ссылка.");
  if (local && /^\/(?!\/)/.test(value)) return value;
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(400, "Укажите полный HTTPS-адрес.");
  }
  if (url.protocol !== "https:" || url.username || url.password)
    fail(400, "Разрешены только HTTPS-ссылки без пароля.");
  return url.href;
}
const string = (v, n = 500) => {
  if (v == null) return "";
  if (
    typeof v !== "string" ||
    v.length > n ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)
  )
    fail(400, "Проверьте длину и формат текста.");
  return v.trim();
};
function ids(value) {
  if (value == null) return [];
  if (
    !Array.isArray(value) ||
    value.length > 30 ||
    value.some((v) => typeof v !== "string" || v.length > 80)
  )
    fail(400, "Некорректный список связей.");
  return [...new Set(value)];
}
export function validateRecord(input) {
  if (!kinds.includes(input.kind)) fail(400, "Неизвестный тип материала.");
  const d = input.data;
  if (!d || typeof d !== "object" || Array.isArray(d))
    fail(400, "Заполните материал.");
  const slug = string(input.slug, 100);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    fail(400, "Адрес содержит латинские буквы, цифры и дефисы.");
  const status = input.status || "draft";
  if (
    !["draft", "review", "scheduled", "published", "archived"].includes(status)
  )
    fail(400, "Неизвестный статус.");
  const title = string(d.title, 180),
    summary = string(d.summary, 500);
  if (!title) fail(400, "Укажите название.");
  const data = {
    title,
    summary,
    heroTitle: string(d.heroTitle, 160),
    heroSubtitle: string(d.heroSubtitle, 500),
    menu: string(d.menu, 1000),
    body: string(d.body, 100000),
    author: string(d.author, 120),
    cover: safeURL(d.cover),
    coverAlt: string(d.coverAlt, 240),
    logo: safeURL(d.logo),
    seoTitle: string(d.seoTitle, 180),
    seoDescription: string(d.seoDescription, 300),
    focusQuery: string(d.focusQuery, 120),
    searchQueries: string(d.searchQueries, 1200),
    categories: ids(d.categories),
    tags: ids(d.tags),
    partners: ids(d.partners),
    related: ids(d.related),
    tools: ids(d.tools),
    translations: ids(d.translations),
    locale: string(d.locale || "ru", 12),
    difficulty: string(d.difficulty, 40),
    duration: string(d.duration, 80),
    requirements: string(d.requirements, 1200),
    price: string(d.price, 240),
    freePlan: !!d.freePlan,
    api: !!d.api,
    toolType: string(d.toolType, 100),
    features: string(d.features, 3000),
    useCases: string(d.useCases, 3000),
    pros: string(d.pros, 3000),
    cons: string(d.cons, 3000),
    conclusion: string(d.conclusion, 3000),
    officialURL: safeURL(d.officialURL, { local: false }),
    referralURL: safeURL(d.referralURL, { local: false }),
    offer: string(d.offer, 1000),
    promo: string(d.promo, 100),
    terms: string(d.terms, 1500),
    active: d.active !== false,
    featured: !!d.featured,
    order: Number.isSafeInteger(d.order) ? d.order : 0,
    email: string(d.email, 180),
    socialURL: safeURL(d.socialURL, { local: false }),
    demo: !!d.demo,
  };
  if (input.kind === "news" && !data.summary) {
    data.summary = data.body
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[#*`>|]/g, "")
      .replace(/\s+/g, " ")
      .trim().slice(0, 220);
  }
  if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(data.locale))
    fail(400, "Некорректный язык материала.");
  if (
    data.menu &&
    data.menu.split("\n").some((line) => {
      const [label, path, ...rest] = line.split("|");
      return (
        !label?.trim() ||
        !["/news", "/reviews", "/guides", "/tools", "/api-access", "/forum", "/search", "/about"].includes(
          path?.trim(),
        ) ||
        rest.length
      );
    })
  )
    fail(
      400,
      "Меню задаётся строками Название|/адрес. Допустимы /news, /reviews, /guides, /tools, /api-access, /forum, /search, /about.",
    );
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email))
    fail(400, "Проверьте контактный email.");
  if (
    input.publishedAt &&
    (!Number.isFinite(Date.parse(input.publishedAt)) ||
      typeof input.publishedAt !== "string")
  )
    fail(400, "Некорректная дата публикации.");
  const publishedAt = input.publishedAt
    ? new Date(input.publishedAt).toISOString()
    : null;
  if (
    status === "scheduled" &&
    (!publishedAt || Date.parse(publishedAt) <= Date.now())
  )
    fail(400, "Выберите будущую дату публикации.");
  if (
    ["review", "guide", "news"].includes(input.kind) &&
    ["published", "scheduled"].includes(status) &&
    (!data.summary || !data.body || !data.author)
  )
    fail(400, "Для публикации нужны описание, текст и автор.");
  if (input.kind === "api-plan") {
    data.apiModel = string(d.apiModel, 160);
    data.apiPriceUnit = string(d.apiPriceUnit, 180);
    data.apiDelivery = string(d.apiDelivery, 1000);
    data.apiBillingMode = string(d.apiBillingMode || "usage", 30);
    if (!["usage", "balance", "package", "subscription"].includes(data.apiBillingMode))
      fail(400, "Выберите формат оплаты API.");
    if (["published", "scheduled"].includes(status) &&
      (!data.apiModel || !data.summary || !data.price || !data.apiPriceUnit || !data.terms || !data.apiDelivery || !data.officialURL))
      fail(400, "Для публикации API-тарифа нужны модель, описание, цена, единица расчёта, условия, порядок выдачи и HTTPS-ссылка на оформление.");
  }
  return { kind: input.kind, slug, status, data, publishedAt };
}
export function createEditorialStore(directory) {
  const root = resolve(directory);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(root, "content.sqlite"));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,slug TEXT NOT NULL,status TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,published_at TEXT,UNIQUE(kind,slug));
 CREATE TABLE IF NOT EXISTS record_english(id TEXT PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, data TEXT NOT NULL, translated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS redirects(path TEXT PRIMARY KEY,record_id TEXT NOT NULL REFERENCES records(id));
 CREATE TABLE IF NOT EXISTS clicks(partner_id TEXT NOT NULL,source_id TEXT NOT NULL,day TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(partner_id,source_id,day));`);
  const decode = (r) =>
    r
      ? {
          id: r.id,
          kind: r.kind,
          slug: r.slug,
          status: r.status,
          data: JSON.parse(r.data),
          version: r.version,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          publishedAt: r.published_at,
        }
      : null;
  const all = () =>
    db
      .prepare("SELECT * FROM records ORDER BY updated_at DESC,id")
      .all()
      .map(decode);
  const get = (id) =>
    id ? decode(db.prepare("SELECT * FROM records WHERE id=?").get(id)) : null;
  const visible = (r) =>
    r &&
    (r.status === "published" ||
      (r.status === "scheduled" && r.publishedAt <= new Date().toISOString()));
  let generation = 0;
  let publicCache = null;
  function save(input) {
    const record = validateRecord(input),
      previous = input.id ? get(input.id) : null;
    if (input.id && !previous) fail(404, "Материал не найден.");
    if (
      previous &&
      (input.version !== previous.version || record.kind !== previous.kind)
    )
      fail(409, "Материал изменился. Обновите список перед сохранением.");
    const id = previous?.id || randomUUID(),
      now = new Date().toISOString();
    const pub =
      record.status === "published"
        ? previous?.status === "published"
          ? previous.publishedAt
          : now
        : record.publishedAt || previous?.publishedAt || null;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (previous) {
        const result = db
          .prepare(
            "UPDATE records SET slug=?,status=?,data=?,version=version+1,updated_at=?,published_at=? WHERE id=? AND version=?",
          )
          .run(
            record.slug,
            record.status,
            JSON.stringify(record.data),
            now,
            pub,
            id,
            input.version,
          );
        if (!result.changes)
          fail(409, "Материал уже изменён другим редактором.");
        if (previous.slug !== record.slug && sections[record.kind])
          db.prepare(
            "INSERT OR REPLACE INTO redirects(path,record_id) VALUES(?,?)",
          ).run("/" + sections[record.kind] + "/" + previous.slug, id);
      } else
        db.prepare("INSERT INTO records VALUES(?,?,?,?,?,1,?,?,?)").run(
          id,
          record.kind,
          record.slug,
          record.status,
          JSON.stringify(record.data),
          now,
          now,
          pub,
        );
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      if (error.code?.includes("CONSTRAINT"))
        fail(409, "Такой адрес уже занят.");
      throw error;
    }
    generation++;
    return get(id);
  }
  if (!db.prepare("SELECT id FROM records LIMIT 1").get()) {
    for (const [slug, title] of initialCategories)
      save({ kind: "category", slug, status: "published", data: { title } });
    save({
      kind: "settings",
      slug: "site",
      status: "published",
      data: {
        title: "VYX",
        summary:
          "Независимые обзоры нейросетей, практические гайды и AI-инструменты.",
      },
    });
  }
  return {
    root,
    db,
    all,
    get,
    visible,
    save,
    publicRecords: () => {
      const version = db.prepare("PRAGMA data_version").get().data_version;
      const now = Date.now();
      if (
        publicCache &&
        publicCache.version === version &&
        publicCache.generation === generation &&
        now < publicCache.nextAt
      )
        return publicCache.records;
      const records = all();
      const nextAt = Math.min(
        Infinity,
        ...records
          .filter(
            (r) => r.status === "scheduled" && Date.parse(r.publishedAt) > now,
          )
          .map((r) => Date.parse(r.publishedAt)),
      );
      const published = records
        .filter(visible)
        .filter((r) => r.data.locale === "ru")
        .sort((a, b) =>
          (b.publishedAt || b.createdAt).localeCompare(
            a.publishedAt || a.createdAt,
          ),
        );
      publicCache = { version, generation, nextAt, records: published };
      return published;
    },
    redirect: (path) =>
      db.prepare("SELECT record_id FROM redirects WHERE path=?").get(path)
        ?.record_id,
    track(partner, source) {
      db.prepare(
        "INSERT INTO clicks VALUES(?,?,?,1) ON CONFLICT(partner_id,source_id,day) DO UPDATE SET count=count+1",
      ).run(partner, source || "", new Date().toISOString().slice(0, 10));
    },
    stats: () =>
      db.prepare("SELECT * FROM clicks ORDER BY day DESC LIMIT 1000").all(),
    close: () => db.close(),
  };
}
