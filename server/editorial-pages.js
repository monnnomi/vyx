import {editorialAnalyticsConfig} from './editorial-analytics.js';
import { esc, markdown } from "./editorial-markdown.js";
import { sections } from "./editorial-store.js";
import { responsiveImage } from "./editorial-images.js";
import { isEnglish, languageLinks, localPath, tr } from "./editorial-language.js";

// <img> for an editorial upload: a smaller WebP copy per screen width (see editorial-images.js).
function picture(src, alt, sizes, { priority = false, className = "", story = null } = {}) {
  const i = responsiveImage(src, sizes);
  return `<img${className ? ` class="${className}"` : ""} src="${esc(i.src)}"${i.srcset ? ` srcset="${esc(i.srcset)}" sizes="${esc(i.sizes)}"` : ""} alt="${esc(alt)}"${storyTransition(story)} ${priority ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
// Look up the language at render time. A process serves both languages concurrently.
const labels = {
  get review() { return tr("Обзоры", "Reviews"); },
  get news() { return tr("Новости", "News"); },
  get guide() { return tr("Гайды", "Guides"); },
  get tool() { return tr("AI-инструменты", "AI tools"); },
  get category() { return tr("Категории", "Categories"); },
  get partner() { return tr("Партнёрская программа", "Affiliate program"); },
};
export const recordPath = (r) => localPath("/" + sections[r.kind] + "/" + r.slug);
const date = (value) =>
  value
    ? new Date(value).toLocaleDateString(tr("ru-RU", "en-US"), {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "";
const logo =
  '<span class="wordmark">VYX<span class="brand-spark" aria-hidden="true">✳</span></span>';
function card(record, all) {
  const d = record.data,
    category = all.find((c) => c.id === d.categories[0]);
  const image = record.kind === "tool" ? d.logo || d.cover : d.cover,
    logoTile = record.kind === "tool" && Boolean(d.logo);
  return `<article class="content-card ${record.kind === "tool" ? "tool-card" : ""}">
    <a class="card-cover ${image ? "has-image" : ""}${logoTile ? " has-logo" : ""}" href="${recordPath(record)}" aria-label="${esc(d.title)}">
      ${image ? picture(image, d.coverAlt, logoTile ? "68px" : "(max-width: 480px) 100vw, (max-width: 768px) 50vw, (max-width: 1400px) 33vw, 430px") : `<span class="cover-symbol" aria-hidden="true">${record.kind === "tool" ? "◈" : record.kind === "guide" ? "⌘" : "✳"}</span><span class="cover-category">${esc(category?.data.title || labels[record.kind])}</span>`}</a>
    <div class="card-body"><p class="eyebrow">${esc(category?.data.title || labels[record.kind])}${d.demo ? tr(" · Пример", " · Example") : ""}</p>
      <h3><a href="${recordPath(record)}">${esc(d.title)}</a></h3><p>${esc(d.summary)}</p>
      <div class="card-meta">${record.kind === "guide" ? esc([d.difficulty, d.duration].filter(Boolean).join(" · ")) : record.kind === "tool" ? esc(d.toolType || tr("AI-инструмент", "AI tool")) : date(record.publishedAt)}
        <span>${record.kind === "tool" ? tr("Подробнее", "Details") : tr("Читать", "Read")}</span></div></div></article>`;
}
// A stable, per-story name lets the browser pair the thumbnail with the
// article across real navigations, even when the feed order changes.
function storyTransition(record) {
  if (record?.kind !== "news" || !/^[a-z0-9-]+$/.test(record.slug)) return "";
  return ` style="--story-image:vyx-news-${record.slug}"`;
}

function newsMedia(record, index, lead) {
  const d = record.data;
  if (!d.cover) return "";
  const sizes = lead ? "(max-width: 900px) 100vw, (max-width: 1400px) 50vw, 680px" : "(max-width: 600px) 92px, 200px";
  const image = picture(d.cover, d.coverAlt, sizes, { priority: index === 0 });
  const link = `<a class="news-image" href="${recordPath(record)}" tabindex="-1" aria-hidden="true"${storyTransition(record)}>${image}</a>`;
  if (!lead) return link;
  // Topic-specific animation is a presentation layer. The CMS image is
  // always present for the initial paint, no-script readers and indexing.
  const scene = /бесшовн[а-яё]* текстур|seamless textures?/iu.test(d.title) ? "silk" : "light";
  return `<div class="lead-visual" data-scene="${scene}">${link}
    <button type="button" class="lead-replay" hidden aria-label="${tr('Повторить анимацию обложки', 'Replay cover animation')}">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.8 7M3 4v7h7"/></svg>
    </button></div>`;
}

function newsCard(record, index, lead = false) {
  const d = record.data;
  const more = lead ? `<a class="lead-read" href="${recordPath(record)}" aria-label="${tr('Читать новость «', 'Read story “')}${esc(d.title)}${tr('»', '”')}">${tr('Читать новость', 'Read story')} <span aria-hidden="true">→</span></a>` : "";
  return `<article class="news-card${d.cover ? " has-cover" : ""}${lead ? " news-lead" : ""}">${newsMedia(record, index, lead)}<div><time datetime="${esc(record.publishedAt)}">${date(record.publishedAt)}</time><h2><a href="${recordPath(record)}">${esc(d.title)}</a></h2><p>${esc(d.summary)}</p>${more}</div></article>`;
}
function languageSwitch(links) {
  if (!links) return "";
  const option = (lang, label, name, fallback, home) => {
    const active = lang === tr("ru", "en");
    const title = active || links[lang] ? name : home;
    const attrs = `lang="${lang}" aria-label="${title}" title="${title}"`;
    return active
      ? `<span ${attrs} aria-current="true">${label}</span>`
      : `<a ${attrs} href="${esc(links[lang] || fallback)}">${label}</a>`;
  };
  return `<div class="language-switch" role="group" aria-label="${tr("Язык", "Language")}">${option("ru", "RU", "Русский", "/", "Главная на русском")}${option("en", "EN", "English", "/en/", "English homepage")}</div>`;
}

export function shell({
  title,
  description,
  body,
  path = "/",
  origin,
  settings = {},
  noindex = false,
  schema = null,
  imageAlt = title,
  largeImage = false,
  active = "",
  analytics = false,
}) {
  const lang = tr("ru", "en");
  const start = localPath("/");
  const canonical = origin + localPath(path);
  const links = analytics ? languageLinks() : null;
  const paired = !noindex && links?.paired !== false && links?.ru && links.en;
  const alternates = paired
    ? [["ru", links.ru], ["en", links.en], ["x-default", links.ru]]
        .map(([language, href]) => `<link rel="alternate" hreflang="${language}" href="${esc(origin + href)}">`).join("")
    : "";
  // Declare the navigation opt-in before the first paint, even on a cold CSS cache.
  const motion = path === "/" || /^\/news(?:[?]|$)/.test(path) || schema?.["@type"] === "NewsArticle"
    ? '<style>@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}</style><link rel="stylesheet" href="/news-motion.css"><script defer src="/news-motion.js"></script>'
    : "";
  const forumAssets = active === "/forum"
    ? '<link rel="stylesheet" href="/reader-forum.css"><script defer src="/reader-forum.js"></script>' : "";
  const readerAssets = analytics
    ? `<link rel="stylesheet" href="/reader-comments.css">${isEnglish() ? '<script defer src="/reader-en.js"></script>' : ""}<script defer src="/reader-comments.js"></script>` : "";
  const login = analytics
    ? `<button type="button" class="reader-login" data-reader-login hidden>${tr("Войти", "Sign in")}</button>` : "";
  const tracking = analytics ? editorialAnalyticsConfig() : null;
  const analyticsHead = tracking?.enabled ? `<script type="application/json" id="vyx-analytics-config">${JSON.stringify(tracking).replace(/</g,"\\u003c")}</script><script defer src="/ai-analytics.js"></script>` : "";
  const section = path.match(/^\/(news|reviews|guides|tools)\//)?.[1];
  const parent = section ? {"@type":"ListItem", position:2, name:labels[{news:'news',reviews:'review',guides:'guide',tools:'tool'}[section]], item:origin+localPath('/'+section)} : null;
  const breadcrumbs =
    path !== "/"
      ? [
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "VYX", item: isEnglish() ? origin + start : origin },
              ...(parent ? [parent] : []),
              {
                "@type": "ListItem",
                position: parent ? 3 : 2,
                name: schema?.name || title.replace(/ \| VYX$/, ''),
                item: canonical,
              },
            ],
          },
        ]
      : [];
  const organization = {"@type":"Organization", "@id":origin+"/#organization", name:"VYX", url:origin+localPath("/about"), logo:{"@type":"ImageObject",url:origin+"/assets/vyx-apple-touch-v1.png"}};
  const website = {"@type":"WebSite", "@id":origin+start+"#website", name:"VYX", url:origin+start, inLanguage:lang, description:settings.seoDescription || settings.summary || description, publisher:{"@id":organization["@id"]}};
  const pageSchema = schema?.["@type"] === "WebSite" ? {"@type":"WebPage", name:title, description, url:canonical} : schema || {"@type":"WebPage",name:title,description,url:canonical};
  const structured = {
    "@context": "https://schema.org",
    "@graph": [{...pageSchema,url:canonical,"@id":canonical+"#webpage",inLanguage:lang,isPartOf:{"@id":website["@id"]}}, organization, website, ...breadcrumbs],
  };
  const image = schema?.image || origin + "/assets/vyx-apple-touch-v1.png";
  const robots = noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';
  const social = `<meta property="og:locale" content="${tr('ru_RU', 'en_US')}">${paired ? `<meta property="og:locale:alternate" content="${tr('en_US', 'ru_RU')}">` : ""}
    <meta property="og:image:alt" content="${esc(imageAlt)}"><meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">
    <meta name="twitter:image:alt" content="${esc(imageAlt)}">${["Article", "NewsArticle"].includes(schema?.["@type"]) ? `<meta property="article:published_time" content="${esc(schema.datePublished)}"><meta property="article:modified_time" content="${esc(schema.dateModified)}">` : ""}`;
  const names = {
    "/news": labels.news, "/reviews": labels.review, "/guides": labels.guide, "/tools": labels.tool,
    "/api-access": tr("API-доступ", "API access"), "/forum": tr("Форум", "Forum"),
    "/search": tr("Поиск", "Search"), "/about": tr("О VYX", "About VYX"),
    "/disclosure": tr("Партнёрские ссылки", "Affiliate links"), "/privacy": tr("Конфиденциальность", "Privacy"),
    "/terms": tr("Условия использования", "Terms of use"), "/feed.xml": tr("Подписка по RSS", "RSS feed"),
  };
  const navigation = settings.menu
    ? settings.menu.split("\n").map((line) => {
        const [label, href] = line.split("|").map(value => value.trim());
        // The CMS can customize the order and names of links. If a custom
        // Russian label is still untranslated, use the standard English name.
        return [href, isEnglish() && /[а-яё]/iu.test(label) ? names[href] : label];
      })
    : ["/news", "/reviews", "/guides", "/tools"].map(href => [href, names[href]]);
  for (const href of ["/api-access", "/forum"]) {
    if (!navigation.some(([url]) => url === href)) navigation.push([href, names[href]]);
  }
  const footerLink = href => `<a href="${esc(localPath(href))}">${names[href]}</a>`;
  return `<!doctype html><html lang="${lang}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
    <title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="theme-color" content="#0a0a0f">
    <meta name="robots" content="${robots}"><link rel="canonical" href="${esc(canonical)}">${alternates}
    <meta property="og:type" content="${["Article", "NewsArticle"].includes(schema?.["@type"]) ? "article" : "website"}">
    <meta property="og:site_name" content="VYX"><meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}">
    <meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="${largeImage ? 'summary_large_image' : 'summary'}">${social}
    <link rel="icon" href="/ai-mark.svg"><link rel="manifest" href="${tr('/app.webmanifest', '/app-en.webmanifest')}">
    <link rel="alternate" type="application/rss+xml" title="${tr('VYX — публикации', 'VYX articles')}" href="${localPath('/feed.xml')}">
    <link rel="stylesheet" href="/ai-platform.css">${motion}<script defer src="/ai-platform.js"></script>${analyticsHead}${readerAssets}${forumAssets}
    ${links ? '<link rel="stylesheet" href="/language.css">' : ""}
    <script type="application/ld+json">${JSON.stringify(structured).replace(/</g, "\\u003c")}</script></head>
  <body><a class="skip-link" href="#content">${tr("К содержанию", "Skip to content")}</a>
  <header class="site-header">
    <a class="brand" href="${start}" aria-label="${tr('VYX — главная', 'VYX home')}">${logo}</a>
    <nav id="site-navigation" aria-label="${tr('Главная навигация', 'Main navigation')}">${navigation.map(([href, text]) => `<a href="${esc(localPath(href))}" ${active === href ? 'aria-current="page"' : ""}>${esc(text)}</a>`).join("")}</nav>
    <div class="header-actions">
      <a class="search-link" href="${localPath('/search')}" aria-label="${names['/search']}">⌕<span>${names['/search']}</span></a>
      ${languageSwitch(links)}
      <button type="button" class="icon-button" data-theme aria-label="${tr('Переключить тему', 'Switch theme')}">◐</button>${login}
      <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-navigation">${tr("Меню", "Menu")}</button>
    </div>
  </header>
  <main id="content">${body}</main>
  <footer class="site-footer">
    <div><a class="brand" href="${start}">${logo}</a><p>Discover. Learn. Build.</p>
    <p class="muted">${tr("Практический взгляд на искусственный интеллект.", "A practical guide to artificial intelligence.")}</p></div>
    <div><h2>${tr("Исследовать", "Explore")}</h2>${["/reviews", "/guides", "/tools", "/news", "/api-access", "/forum", "/feed.xml"].map(footerLink).join("")}</div>
    <div><h2>${tr("Платформа", "Platform")}</h2>${["/about", "/disclosure", "/privacy", "/terms"].map(footerLink).join("")}
    ${tracking?.enabled ? `<button class="text-link" type="button" data-analytics-settings>${tr("Настройки аналитики", "Analytics settings")}</button>` : ""}
    ${settings.email ? `<a href="mailto:${esc(settings.email)}">${tr("Связаться с редакцией", "Contact the editors")}</a>` : ""}
    ${settings.socialURL ? `<a href="${esc(settings.socialURL)}" rel="noopener noreferrer">${tr("Социальный канал", "Follow us")}</a>` : ""}</div>
    <div class="footer-bottom"><span>© ${new Date().getFullYear()} VYX</span><span>${tr("Инструменты. Знания. Возможности.", "Tools. Knowledge. Possibilities.")}</span></div>
  </footer><p class="toast" role="status" aria-live="polite" hidden></p></body></html>`;
}
export function partnerCard(record, source) {
  const d = record.data;
  if (!d.active || (!d.referralURL && !d.officialURL)) return "";
  return `<aside class="partner-card"><div>${d.logo ? picture(d.logo, "", "40px").replace("<img", '<img width="40" height="40"') : ""}
    <p class="eyebrow">${d.referralURL ? tr("Партнёрская ссылка", "Affiliate link") : tr("Официальный сайт", "Official website")}</p><h3>${esc(d.title)}</h3><p>${esc(d.offer || d.summary)}</p>
    ${d.promo ? `<p>${tr("Промокод", "Promo code")} <code>${esc(d.promo)}</code></p>` : ""}
    ${d.terms ? `<details><summary>${tr("Условия предложения", "Offer terms")}</summary><p>${esc(d.terms)}</p></details>` : ""}</div>
    <a class="button primary" href="/go/${record.id}?source=${esc(source || "")}" rel="${d.referralURL ? "sponsored " : ""}nofollow noopener">${tr("Перейти на сайт", "Visit site")}</a></aside>`;
}
export function home(records, settings = {}) {
  const articles = records.filter((r) => ["review", "guide"].includes(r.kind)),
    news = records.filter((r) => r.kind === "news")
      .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
      .slice(0, 6);
  const categories = records.filter(
    (r) =>
      r.kind === "category" &&
      records.some((a) => a.data.categories.includes(r.id)),
  );
  const section = (kind, title, desc) => {
    const selected = records.filter((r) => r.kind === kind).slice(0, 3);
    return `<section class="section"><div class="section-heading"><div>
      <p class="eyebrow">${kind === "review" ? tr("Взгляд редакции", "Reviews") : kind === "guide" ? tr("От идеи к результату", "Hands-on guides") : tr("Под вашу задачу", "AI tools")}</p>
      <h2>${title}</h2><p>${desc}</p></div>
      <a class="text-link" href="${localPath('/' + sections[kind])}">${kind === "tool" ? tr("Все AI-инструменты", "All AI tools") : kind === "review" ? tr("Все обзоры", "All reviews") : tr("Все гайды", "All guides")}</a></div>
      ${selected.length ? `<div class="cards">${selected.map((r) => card(r, records)).join("")}</div>` : `<div class="empty-state"><h3>${kind === "review" ? tr("Обзоры готовятся к публикации", "Reviews are coming soon") : kind === "guide" ? tr("Первые инструкции появятся здесь", "Guides are coming soon") : tr("Каталог готовится к открытию", "The directory is coming soon")}</h3><p>${tr("Редакция добавит материалы после проверки.", "Our editors will publish new articles after review.")}</p></div>`}</section>`;
  };
  return `<div class="page-container"><section class="home-news" aria-labelledby="home-news-title"><header class="page-heading">
      <p class="eyebrow">${tr("VYX · Новости AI", "VYX · AI news")}</p>
    <h1 id="home-news-title">${tr("Новости искусственного интеллекта", "Artificial intelligence news")}</h1>
    <p>${tr("Новые модели, обновления нейросетей и главное из мира AI.", "New models, product updates and the latest developments in AI.")}</p>
    <button type="button" class="news-emblem" disabled aria-label="${tr("Повернуть объёмный знак VYX", "Rotate the 3D VYX logo")}"><span aria-hidden="true">✳</span><canvas width="336" height="336" hidden aria-hidden="true"></canvas></button>
  </header>
    ${news.length ? `<div class="news-list">${news.map((r, i) => newsCard(r, i, i === 0)).join("")}</div><p class="news-more"><a class="text-link" href="${localPath('/news')}">${tr("Все новости →", "All news →")}</a></p>` : `
      <div class="empty-state"><h2>${tr("Скоро здесь появятся новости", "News is coming soon")}</h2><p>${tr("Свежие публикации будут появляться по мере выхода.", "New stories will appear here as we publish them.")}</p><a class="text-link" href="${localPath('/news')}">${tr("Открыть раздел новостей →", "Browse news →")}</a></div>`}</section>
    ${section("tool", tr("Найди свой инструмент", "Find an AI tool"), tr("Ассистенты, генерация, программирование и автоматизация.", "Explore AI assistants, content generators, coding tools and automation."))}
    ${section("review", tr("Разобраться перед выбором", "Compare your options"), tr("Возможности, ограничения и сценарии применения.", "Explore what each tool can do, where it falls short and when to use it."))}
    ${section("guide", tr("Меньше теории. Больше практики.", "Try it yourself"), tr("Пошаговые инструкции, которые можно повторить.", "Follow step-by-step guides for real projects."))}
    <section class="section categories-section"><div class="section-heading"><div>
      <p class="eyebrow">${tr("По направлениям", "Browse by topic")}</p><h2>${tr("Что хотите сделать?", "What would you like to do?")}</h2></div></div><div class="category-grid">${
    categories.length
      ? categories
          .sort((a, b) => a.data.order - b.data.order)
          .slice(0, 8)
          .map(
            (c) =>
              `<a href="${recordPath(c)}"><span>${esc(c.data.title)}</span><span aria-hidden="true">+</span></a>`,
          )
          .join("")
      : `<p class="muted">${tr("Направления появятся вместе с первыми публикациями.", "Topics will appear here with the first articles.")}</p>`
  }</div></section>${
    articles.some((r) => r.data.featured)
      ? `<section class="section"><div class="section-heading"><h2>${tr("Выбор редакции", "Editors’ picks")}</h2></div><div class="cards">${articles
          .filter((r) => r.data.featured)
          .slice(0, 3)
          .map((r) => card(r, records))
          .join("")}</div></section>`
      : ""
  }${
    articles.length
      ? `<section class="section"><div class="section-heading"><h2>${tr("Последние публикации", "Latest articles")}</h2></div><div class="latest-list">${articles
          .slice(0, 5)
          .map(
            (r) =>
              `<a href="${recordPath(r)}"><span class="eyebrow">${labels[r.kind]}</span><h3>${esc(r.data.title)}</h3><time>${date(r.publishedAt)}</time></a>`,
          )
          .join("")}</div></section>`
      : ""
  }
    <section class="subscribe section"><div>
      <p class="eyebrow">${tr("Оставайтесь в курсе", "Stay up to date")}</p>
    <h2>${tr("Новые идеи — в вашей ленте.", "Fresh ideas in your feed")}</h2><p>${tr("Читайте новости, обзоры и гайды VYX в удобном RSS-приложении.", "Read VYX news, reviews and guides in your favorite RSS app.")}</p></div>
    <a class="button secondary" href="${localPath('/feed.xml')}">${tr("Подписаться по RSS", "Subscribe via RSS")}</a></section></div>`;
}
export function listing(
  records,
  {
    kind,
    query = "",
    category = "",
    tag = "",
    sort = "new",
    page = 1,
    title,
    summary,
    fixedCategory = false,
  },
) {
  let results = records.filter((r) =>
    kind ? r.kind === kind : ["review", "guide", "news", "tool"].includes(r.kind),
  );
  if (query)
    results = results.filter((r) =>
      (r.data.title + " " + r.data.summary + " " + r.data.body)
        .toLocaleLowerCase(tr("ru", "en"))
        .includes(query.toLocaleLowerCase(tr("ru", "en"))),
    );
  if (category)
    results = results.filter((r) => r.data.categories.includes(category));
  if (tag) results = results.filter((r) => r.data.tags.includes(tag));
  if (sort === "title")
    results.sort((a, b) => a.data.title.localeCompare(b.data.title, tr("ru", "en")));
  const count = results.length,
    total = Math.max(1, Math.ceil(count / 12));
  const shown = results.slice((page - 1) * 12, page * 12);
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (category && !fixedCategory) params.set('category', category);
  if (tag) params.set('tag', tag);
  if (sort !== 'new') params.set('sort', sort);
  const pageURL = number => {
    const p = new URLSearchParams(params);
    if (number > 1) p.set('page', number);
    return p.size ? '?' + p : '?';
  };
  return {
    count,
    total,
    items: shown,
    offset: (page - 1) * 12,
    body: `<div class="page-container listing">
      <header class="page-heading"><p class="eyebrow">VYX / ${esc(title)}</p><h1>${esc(title)}</h1><p>${esc(summary)}</p></header>
      <form class="filter-bar" role="search">
        <label class="search-field"><span class="sr-only">${tr("Поиск по материалам", "Search articles")}</span><input type="search" name="q" value="${esc(query)}" placeholder="${tr("Поиск по названию или задаче", "Search by title or task")}" maxlength="120"></label>
        ${fixedCategory ? '' : `<label><span class="sr-only">${tr("Категория", "Category")}</span><select name="category"><option value="">${tr("Все категории", "All categories")}</option>${records
      .filter(
        (r) =>
          r.kind === "category" &&
          records.some((a) => a.data.categories.includes(r.id)),
      )
      .map(
        (c) =>
          `<option value="${c.id}" ${category === c.id ? "selected" : ""}>${esc(c.data.title)}</option>`,
      )
      .join(
        "",
      )}</select></label>`}
        <label><span class="sr-only">${tr("Сортировка", "Sort by")}</span><select name="sort"><option value="new">${tr("Сначала новые", "Newest first")}</option><option value="title" ${sort === "title" ? "selected" : ""}>${tr("По названию", "Title")}</option></select></label>
        ${tag ? `<input type="hidden" name="tag" value="${esc(tag)}">` : ""}<button class="button primary">${tr("Найти", "Search")}</button></form>
      <p class="muted" role="status">${count ? `${tr("Материалов найдено · ", "Results · ")}${count}` : tr("Пока нет опубликованных материалов", "No articles to show yet")}</p>
      ${shown.length ? `<div class="${kind === "news" ? "news-list" : "cards"}">
        ${shown.map((r, i) => kind === "news" ? newsCard(r, i, i === 0 && page === 1 && !query && !category && !tag) : card(r, records)).join("")}</div>` : `<div class="empty-state">
        <h2>${query || category ? tr("Ничего не найдено", "No results found") : kind === "news" ? tr("Скоро здесь появятся новости", "News is coming soon") : tr("Здесь появятся первые публикации", "Articles are coming soon")}</h2>
        <p>${query || category ? tr("Попробуйте другой запрос или сбросьте фильтры.", "Try a different search or clear the filters.") : kind === "news" ? tr("Новые публикации будут появляться по мере выхода.", "New stories will appear here as we publish them.") : tr("Материалы появятся после редакционной проверки.", "Articles will appear here once our editors have reviewed them.")}</p>
        ${query || category ? `<a class="text-link" href="?">${tr("Сбросить фильтры", "Clear filters")}</a>` : ""}</div>`}
      ${total > 1 ? `<nav class="pagination" aria-label="${tr("Страницы", "Pages")}">
        ${page > 1 ? `<a href="${esc(pageURL(page - 1))}">${tr("Назад", "Previous")}</a>` : ""}<span>${page} / ${total}</span>
        ${page < total ? `<a href="${esc(pageURL(page + 1))}">${tr("Далее", "Next")}</a>` : ""}</nav>` : ""}</div>`,
  };
}
export function article(record, records, { discussion = false } = {}) {
  const jump = discussion
    ? `<a href="#comments" data-comment-link>${tr("Комментарии", "Comments")}</a><button type="button" class="rc-like" data-article-like aria-pressed="false" hidden></button>`
    : "";
  const comments = discussion
    ? `<div class="reader-end"><button type="button" class="rc-like" data-article-like data-like-footer aria-pressed="false" hidden></button></div>
       <section class="reader-comments" id="comments" data-discussion="${esc(record.id)}" aria-label="${tr("Комментарии", "Comments")}"><h2>${tr("Комментарии", "Comments")}</h2><noscript>${tr("Включите JavaScript для обсуждения.", "Enable JavaScript to join the discussion.")}</noscript></section>`
    : "";
  const d = record.data,
    partners = records.filter(
      (r) => r.kind === "partner" && d.partners.includes(r.id),
    );
  const rendered = markdown(d.body, {
    partnerLink: (slug) => {
      const p = partners.find(
        (r) =>
          r.slug === slug &&
          r.data.active &&
          (r.data.referralURL || r.data.officialURL),
      );
      return p ? { href: "/go/" + p.id + "?source=" + record.id } : null;
    },
    partner: (slug) => {
      const p = partners.find((r) => r.slug === slug);
      return p ? partnerCard(p, record.id) : "";
    },
  });
  const category = records.find((r) => r.id === d.categories[0]);
  const lines = (title, value) =>
    value
      ? `<section><h2>${title}</h2><ul>${value
          .split("\n")
          .filter(Boolean)
          .map((v) => `<li>${esc(v)}</li>`)
          .join("")}</ul></section>`
      : "";
  return `<div class="page-container article-page">
    <nav class="breadcrumbs" aria-label="${tr("Хлебные крошки", "Breadcrumbs")}"><a href="${localPath('/')}">VYX</a><span>/</span><a href="${localPath('/' + sections[record.kind])}">${labels[record.kind]}</a><span>/</span><span>${esc(d.title)}</span></nav>
    <header class="article-heading"><p class="eyebrow">${esc(category?.data.title || labels[record.kind])}${d.demo ? tr(" · Демонстрационный материал", " · Sample article") : ""}</p>
      <h1>${esc(d.title)}</h1><p class="lead">${esc(d.summary)}</p>
      <div class="article-meta"><span>${esc(d.author || tr("Редакция VYX", "VYX editorial team"))}</span>
        <span>${tr("Опубликовано", "Published")} ${date(record.publishedAt)}</span><span>${tr("Обновлено", "Updated")} ${date(record.updatedAt)}</span>
        ${d.difficulty ? `<span>${esc(d.difficulty)}</span>` : ""}${d.duration ? `<span>${esc(d.duration)}</span>` : ""}${jump}</div>
      ${d.cover ? `${picture(d.cover, d.coverAlt, "(max-width: 1100px) 100vw, 1050px", { priority: true, className: "article-cover", story: record })}` : ""}</header>
    <div class="article-layout">
      <aside class="toc">${rendered.toc.length ? `<details open><summary>${tr("В этом материале", "In this article")}</summary>
        <nav aria-label="${tr("Оглавление", "Table of contents")}">${rendered.toc.map((h) => `<a href="#${h.id}">${esc(h.title)}</a>`).join("")}</nav></details>` : ""}
        <button class="text-link" data-share>${tr("Поделиться", "Share")}</button><button class="text-link" data-save="${record.id}" aria-pressed="false">${tr("Сохранить", "Save")}</button></aside>
      <article class="article-content">
        ${d.requirements ? `<aside class="callout"><strong>${tr("Перед началом", "Before you start")}</strong><p>${esc(d.requirements)}</p></aside>` : ""}
        ${record.kind === "tool" ? `<dl class="tool-facts">${d.toolType ? `<div><dt>${tr("Тип", "Type")}</dt><dd>${esc(d.toolType)}</dd></div>` : ""}
          ${d.freePlan ? `<div><dt>${tr("Бесплатный тариф", "Free plan")}</dt><dd>${tr("Есть", "Yes")}</dd></div>` : ""}
          ${d.api ? `<div><dt>API</dt><dd>${tr("Есть", "Yes")}</dd></div>` : ""}
          ${d.price ? `<div><dt>${tr("Стоимость", "Pricing")}</dt><dd>${esc(d.price)}</dd></div>` : ""}</dl>` : ""}
        ${rendered.html}
        ${lines(tr("Основные возможности", "Key features"), d.features)}
        ${lines(tr("Сценарии применения", "Use cases"), d.useCases)}
        ${d.price && record.kind !== "tool" ? `<h2>${tr("Стоимость", "Pricing")}</h2><p>${esc(d.price)}</p>` : ""}
        ${lines(tr("Преимущества", "Pros"), d.pros)}
        ${lines(tr("Ограничения", "Limitations"), d.cons)}
        ${d.conclusion ? `<h2>${tr("Итог", "Verdict")}</h2><p>${esc(d.conclusion)}</p>` : ""}
        ${partners.map((p) => partnerCard(p, record.id)).join("")}
        ${d.officialURL ? `<p><a class="button secondary" href="${esc(d.officialURL)}" rel="noopener noreferrer">${record.kind === "news" ? tr("Источник", "Source") : tr("Официальный сайт", "Official website")}</a></p>` : ""}
        ${partners.some((p) => p.data.referralURL) ? `<p class="disclosure">${tr("Некоторые ссылки в материале — партнёрские. VYX может получить вознаграждение за переход или покупку.", "This article contains affiliate links. VYX may earn a commission if you follow a link or make a purchase.")} <a href="${localPath('/disclosure')}">${tr("Как это работает", "How it works")}</a></p>` : ""}
        <div class="article-tags">${records.filter(r => r.kind === "category" && d.categories.includes(r.id)).map(c => `<a href="${recordPath(c)}">${esc(c.data.title)}</a>`).join("")}${d.tags
    .map((id) => records.find((r) => r.id === id))
    .filter(Boolean)
    .map((t) => `<a href="${localPath('/search')}?tag=${esc(t.id)}">#${esc(t.data.title)}</a>`)
    .join("")}</div></article></div>${comments}${
    records.some((r) => d.related.includes(r.id) || d.tools.includes(r.id))
      ? `<section class="section"><h2>${tr("По теме", "Related articles")}</h2><div class="cards">${records
          .filter((r) => d.related.includes(r.id) || d.tools.includes(r.id))
          .filter((r) => sections[r.kind] && r.kind !== "category")
          .map((r) => card(r, records))
          .join("")}</div></section>`
      : ""
  }</div>`;
}
export const editorialLabels = labels;
