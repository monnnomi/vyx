import { sitemapEntries } from "./editorial-seo.js";
import { esc } from "./editorial-markdown.js";

// The English edition shares IDs, publication status, slugs, dates, assets, links,
// relationships and reader discussions with the title currently live in Russian.
const fields = new Set([
  "title", "summary", "body", "heroTitle", "heroSubtitle", "author", "coverAlt",
  "seoTitle", "seoDescription", "focusQuery", "searchQueries", "difficulty", "duration",
  "requirements", "price", "toolType", "features", "useCases", "pros", "cons", "conclusion",
  "offer", "terms", "apiPriceUnit", "apiDelivery",
]);

function translate(record, row) {
  if (!row || row.version !== record.version) return null;
  let copy;
  try { copy = JSON.parse(row.data); } catch { return null; }
  const data = { ...record.data, locale: "en" };
  for (const key of fields) {
    if (!data[key]) continue;
    if (typeof copy?.[key] !== "string" || !copy[key].trim()) return null;
    data[key] = copy[key];
  }
  return { ...record, data, updatedAt: row.translated_at };
}

function edition(records) {
  const entries = sitemapEntries(records);
  const paths = new Set(entries.map(e => e.path));
  return { records, entries, paths };
}

export function createEditions(store) {
  let cache;
  return function editions() {
    const originals = store.publicRecords();
    if (cache?.ru.records === originals) return cache;
    const rows = new Map(store.db.prepare("SELECT * FROM record_english").all().map(row => [row.id, row]));
    const translated = originals.map(r => translate(r, rows.get(r.id))).filter(Boolean);
    // An English article must retain all active offers and disclosures.
    const ready = new Set(translated.map(r => r.id));
    const awaiting = new Set(originals.filter(r => r.kind === "partner" && r.data.active && !ready.has(r.id)).map(r => r.id));
    const available = translated.filter(r => !r.data.partners.some(id => awaiting.has(id)));
    cache = { ru: edition(originals), en: edition(available) };
    return cache;
  };
}

export function linksFor(url, editions) {
  const path = url.pathname;
  const number = Number(url.searchParams.get("page"));
  const paged = /^\/(?:news|guides|reviews|tools|categories\/[a-z0-9-]+|forum(?:\/.*)?|search)$/.test(path);
  const query = new URLSearchParams();
  if (paged && number > 1 && Number.isSafeInteger(number)) query.set("page", String(number));
  if (paged && !path.startsWith("/forum")) {
    for (const key of ["q","category","tag","sort"]) {
      if (key === "category" && path.startsWith("/categories/")) continue;
      const arg = url.searchParams.get(key);
      if (arg && (key !== "sort" || arg === "title")) query.set(key, arg.slice(0, 120));
    }
  }
  const candidate = path + (query.size ? "?" + query : "");
  const target = editions.en.paths;
  const section = ["/api-access","/news","/reviews","/guides","/tools"].includes(path) && !(number > 1);
  const translated = path === "/search" || section || path.startsWith("/forum/") ||
    ["/terms","/disclosure","/privacy"].includes(path) ||
    target.has(candidate) || (target.has(path) && [...query.keys()].some(k => k !== "page"));
  return { ru: candidate, en: translated ? "/en" + candidate : null,
    paired: translated && (!section || target.has(path) === editions.ru.paths.has(path)) };
}

export function bilingualSitemap(editions, origin) {
  const entries = [];
  for (const locale of ["ru", "en"]) {
    for (const { path, modified } of editions[locale].entries) {
      const ru = esc(origin + path), en = esc(origin + "/en" + path);
      const alternates = editions.ru.paths.has(path) && editions.en.paths.has(path)
        ? [["ru",ru],["en",en],["x-default",ru]].map(([lang, href]) =>
          `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`).join("") : "";
      entries.push(`<url><loc>${locale === "en" ? en : ru}</loc>${modified ? `<lastmod>${esc(modified)}</lastmod>` : ""}${alternates}</url>`);
    }
  }
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' + entries.join("") + "</urlset>";
}
