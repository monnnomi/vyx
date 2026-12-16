import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";

const HOUR = 3600000, DAY = HOUR * 24;
// Екатеринбург, UTC+5. Границы не зависят от часового пояса сервера.
const SHIFT = HOUR * 5;
const localDay = (ms) => Math.floor((ms + SHIFT) / DAY) * DAY - SHIFT;
const date = (ms) => new Date(ms + SHIFT).toISOString().slice(0, 10);
const periods = new Map([["today", 1], ["yesterday", 1], ["7d", 7], ["30d", 30], ["365d", 365]]);
const sources = new Set(["direct", "internal", "google", "yandex", "telegram", "social", "ai", "search", "other"]);
const fields = new Set(["event", "visitor", "view", "path", "source", "seconds", "depth", "partner"]);
const pages = /^\/(?:index\.html|privacy|disclosure|terms|about|api-access|forum|search|(?:news|reviews|guides|tools)(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?|categories\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/;
const identifier = (v) => typeof v === "string" && /^[a-f0-9]{32}$/.test(v);
const hash = (id) => createHash("sha256").update(id).digest().subarray(0, 16);
const flags = {
  page_view: 0, engagement: 0, article_read: 1, article_finish: 3,
  article_save: 4, share_click: 8, content_search: 16, code_copy_click: 32,
  rss_open: 64, tool_visit: 128, affiliate_impression: 0, affiliate_click: 0,
};

function valid(body) {
  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).some((k) => !fields.has(k))) return false;
  const { event, visitor, view, source, path, seconds, depth, partner } = body;
  if (typeof event !== "string" || !Object.hasOwn(flags, event) ||
      !identifier(visitor) || !identifier(view) || !sources.has(source) ||
      typeof path !== "string" || path.length > 112 || !pages.test(path) ||
      !Number.isInteger(seconds) || seconds < 0 || seconds > 86400 ||
      !Number.isInteger(depth) || depth < 0 || depth > 100) return false;
  if (event === "article_read" && (seconds < 30 || depth < 50)) return false;
  if (event === "article_finish" && (seconds < 30 || depth < 90)) return false;
  if (event.startsWith("affiliate_"))
    return typeof partner === "string" && partner.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(partner);
  return partner === undefined;
}

function classify(ua) {
  const tablet = /ipad|tablet|kindle|silk\/|macintosh.*mobile/i.test(ua) ||
    (/android/i.test(ua) && !/mobile/i.test(ua));
  const device = tablet ? "Планшет" : /iphone|ipod|mobile|android/i.test(ua)
    ? "Смартфон" : ua ? "Компьютер" : "Не определено";
  const system = /iphone|ipad|ipod|macintosh.*mobile/i.test(ua) ? "iOS"
    : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows"
    : /macintosh|mac os x/i.test(ua) ? "macOS" : /cros/i.test(ua) ? "ChromeOS"
    : /linux/i.test(ua) ? "Linux" : "Другая";
  const browser = /YaBrowser/i.test(ua) ? "Яндекс Браузер" : /Edg(?:e|A|iOS)?\//i.test(ua) ? "Edge"
    : /Firefox|FxiOS/i.test(ua) ? "Firefox" : /OPR\/|Opera/i.test(ua) ? "Opera"
    : /SamsungBrowser/i.test(ua) ? "Samsung Internet" : /Chrome|CriOS/i.test(ua) ? "Chrome"
    : /Safari/i.test(ua) ? "Safari" : "Другой";
  return { device, system, browser };
}

// График дополняется только нулями. Календарные месяцы на краях года
// могут быть неполными, потому что сам интервал равен ровно 365 дням.
function timeline(start, end, days, rows) {
  const byTime = new Map(rows.map((r) => [r.bucket, r]));
  const series = [];
  for (let t = start; t < end;) {
    const iso = date(t), hour = Math.floor((t + SHIFT) / HOUR) % 24;
    let bucket, label;
    if (days === 1) {
      bucket = Math.floor((t + SHIFT) / HOUR);
      label = String(hour).padStart(2, "0") + ":00";
      t += HOUR;
    } else if (days === 365) {
      bucket = iso.slice(0, 7);
      label = iso.slice(5, 7) + "." + iso.slice(2, 4);
      t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 1) - SHIFT;
    } else {
      bucket = Math.floor((t + SHIFT) / DAY);
      label = iso.slice(8) + "." + iso.slice(5, 7);
      t += DAY;
    }
    const row = byTime.get(bucket);
    series.push({ label, views: row?.views ?? 0, visitors: row?.visitors ?? 0 });
  }
  return series;
}

export function createVyxAnalytics(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const filename = join(directory, "vyx-analytics.sqlite");
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    PRAGMA busy_timeout=250;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS page_views(
      id INTEGER PRIMARY KEY, view_hash BLOB UNIQUE NOT NULL, visitor BLOB NOT NULL,
      started INTEGER NOT NULL, seen INTEGER NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL,
      device TEXT NOT NULL, system TEXT NOT NULL, browser TEXT NOT NULL, country TEXT NOT NULL,
      city TEXT, lat INTEGER, lon INTEGER,
      seconds INTEGER NOT NULL, depth INTEGER NOT NULL, actions INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS view_time ON page_views(started);
    CREATE INDEX IF NOT EXISTS visitor_time ON page_views(visitor,started);
    CREATE INDEX IF NOT EXISTS recent_visitors ON page_views(seen,visitor);
    CREATE TABLE IF NOT EXISTS offers(
      view_id INTEGER REFERENCES page_views(id) ON DELETE CASCADE,
      partner TEXT NOT NULL, clicked INTEGER NOT NULL,
      PRIMARY KEY(view_id, partner)
    ) STRICT, WITHOUT ROWID;
  `);

  // Один просмотр страницы = одна строка. Даже при доставке клика раньше
  // page_view не теряем действие и не прибавляем время или просмотр дважды.
  const upsert = db.prepare(`
    INSERT INTO page_views(view_hash,visitor,started,seen,path,source,device,system,browser,country,city,lat,lon,seconds,depth,actions)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(view_hash) DO UPDATE SET
      seen=max(seen,excluded.seen), seconds=max(seconds,excluded.seconds),
      depth=max(depth,excluded.depth), actions=actions | excluded.actions
    WHERE visitor=excluded.visitor AND path=excluded.path
    RETURNING id`);
  const offer = db.prepare(`
    INSERT INTO offers(view_id,partner,clicked) VALUES(?,?,?)
    ON CONFLICT(view_id,partner) DO UPDATE SET clicked=max(clicked,excluded.clicked)`);
  const prune = db.prepare("DELETE FROM page_views WHERE started < ?");
  let lastCleanup;
  function clean(now) {
    const hour = Math.floor(now / HOUR);
    if (hour !== lastCleanup) {
      prune.run(now - 400 * DAY);
      lastCleanup = hour;
    }
  }

  function record(body, { userAgent = "", country, city, lat, lon, now = Date.now() } = {}) {
    if (!valid(body) || typeof userAgent !== "string" || userAgent.length > 2048 ||
        /bot\b|googlebot|yandexbot|crawler|spider|slurp|headless|lighthouse|pagespeed|facebookexternalhit|curl\/|wget\/|python-requests|go-http-client/i.test(userAgent))
      return false;
    const { device, system, browser } = classify(userAgent);
    const code = typeof country === "string" && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : "";
    const town = code && typeof city === "string" && city.length <= 80 &&
      /^[\p{L}\p{M}\p{N} .\-'’(),·]+$/u.test(city) && /\p{L}/u.test(city) ? city.trim() : null;
    const coordinates = town && Number.isInteger(lat) && Math.abs(lat) <= 90 &&
      Number.isInteger(lon) && Math.abs(lon) <= 180;
    const { event, visitor, view, source, path, seconds, depth, partner } = body;
    clean(now);
    if (partner) db.exec("BEGIN IMMEDIATE");
    try {
      const row = upsert.get(hash(view), hash(visitor), now, now, path === "/index.html" ? "/" : path,
        source, device, system, browser, code, town, coordinates ? lat : null, coordinates ? lon : null,
        seconds, depth, flags[event]);
      if (partner) {
        if (row) offer.run(row.id, partner, Number(event === "affiliate_click"));
        db.exec("COMMIT");
      }
      return Boolean(row);
    } catch (error) {
      if (partner && db.isTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }

  const query = prepareReport(db);
  function report(period = "today", now = Date.now()) {
    clean(now);
    return query(period, now);
  }

  // Один фоновый читатель на хранилище. Одновременные запросы одного
  // периода делят снимок. В полночь по Екатеринбургу кэш обнуляется.
  const cache = new Map();
  let queue = Promise.resolve();
  async function reportAsync(period = "today", now = Date.now()) {
    if (!periods.has(period)) throw new RangeError("Некорректный период аналитики");
    if (!db.isOpen) throw new Error("Хранилище аналитики закрыто");
    const day = localDay(now);
    const cached = cache.get(period);
    if (cached?.day === day && now >= cached.time && now - cached.time < 15000)
      return structuredClone(await cached.result);
    clean(now);
    const result = queue.then(() => {
      if (!db.isOpen) throw new Error("Хранилище аналитики закрыто");
      return readSnapshot(filename, period, now);
    });
    cache.set(period, { day, time: now, result });
    queue = result.then(() => {}, () => {
      if (cache.get(period)?.result === result) cache.delete(period);
    });
    return structuredClone(await result);
  }
  return { record, report, reportAsync, close() { cache.clear(); if (db.isOpen) db.close(); } };
}

function readSnapshot(filename, period, now) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { job: "vyx-analytics-read", filename, period, now }, execArgv: [], env: {},
    });
    const timer = setTimeout(() => {
      reject(new Error("Превышено время подготовки отчёта VYX"));
      void worker.terminate();
    }, 30000);
    worker.once("error", reject);
    worker.once("message", resolve);
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("Нет ответа от обработчика аналитики"));
    });
  });
}

function prepareReport(db) {
  const range = "started >= ? AND started < ?";
  const counts = "count(*) AS views, count(DISTINCT visitor) AS visitors";
  const activity = `coalesce(sum(seconds),0) AS seconds,
    count(*) FILTER(WHERE actions & 1) AS reads, count(*) FILTER(WHERE actions & 2) AS finishes,
    count(*) FILTER(WHERE actions & 4) AS saves, count(*) FILTER(WHERE actions & 8) AS shares`;
  const totalsQuery = db.prepare(`
    SELECT ${counts}, ${activity},
      count(*) FILTER(WHERE actions & 16) AS searches, count(*) FILTER(WHERE actions & 32) AS copies,
      count(*) FILTER(WHERE actions & 64) AS rss, count(*) FILTER(WHERE actions & 128) AS tools
    FROM page_views WHERE ${range}`);
  const returning = db.prepare(`
    SELECT count(*) AS n FROM (
      SELECT visitor, max(started) AS latest FROM page_views WHERE ${range} GROUP BY visitor
    ) AS current WHERE EXISTS (
      SELECT 1 FROM page_views AS prior WHERE prior.visitor=current.visitor
      AND prior.started < ((current.latest + ${SHIFT}) / ${DAY}) * ${DAY} - ${SHIFT}
    )`);
  const partners = db.prepare(`
    SELECT partner, path, count(*) AS impressions, sum(clicked) AS clicks
    FROM offers JOIN page_views ON page_views.id=offers.view_id WHERE ${range}
    GROUP BY partner, path ORDER BY clicks DESC, impressions DESC, partner, path`);
  const perPage = db.prepare(`
    SELECT path, ${counts}, ${activity} FROM page_views WHERE ${range}
    GROUP BY path ORDER BY views DESC, path`);
  const dimensions = ["source", "device", "browser", "system", "country"].map((key) => [
    key === "country" ? "countries" : key + "s",
    db.prepare(`SELECT ${key} AS label, ${counts} FROM page_views
      WHERE ${range} AND ${key} <> '' GROUP BY ${key} ORDER BY views DESC,label`),
  ]);
  const cities = db.prepare(`
    SELECT city AS label, country, round(avg(lat)) AS lat, round(avg(lon)) AS lon, ${counts}
    FROM page_views WHERE ${range} AND city IS NOT NULL GROUP BY country, city
    HAVING count(DISTINCT visitor) >= 3 ORDER BY visitors DESC, views DESC, country, city LIMIT 35`);
  const online = db.prepare("SELECT count(DISTINCT visitor) AS n FROM page_views WHERE seen >= ? AND seen <= ?");
  const firstSeen = db.prepare("SELECT min(started) AS first FROM page_views");
  function summary(start, end, offers) {
    const total = { ...totalsQuery.get(start, end), returning: returning.get(start, end).n,
      impressions: 0, clicks: 0 };
    for (const p of offers) {
      total.impressions += p.impressions;
      total.clicks += p.clicks;
    }
    return total;
  }

  return function report(period, now) {
    const days = periods.get(period);
    if (!days) throw new RangeError("Некорректный период аналитики");
    const end = localDay(now) + (period === "yesterday" ? 0 : DAY);
    const start = end - days * DAY, previousStart = start - days * DAY;
    const until = Math.min(now + 1, end);
    const bucket = days === 365 ? "strftime('%Y-%m', started/1000, 'unixepoch','+5 hours')"
      : `(started + ${SHIFT}) / ${days === 1 ? HOUR : DAY}`;
    const buckets = db.prepare(`SELECT ${bucket} AS bucket, ${counts}
      FROM page_views WHERE ${range} GROUP BY bucket`).all(start, until);
    const offers = partners.all(start, until);
    const clicks = new Map();
    for (const p of offers) clicks.set(p.path, (clicks.get(p.path) ?? 0) + p.clicks);
    return {
      start: date(start), end: date(end - 1),
      previousStart: date(previousStart), previousEnd: date(start - 1),
      online: online.get(now - 300000, now).n,
      firstSeen: firstSeen.get().first,
      totals: summary(start, until, offers),
      previous: summary(previousStart, start, partners.all(previousStart, start)),
      series: timeline(start, end, days, buckets),
      pages: perPage.all(start, until).map((row) => ({ ...row, clicks: clicks.get(row.path) ?? 0 })),
      ...Object.fromEntries(dimensions.map(([key, stmt]) => [key, stmt.all(start, until)])),
      cities: cities.all(start, until),
      partners: offers,
    };
  };
}

if (!isMainThread && workerData?.job === "vyx-analytics-read") {
  const { filename, period, now } = workerData;
  const reader = new DatabaseSync(filename, { readOnly: true });
  try {
    // Один согласованный WAL-снимок на все блоки панели.
    reader.exec("PRAGMA busy_timeout=1000; BEGIN");
    const data = prepareReport(reader)(period, now);
    reader.exec("COMMIT");
    parentPort.postMessage(data);
  } finally { reader.close(); }
}
