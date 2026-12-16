import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import { Reader } from "mmdb-lib";
import { createVyxAnalytics } from "./vyx-analytics.js";
import { sections } from "./editorial-store.js";
import { fail, json, sameOrigin } from "./http.js";

export function editorialAnalyticsConfig(env = process.env) {
  return { enabled: env.NODE_ENV === "production" && env.VYX_ANALYTICS_DISABLED !== "1" };
}

const staticPages = new Set(["/", "/news", "/reviews", "/guides", "/tools", "/api-access", "/forum",
  "/search", "/about", "/privacy", "/terms", "/disclosure"]);
const periods = new Set(["today", "yesterday", "7d", "30d", "365d"]);
const pathFor = r => "/" + sections[r.kind] + "/" + r.slug;
const geoFile = "/var/lib/vyx-geo/dbip-city-2026-12.mmdb";
const snapshotFile = "/var/lib/vyx-analytics/status.json";
const productionRoot = "/var/lib/vyx/editorial";

export function lookupRegion(reader, req) {
  // nginx overwrites X-Forwarded-For with $remote_addr on this loopback upstream.
  const peer = req.socket?.remoteAddress;
  const ip = ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(peer)
    ? req.headers["x-forwarded-for"] : peer;
  if (!reader || !isIP(ip)) return {};
  try {
    const row = reader.get(ip);
    if (!row?.country?.iso_code) return {};
    return {
      country: row.country.iso_code, city: row.city?.names?.ru || row.city?.names?.en,
      lat: Math.round(row.location?.latitude), lon: Math.round(row.location?.longitude),
    };
  } catch { return {}; }
}

async function operations(file) {
  if (!file) return null;
  try {
    const raw = await readFile(file, "utf8");
    if (raw.length > 24000) return null;
    const data = JSON.parse(raw);
    if (data.version !== 1 || !Number.isFinite(Date.parse(data.generatedAt))) return null;
    // Allow only the documented aggregates. Never expose a raw pipeline record.
    const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
    const date = v => typeof v === "string" && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
    const part = period => {
      const fields = (name, keys) => Object.fromEntries(keys.map(k => [k, count(period[name]?.[k])]));
      const work = name => fields(name, ["found", "skipped", "held", "published", "errors"]);
      const usage = name => fields(name, ["tokens", "requests", "missing", "days"]);
      return {
        news: work("news"), guide: work("guide"), review: work("review"),
        astra: usage("astra"), sol: usage("sol"),
        reasons: (period.reasons || []).slice(0,12).map(r => ({
          label: String(r.label).slice(0,100), count: count(r.count),
        })),
      };
    };
    return {
      generatedAt: date(data.generatedAt), lastPublishedAt: date(data.lastPublishedAt),
      lastScanAt: date(data.lastScanAt), inbox: count(data.inbox),
      n8nActive: typeof data.n8nActive === "boolean" ? data.n8nActive : null,
      partial: !!data.partial, today: part(data.today), week: part(data.week),
    };
  } catch { return null; }
}

export function createEditorialAnalytics(store, { enabled, snapshot, geography } = {}) {
  const live = store.root === productionRoot && process.env.NODE_ENV === "production";
  const active = enabled ?? editorialAnalyticsConfig().enabled;
  const file = snapshot ?? (live ? snapshotFile : null);
  let analytics, localGeo;
  const db = () => analytics ??= createVyxAnalytics(store.root);
  const geo = () => localGeo ??= geography ? Promise.resolve(geography)
    : live ? readFile(geoFile).then(data => new Reader(data)).catch(() => null) : Promise.resolve(null);
  return {
    close() { analytics?.close(); analytics = null; },
    async collect(req, res, throttle, input, url) {
      res.setHeader("Cache-Control", "no-store");
      if (req.method !== "POST") fail(405, "Только POST.");
      sameOrigin(req);
      if (url.search || !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) fail(415, "Ожидается JSON.");
      if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") fail(403, "Источник отклонён.");
      if (!active || req.headers.dnt === "1" || req.headers["sec-gpc"] === "1") {
        res.writeHead(204).end(); return;
      }
      throttle(req, "metrics", 180);
      if (Number(req.headers["content-length"]) > 1400) fail(413, "Событие слишком большое.");
      const body = await input(req, 1400);
      if (!body || typeof body.path !== "string") fail(400, "Нет страницы.");
      const published = store.publicRecords();
      const entry = published.find(r => sections[r.kind] && pathFor(r) === body.path);
      if (!staticPages.has(body.path) && !entry)
        fail(400, "Неизвестная страница.");
      if (body.partner && (!entry?.data.partners?.includes(body.partner) ||
          !published.some(r => r.kind === "partner" && r.id === body.partner && r.data.active)))
        fail(400, "Неизвестный партнёр.");
      const region = lookupRegion(await geo(), req);
      if (!db().record(body, { userAgent: req.headers["user-agent"] || "", ...region }))
        fail(400, "Недопустимое событие.");
      res.writeHead(204).end();
    },
    async dashboard(res, period = "7d") {
      if (!periods.has(period)) fail(400, "Неизвестный период.");
      const [ops, reader] = await Promise.all([operations(file), geo()]);
      const catalog = {}, partners = {}, categories = {};
      for (const r of store.publicRecords()) {
        if (r.kind === "partner") partners[r.id] = r.data.title;
        if (r.kind === "category") categories[r.id] = r.data.title;
        if (sections[r.kind]) catalog[pathFor(r)] = {
          title: r.data.title, kind: r.kind, categories: r.data.categories || [],
          publishedAt: r.publishedAt || r.createdAt,
        };
      }
      const result = live ? await db().reportAsync(period) : db().report(period);
      json(res, 200, { ...result, period, generatedAt: Date.now(), active, geo: !!reader,
        ops, catalog, partnersById: partners, categories });
    },
  };
}
