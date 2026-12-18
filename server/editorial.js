import { createReaderAccounts } from "./reader-accounts.js";
import { createReaderForum, isForumPath } from "./reader-forum.js";
import { withLanguage, isEnglish, isReaderPath, localPath, tr } from "./editorial-language.js";
import { createEditions, linksFor, bilingualSitemap } from "./editorial-editions.js";
import { englishInfo, englishPages } from "./editorial-en.js";
import { forumPage, localizeForum } from "./reader-forum-pages.js";
import { createReaderComments } from "./reader-comments.js";
import { createEditorialAnalytics } from "./editorial-analytics.js";
import {
  createEditorialStore,
  sections,
  safeURL,
  validateRecord,
} from "./editorial-store.js";
import { esc, markdown } from "./editorial-markdown.js";
import {
  shell,
  home,
  listing,
  article,
  recordPath,
  partnerCard,
} from "./editorial-pages.js";
import { withDB } from "./db.js";
import {
  session,
  sameOrigin,
  fail,
  json,
  handleError,
  appURL,
} from "./http.js";
import { requireAdmin } from "./admin.js";
import { mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { validMediaBytes } from "./media.js";
import { collectionSchema, publicationSchema, llmsIndex } from "./editorial-seo.js";
import {apiAccessPage} from './api-access.js';
import { createImageVariants, parseVariant } from "./editorial-images.js";

let instance;
export function editorialHandler(req, res) {
  instance ??= createEditorialHandler({
    directory:
      process.env.VYX_EDITORIAL_DIR ||
      (process.env.NODE_ENV === "production"
        ? "/var/lib/vyx/editorial"
        : ".data/editorial"),
  });
  return instance(req, res);
}
editorialHandler.notFound = (req, res) => instance.notFound(req, res);
const routeKinds = {
  reviews: "review",
  news: "news",
  guides: "guide",
  tools: "tool",
  categories: "category",
};
const statuses = {
  draft: "Черновик",
  review: "На проверке",
  scheduled: "Запланировано",
  published: "Опубликовано",
  archived: "Архив",
};
export function createEditorialHandler({
  directory,
  authenticate = async (req) =>
    withDB(async (db) => {
      const user = await session(db, req);
      requireAdmin(user);
      return user;
    }),
  store = createEditorialStore(directory),
  imageOptions,
  analyticsOptions,
} = {}) {
  const salt = randomBytes(32).toString("hex"),
    buckets = new Map();
  const editions = createEditions(store);
  const analytics = createEditorialAnalytics(store, analyticsOptions);
  const accounts = createReaderAccounts(store.db);
  const comments = createReaderComments(store, accounts);
  const forum = createReaderForum(store, accounts);
  const images = createImageVariants(store.root, imageOptions);
  function throttle(req, key, max, seconds = 60) {
    const fingerprint = createHash("sha256")
      .update(
        salt +
          String(
            req.headers["x-forwarded-for"] ||
              req.socket?.remoteAddress ||
              "unknown",
          )
            .split(",")[0]
            .trim(),
      )
      .digest("hex");
    const id = key + fingerprint,
      now = Date.now(),
      old = buckets.get(id),
      next =
        old && old.until > now
          ? { ...old, n: old.n + 1 }
          : { n: 1, until: now + seconds * 1000 };
    if (buckets.size > 5000)
      for (const [k, v] of buckets) if (v.until < now) buckets.delete(k);
    if (buckets.size > 10000) fail(429, "Попробуйте позднее.");
    buckets.set(id, next);
    if (next.n > max) fail(429, "Слишком много запросов. Попробуйте позже.");
  }
  async function input(req, limit = 160000) {
    if (
      !String(req.headers["content-type"] || "").startsWith("application/json")
    )
      fail(415, "Отправьте JSON.");
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > limit) fail(413, "Материал слишком большой.");
      chunks.push(bytes);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      fail(400, "Некорректный JSON.");
    }
  }
  function respond(
    req,
    res,
    status,
    type,
    body,
    cache = "public,max-age=0,must-revalidate",
  ) {
    const bytes = Buffer.from(body);
    res.statusCode = status;
    res.setHeader("Content-Type", type + "; charset=utf-8");
    res.setHeader("Cache-Control", cache);
    const etag = '"' + createHash("sha256").update(bytes).digest("hex") + '"';
    res.setHeader("ETag", etag);
    if (status === 200 && req.headers["if-none-match"] === etag) {
      res.statusCode = 304;
      res.end();
      return;
    }
    res.end(req.method === "HEAD" ? undefined : bytes);
  }
  const move = (res, path, status = 301) => {
    res.statusCode = status;
    res.setHeader("Location", path);
    res.setHeader("Cache-Control", "no-store");
    res.end();
  };
  function handler(req, res) {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/en") {
      move(res, "/en/" + url.search);
      return true;
    }
    const en = url.pathname.startsWith("/en/");
    if (en) {
      // Only public reading routes get an English path. Auth, analytics and
      // write endpoints always keep their original, single set of URLs.
      const raw = url.pathname.slice(3);
      if (!["GET", "HEAD"].includes(req.method) || !isReaderPath(raw)) return false;
      url.pathname = raw;
    }
    if (!isReaderPath(url.pathname)) return route(req, res, url);
    const all = editions();
    return withLanguage(en ? "en" : "ru", () => route(req, res, url),
      { links: linksFor(url, all), available: all.en.paths });
  }
  async function route(req, res, url) {
    const path = url.pathname;
    const trimmed = path.replace(/\/+$/, "");
    if (path !== trimmed && trimmed && ["GET", "HEAD"].includes(req.method) &&
      (isForumPath(trimmed) || /^\/(news|reviews|guides|tools|categories)\/[^/]+$/.test(trimmed) ||
       ["/news", "/reviews", "/guides", "/tools", "/api-access", "/search", "/about", "/privacy", "/terms", "/disclosure"].includes(trimmed))) {
      move(res, (isEnglish() ? "/en" : "") + trimmed + url.search);
      return true;
    }
    if (
      ![
        "/",
        "/index.html",
        "/news",
        "/reviews",
        "/guides",
        "/tools",
        "/api-access",
        "/search",
        "/about",
        "/privacy",
        "/terms",
        "/disclosure",
        "/feed.xml",
        "/sitemap.xml",
        "/editor",
        "/admin",
        "/api/editorial",
        "/api/analytics",
        "/api/comments",
        "/api/forum",
        "/llms.txt",
      ].includes(path) &&
      !isForumPath(path) &&
      !/^\/(news|reviews|guides|tools|categories)\/[^/]+$/.test(path) &&
      !path.startsWith("/go/") &&
      !path.startsWith("/editorial-media/")
    )
      return false;
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data:; connect-src 'self'; media-src 'self' https:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    try {
      if (path === "/api/forum") {
        await forum.handle(req, res, url, throttle, input);
        return true;
      }
      if (path === "/api/comments") {
        await comments.handle(req, res, url, throttle, input);
        return true;
      }
      if (path === "/api/analytics") {
        await analytics.collect(req, res, throttle, input, url);
        return true;
      }
      if (path === "/api/editorial") {
        const user = await authenticate(req);
        throttle(req, "editor:" + user.id, 180);
        if (url.searchParams.get("action") === "forum") {
          await forum.handle(req, res, url, throttle, input, true);
          return true;
        }
        if (url.searchParams.get("action") === "comments") {
          await comments.handle(req, res, url, throttle, input, true);
          return true;
        }
        if (req.method === "GET") {
          if (url.searchParams.get("action") === "analytics") {
            throttle(req, "dashboard:" + user.id, 30);
            await analytics.dashboard(res, url.searchParams.get("period") || "7d");
            return true;
          }
          json(res, 200, {
            records: store.all(),
            stats: store.stats(),
            reportedComments: comments.reportCount(),
            reportedForum: forum.reportCount(),
            user: { name: user.name },
            statuses,
          });
          return true;
        }
        if (req.method !== "POST") fail(405, "Метод не поддерживается.");
        sameOrigin(req);
        if (url.searchParams.get("action") === "upload") {
          const mime = req.headers["content-type"],
            types = {
              "image/png": "png",
              "image/jpeg": "jpg",
              "image/webp": "webp",
              "image/avif": "avif",
              "image/gif": "gif",
              "video/mp4": "mp4",
              "video/webm": "webm",
            };
          if (!types[mime])
            fail(415, "Загрузите JPG, PNG, WebP, GIF, AVIF, MP4 или WebM.");
          let size = 0;
          const chunks = [];
          for await (const chunk of req) {
            size += chunk.length;
            if (size > (mime.startsWith("image/") ? 10 : 50) * 1024 * 1024)
              fail(413, "Изображение до 10 МБ, видео до 50 МБ.");
            chunks.push(chunk);
          }
          const bytes = Buffer.concat(chunks);
          if (!validMediaBytes(bytes, mime))
            fail(415, "Содержимое файла не соответствует формату.");
          const folder = join(store.root, "media");
          await mkdir(folder, { recursive: true, mode: 0o700 });
          const name = randomUUID() + "." + types[mime];
          await writeFile(join(folder, name), bytes, {
            flag: "wx",
            mode: 0o600,
          });
          json(res, 200, { url: "/editorial-media/" + name });
          return true;
        }
        const value = await input(req);
        if (value.action === "preview") {
          const records = store.all(),
            rendered = markdown(String(value.body || ""), {
              partner: (slug) => {
                const p = records.find(
                  (r) => r.kind === "partner" && r.slug === slug,
                );
                return p ? partnerCard(p, "") : "";
              },
            });
          if (value.record) {
            const preview = validateRecord({
              ...value.record,
              status: "draft",
            });
            const record = {
              ...preview,
              id: value.record.id || "preview",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              publishedAt: preview.publishedAt || new Date().toISOString(),
            };
            json(res, 200, {
              html: article(record, records),
              toc: rendered.toc,
            });
          } else json(res, 200, rendered);
          return true;
        }
        if (value.action !== "save") fail(400, "Неизвестное действие.");
        const d = value.record?.data || {};
        for (const [field, kinds] of [
          ["categories", ["category"]],
          ["tags", ["tag"]],
          ["partners", ["partner"]],
          ["tools", ["tool"]],
          ["related", ["review", "guide", "news", "tool"]],
          ["translations", ["review", "guide", "news", "tool"]],
        ]) {
          if (
            d[field] !== undefined &&
            (!Array.isArray(d[field]) ||
              d[field].some((id) => !kinds.includes(store.get(id)?.kind)))
          )
            fail(400, "Проверьте связанные записи.");
        }
        const record = store.save(value.record || {});
        json(res, 200, { record });
        return true;
      }
      if (!["GET", "HEAD"].includes(req.method))
        fail(405, "Метод не поддерживается.");
      if (path.startsWith("/editorial-media/")) {
        const name = path.slice("/editorial-media/".length),
          variant = parseVariant(path);
        let file, type;
        if (variant) {
          const found = await images.resolve(variant);
          if (!found) fail(404, "Файл не найден.");
          ({ file, type } = found);
        } else {
          if (!/^[a-f0-9-]{36}\.(png|jpg|webp|gif|avif|mp4|webm)$/.test(name))
            fail(404, "Файл не найден.");
          file = join(store.root, "media", name);
          type = {
            png: "image/png",
            jpg: "image/jpeg",
            webp: "image/webp",
            gif: "image/gif",
            avif: "image/avif",
            mp4: "video/mp4",
            webm: "video/webm",
          }[name.split(".").pop()];
        }
        const info = await stat(file).catch(() => null);
        if (!info) fail(404, "Файл не найден.");
        res.setHeader("Content-Type", type);
        res.setHeader("X-Content-Type-Options", "nosniff");
        // Upload names are random UUIDs written once (flag "wx"); copies derive from them.
        res.setHeader("Cache-Control", "public,max-age=31536000,immutable");
        res.setHeader("Accept-Ranges", "bytes");
        let start = 0,
          end = info.size - 1;
        if (req.headers.range) {
          const match = req.headers.range.match(/^bytes=(\d+)-(\d*)$/);
          if (!match) fail(416, "Некорректный диапазон.");
          start = Number(match[1]);
          end = match[2] ? Math.min(Number(match[2]), end) : end;
          if (!Number.isSafeInteger(start) || start > end || start >= info.size)
            fail(416, "Некорректный диапазон.");
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${info.size}`);
        }
        res.setHeader("Content-Length", end - start + 1);
        if (req.method === "HEAD") res.end();
        else await pipeline(createReadStream(file, { start, end }), res);
        return true;
      }
      const all = editions();
      const records = isEnglish() ? all.en.records : all.ru.records;
      const settings = records.find((r) => r.kind === "settings")?.data || (isEnglish()
        ? { summary: "AI news, hands-on guides, reviews and tools from VYX." } : {});
      res.setHeader("Content-Language", tr("ru", "en"));
      const origin = appURL();
      const page = (title, body, options = {}) =>
        shell({
          title,
          body,
          description: settings.summary,
          path,
          origin,
          settings,
          analytics: path !== "/editor",
          ...options,
        });
      if (path.startsWith("/go/")) {
        const partner = records.find(
          (r) =>
            r.id === path.slice(4) && r.kind === "partner" && r.data.active,
        );
        if (!partner) fail(404, "Предложение не найдено.");
        const destination = safeURL(
          partner.data.referralURL || partner.data.officialURL,
          { local: false },
        );
        if (!destination) fail(404, "Ссылка не указана.");
        const source = records.find(
          (r) =>
            r.id === url.searchParams.get("source") &&
            r.data.partners.includes(partner.id),
        );
        throttle(req, "click:" + partner.id, 5, 60);
        if (req.method === "GET") store.track(partner.id, source?.id || "");
        res.setHeader("X-Robots-Tag", "noindex,nofollow");
        move(res, destination, 302);
        return true;
      }
      if (isForumPath(path)) {
        const model = localizeForum(forum.page(url));
        const board = model.boards.find(b => b.slug === model.board);
        const name = model.topic?.title || (board ? board.name + tr(" — форум", " forum") : tr("Форум о нейросетях", "AI discussion forum"));
        const number = model.page > 1 ? tr(" — страница ", " – Page ") + model.page : "";
        respond(req, res, 200, "text/html", page(name + number + " | VYX", forumPage(model), {
          active: "/forum",
          path: path + (model.page > 1 ? "?page=" + model.page : ""),
          description: board?.description || tr("Вопросы и опыт читателей VYX. Обсуждайте GPT, Claude, DeepSeek, Gemini и локальные модели.", "Discuss GPT, Claude, DeepSeek, Gemini and local AI models with VYX readers. Ask questions and share practical advice."),
          noindex: path !== "/forum" || model.page > 1,
        }), "no-store");
        return true;
      }
      if (path === "/admin") {
        move(res, "/editor", 302);
        return true;
      }
      if (path === "/editor") {
        const section = url.searchParams.get("section");
        const dashboard = section === "analytics";
        const moderation = section === "comments" || section === "forum";
        const body = moderation
          ? '<link rel="stylesheet" href="/editorial-comments.css"><div id="editor-comments" class="editor-shell"><p role="status">Проверяем права редактора…</p></div><script defer src="/editorial-comments.js"></script>'
          : dashboard
          ? '<link rel="stylesheet" href="/editorial-dashboard.css"><div id="vyx-dashboard" class="va"><p role="status">Загружаем статистику…</p></div><script defer src="/editorial-dashboard.js"></script>'
          : '<div class="editor-shell"><header class="editor-toolbar"><div><p class="eyebrow">VYX / Редакция</p><h1>Управление контентом</h1></div><div class="editor-links"><a class="button secondary" href="/editor?section=comments" data-moderation>Комментарии</a><a class="button secondary" href="/editor?section=forum" data-forum-moderation>Форум</a><a class="button secondary" href="/editor?section=analytics">Аналитика ↗</a><a class="text-link" href="/">Открыть сайт</a></div></header><div id="editor-root"><p role="status">Проверяем права редактора…</p></div></div><script defer src="/editorial-admin.js"></script>';
        respond(
          req,
          res,
          200,
          "text/html",
          page(section === "forum" ? "Форум VYX" : moderation ? "Комментарии VYX" : dashboard ? "Аналитика VYX" : "Редакция VYX", body, { noindex: true }),
          "private,no-store",
        );
        return true;
      }
      if (path === "/sitemap.xml") {
        respond(req, res, 200, "application/xml", bilingualSitemap(all, origin));
        return true;
      }
      if (path === "/api-access") {
        const api = apiAccessPage(records);
        respond(req, res, 200, "text/html", page(api.title, api.body, {
          description: api.description, active: "/api-access", noindex: !api.ready || url.searchParams.size > 0,
          schema: {...api.schema, url: origin + localPath(path)},
        }));
        return true;
      }
      if (path === "/llms.txt") {
        respond(
          req,
          res,
          200,
          "text/plain",
          llmsIndex(records, origin),
        );
        return true;
      }
      if (path === "/feed.xml") {
        const articles = records
          .filter((r) => ["guide", "review", "news"].includes(r.kind))
          .slice(0, 30);
        respond(
          req,
          res,
          200,
          "application/rss+xml",
          `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>VYX</title><link>${esc(isEnglish() ? origin + "/en/" : origin)}</link><description>${esc(settings.summary)}</description><language>${tr("ru", "en")}</language>${articles.map((r) => `<item><title>${esc(r.data.title)}</title><link>${esc(origin + recordPath(r))}</link><guid>${esc(origin + recordPath(r))}</guid><description>${esc(r.data.summary)}</description><pubDate>${new Date(r.publishedAt).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`,
        );
        return true;
      }
      const legal = isEnglish() ? englishInfo : {
        "/about": [
          "О VYX",
          "VYX — независимая платформа об искусственном интеллекте. Мы объединяем обзоры инструментов и практические инструкции. Материалы проходят редакторскую проверку.",
          "Discover. Learn. Build.",
          "Мы публикуем сведения об авторе и дате обновления, обозначаем демонстрационные материалы и раскрываем партнёрские ссылки.",
        ],
        "/disclosure": [
          "Партнёрские ссылки",
          "Некоторые публикации содержат партнёрские ссылки. Если вы переходите по ним или оплачиваете сервис, VYX может получить вознаграждение от поставщика.",
          "Прозрачность предложений",
          "Промокоды, бонусы и ограничения описаны в соответствующем блоке. Проверяйте условия на сайте поставщика перед покупкой. Ссылка не означает гарантию результата.",
        ],
        "/privacy": [
          "Конфиденциальность",
          "Для чтения материалов регистрация не требуется. Избранное и тема оформления сохраняются в вашем браузере.",
          "Какие данные обрабатываются",
          "При переходах по партнёрским ссылкам сохраняются агрегированные счётчики по дате и материалу. Адреса посетителей в эти счётчики не записываются. Для защиты от частых запросов временно используются хеши адресов в памяти сервера. Авторизация редактора использует X и защищённую cookie-сессию. Серверные журналы могут содержать технические сведения о запросах. С вашего согласия VYX учитывает просмотры публичных страниц, время видимости, глубину чтения, действия и показы ссылок. Случайный идентификатор браузера сохраняется на срок до 90 дней. На сервере сохраняются хеши идентификаторов, путь без параметров, группа источника перехода, тип устройства, браузер и ОС. Примерные страна и город определяются по IP на самом сервере. В базе аналитики нет IP-адресов, полных адресов перехода и текстов поиска. Срок хранения событий составляет до 400 дней. Мы не записываем экран и не передаём эти события внешним счётчикам. Выбор можно изменить кнопкой «Настройки аналитики» внизу страницы. До согласия и после отказа новые события не отправляются. Удалить локальные настройки можно через очистку данных сайта в браузере.",
        ],
        "/terms": [
          "Условия использования",
          "VYX предоставляет информационные материалы об искусственном интеллекте. Возможности и условия сторонних сервисов могут меняться.",
          "Использование материалов",
          "Проверяйте важные результаты работы моделей и условия поставщиков. Соблюдайте права авторов и правила сторонних сервисов. Публикации не предоставляют лицензию на чужие программные продукты. Для обращений используйте контакт редакции, если он указан внизу страницы.",
        ],
      };
      if (legal[path]) {
        const [title, intro, heading, text, more] = legal[path];
        const readers = {
          "/privacy": "<h2>Комментарии и аккаунты читателей</h2><p>Комментарий, время отправки и логин или гостевой псевдоним видны всем. Пароль хранится в виде защищённого хеша. Электронная почта для регистрации не нужна. VYX хранит отметки «Нравится» для материалов и комментариев. Публично видно только их количество. Для входа и управления гостевыми комментариями и отметками VYX использует отдельные служебные cookie на 30 дней. Гостевой псевдоним различается в разных обсуждениях. После очистки или истечения срока действия гостевой cookie удалить свой гостевой комментарий или снять такую отметку не получится. Жалобы поступают редакции.</p><h2>Форум</h2><p>Темы и ответы открыты для чтения всем. При публикации видны ваш логин, текст и время отправки. Жалобы видны редакции.</p>",
          "/terms": "<h2>Обсуждения</h2><p>Обсуждайте материал без рекламы, ссылок, спама и оскорблений. Не публикуйте личные данные и не выдавайте себя за других. Автор может удалить свой комментарий, а редакция — скрыть нарушающий правила. Для обращения к редакции нажмите «Пожаловаться» под сообщением.</p><h2>Форум</h2><p>Чтобы создать тему или ответить, войдите в аккаунт читателя VYX. Выбирайте подходящую ветку и придерживайтесь правил обсуждения. Автор может удалить свой ответ или свою тему вместе с ответами. Редакция может скрыть сообщение или тему целиком.</p>",
        };
        respond(
          req,
          res,
          200,
          "text/html",
          page(
            title + " | VYX",
            `<article class="legal"><h1>${title}</h1><p>${intro}</p><h2>${heading}</h2><p>${text}</p>${isEnglish() ? (more || "") : (readers[path] || "")}</article>`,
            {description:intro},
          ),
        );
        return true;
      }
      if (path === "/" || path === "/index.html") {
        respond(
          req,
          res,
          200,
          "text/html",
          page(
            settings.seoTitle || tr("VYX — новости нейросетей, обзоры и гайды", "VYX – AI News, Reviews and Guides"),
            home(records, settings),
            {
              path: "/",
              description: settings.seoDescription || settings.summary,
              schema: {
                "@type": "WebSite",
                name: "VYX",
                url: origin,
                inLanguage: tr("ru", "en"),
                description: settings.seoDescription || settings.summary,
              },
            },
          ),
        );
        return true;
      }
      const match = path.match(
        /^\/(news|reviews|guides|tools|categories)\/([^/]+)$/,
      );
      const listingOptions = () => {
        const page = Number(url.searchParams.get("page") || 1);
        if (!Number.isSafeInteger(page) || page < 1 || page > 10000)
          fail(400, "Некорректный номер страницы.");
        return {
          page,
          query: (url.searchParams.get("q") || "").slice(0, 120),
          tag: url.searchParams.get("tag") || "",
          sort: url.searchParams.get("sort") === "title" ? "title" : "new",
        };
      };
      if (match) {
        const kind = routeKinds[match[1]],
          record = records.find((r) => r.kind === kind && r.slug === match[2]);
        if (!record) {
          const target = store.get(store.redirect(path));
          if (store.visible(target) && records.some(r => r.id === target.id)) {
            move(res, recordPath(target));
            return true;
          }
          fail(404, "Материал не найден.");
        }
        if (kind === "category") {
          const options = listingOptions();
          const categorySummary = record.data.summary || tr(
            `Гайды, обзоры и AI-инструменты по теме «${record.data.title}». Практические материалы и сценарии применения на VYX.`,
            `Explore ${record.data.title} on VYX. Find recent AI news, practical tutorials, reviews and tools for your projects.`);
          const result = listing(records, {
            ...options,
            title: record.data.title,
            summary: categorySummary,
            category: record.id,
            fixedCategory: true,
          });
          if (options.page > result.total || (!result.count && !options.query && !options.tag)) fail(404, "В категории пока нет публикаций.");
          const canonical = options.page > 1 ? path + "?page=" + options.page : path;
          const categoryTitle = (record.data.seoTitle || record.data.title + tr(": гайды и AI-инструменты", " – Guides and AI Tools")) + (options.page > 1 ? tr(" — страница ", " – Page ") + options.page : "");
          respond(
            req,
            res,
            200,
            "text/html",
            page(
              categoryTitle + " | VYX",
              result.body,
              {
                description: record.data.seoDescription || categorySummary,
                path: canonical,
                noindex: !result.count || !!options.query || !!options.tag || options.sort !== "new",
                schema: collectionSchema(record.data.title, categorySummary, origin, canonical, result),
              },
            ),
          );
          return true;
        }
        const schema = publicationSchema(record, records, origin);
        respond(
          req,
          res,
          200,
          "text/html",
          page(
            (record.data.seoTitle || record.data.title) + " | VYX",
            article(record, records, { discussion: ["news", "guide", "review"].includes(kind) }),
            {
              description: record.data.seoDescription || record.data.summary,
              schema,
              imageAlt: record.data.coverAlt || record.data.title,
              largeImage: !!schema.image,
            },
          ),
        );
        return true;
      }
      const kind = routeKinds[path.slice(1)],
        titles = isEnglish() ? englishPages : {
          "/news": [
            "Новости нейросетей",
            "Новости нейросетей и искусственного интеллекта: новые модели, обновления AI-сервисов, тесты производительности и локальный запуск.",
          ],
          "/reviews": [
            "Обзоры нейросетей и ИИ-агентов",
            "Обзоры нейросетей и AI-сервисов: возможности, ограничения, тарифы и сценарии применения. Разбираемся, какой инструмент подходит под вашу задачу.",
          ],
          "/guides": [
            "Гайды по ChatGPT, Claude и Codex",
            "Как пользоваться ChatGPT и Codex, создавать сайты с ИИ и оформлять подписки на нейросети. Пошаговые инструкции, настройки и примеры задач.",
          ],
          "/tools": ["Инструменты и сервисы для нейросетей", "Сервисы для работы с нейросетями: подписки и аккаунты ChatGPT, Claude и Gemini, VPN и прокси. Рекомендации VYX, пробный доступ и промокоды."],
          "/search": [
            "Поиск по VYX",
            "Найдите новости, обзоры, гайды и AI-инструменты.",
          ],
        };
      const [title, summary] = titles[path];
      const options = listingOptions(), number = options.page;
      const result = listing(records, {
        kind,
        title,
        summary,
        ...options,
        category: url.searchParams.get("category") || "",
      });
      if (number > result.total) fail(404, "Страница не найдена.");
      const canonical = number > 1 ? path + "?page=" + number : path;
      respond(
        req,
        res,
        200,
        "text/html",
        page(title + (number > 1 ? tr(" — страница ", " – Page ") + number : "") + " | VYX", result.body, {
          path: canonical,
          description: summary,
          schema: collectionSchema(title, summary, origin, canonical, result),
          noindex:
            !result.count ||
            path === "/search" ||
            options.sort !== "new" ||
            !!url.searchParams.get("q") ||
            !!url.searchParams.get("category") ||
            !!url.searchParams.get("tag"),
          active: path,
        }),
      );
      return true;
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return true;
      }
      if (path === "/api/editorial" || path === "/api/analytics" || path === "/api/comments" || path === "/api/forum") {
        handleError(res, error);
        return true;
      }
      const status = error.status || 500;
      res.setHeader("Cache-Control", "no-store");
      if (status >= 500)
        console.error("Editorial request failed", error.code || error.name);
      respond(
        req,
        res,
        status,
        "text/html",
        shell({
          origin: appURL(),
          path,
          title: status === 404 ? tr("Страница не найдена | VYX", "Page not found | VYX") : tr("VYX — ошибка запроса", "Request failed | VYX"),
          description: tr("Вернуться к материалам VYX.", "Back to VYX."),
          noindex: true,
          body: isEnglish() ? `<section class="legal"><h1>${status === 404 ? "Page not found" : "Request failed"}</h1><p>${status === 404 ? "This page is unavailable in English." : "Check the address or try again later."}</p><a class="button primary" href="/en/">Back to VYX</a></section>` : `<section class="legal"><h1>${status === 404 ? "Страница не найдена" : "Не удалось выполнить запрос"}</h1><p>${status < 500 ? esc(error.message) : "Попробуйте повторить запрос позднее."}</p><a class="button primary" href="/">На главную</a></section>`,
        }),
        "no-store",
      );
      return true;
    }
  }
  handler.notFound = (req, res) => {
    const en = new URL(req.url, "http://localhost").pathname.startsWith("/en/");
    return withLanguage(en ? "en" : "ru", () => respond(
      req,
      res,
      404,
      "text/html",
      shell({
        origin: appURL(),
        path: new URL(req.url, "http://localhost").pathname,
        title: tr("Страница не найдена | VYX", "Page not found | VYX"),
        description: tr("Вернуться к материалам VYX.", "Back to VYX."),
        noindex: true,
        body: en ? '<section class="legal"><h1>Page not found</h1><p>Check the address or search VYX.</p><a class="button primary" href="/en/search">Search</a></section>' : '<section class="legal"><h1>Страница не найдена</h1><p>Проверьте адрес или найдите материал через поиск.</p><a class="button primary" href="/search">Открыть поиск</a></section>',
      }),
      "no-store",
    ));
  };
  handler.store = store;
  handler.closeAnalytics = () => analytics.close();
  return handler;
}
