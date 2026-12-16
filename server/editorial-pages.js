import {editorialAnalyticsConfig} from './editorial-analytics.js';
import { esc, markdown } from "./editorial-markdown.js";
import { sections } from "./editorial-store.js";
import { responsiveImage } from "./editorial-images.js";

// <img> for an editorial upload: a smaller WebP copy per screen width (see editorial-images.js).
function picture(src, alt, sizes, { priority = false, className = "", story = null } = {}) {
  const i = responsiveImage(src, sizes);
  return `<img${className ? ` class="${className}"` : ""} src="${esc(i.src)}"${i.srcset ? ` srcset="${esc(i.srcset)}" sizes="${esc(i.sizes)}"` : ""} alt="${esc(alt)}"${storyTransition(story)} ${priority ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}
const labels = {
  review: "Обзоры",
  news: "Новости",
  guide: "Гайды",
  tool: "AI-инструменты",
  category: "Категории",
  partner: "Партнёрская программа",
};
export const recordPath = (r) => "/" + sections[r.kind] + "/" + r.slug;
const date = (value) =>
  value
    ? new Date(value).toLocaleDateString("ru-RU", {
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
  return `<article class="content-card ${record.kind === "tool" ? "tool-card" : ""}"><a class="card-cover ${image ? "has-image" : ""}${logoTile ? " has-logo" : ""}" href="${recordPath(record)}" aria-label="${esc(d.title)}">${image ? picture(image, d.coverAlt, logoTile ? "68px" : "(max-width: 480px) 100vw, (max-width: 768px) 50vw, (max-width: 1400px) 33vw, 430px") : `<span class="cover-symbol" aria-hidden="true">${record.kind === "tool" ? "◈" : record.kind === "guide" ? "⌘" : "✳"}</span><span class="cover-category">${esc(category?.data.title || labels[record.kind])}</span>`}</a><div class="card-body"><p class="eyebrow">${esc(category?.data.title || labels[record.kind])}${d.demo ? " · Пример" : ""}</p><h3><a href="${recordPath(record)}">${esc(d.title)}</a></h3><p>${esc(d.summary)}</p><div class="card-meta">${record.kind === "guide" ? esc([d.difficulty, d.duration].filter(Boolean).join(" · ")) : record.kind === "tool" ? esc(d.toolType || "AI-инструмент") : date(record.publishedAt)}<span>${record.kind === "tool" ? "Подробнее" : "Читать"}</span></div></div></article>`;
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
  const scene = /бесшовн[а-яё]* текстур/iu.test(d.title) ? "silk" : "light";
  return `<div class="lead-visual" data-scene="${scene}">${link}
    <button type="button" class="lead-replay" hidden aria-label="Повторить анимацию обложки">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.8 7M3 4v7h7"/></svg>
    </button></div>`;
}

function newsCard(record, index, lead = false) {
  const d = record.data;
  const more = lead ? `<a class="lead-read" href="${recordPath(record)}" aria-label="Читать новость «${esc(d.title)}»">Читать новость <span aria-hidden="true">→</span></a>` : "";
  return `<article class="news-card${d.cover ? " has-cover" : ""}${lead ? " news-lead" : ""}">${newsMedia(record, index, lead)}<div><time datetime="${esc(record.publishedAt)}">${date(record.publishedAt)}</time><h2><a href="${recordPath(record)}">${esc(d.title)}</a></h2><p>${esc(d.summary)}</p>${more}</div></article>`;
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
  const canonical = origin + path;
  // Declare the navigation opt-in before the first paint, even on a cold CSS cache.
  const motion = path === "/" || /^\/news(?:[?]|$)/.test(path) || schema?.["@type"] === "NewsArticle"
    ? '<style>@media (prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}</style><link rel="stylesheet" href="/news-motion.css"><script defer src="/news-motion.js"></script>'
    : "";
  const forumAssets = active === "/forum"
    ? '<link rel="stylesheet" href="/reader-forum.css"><script defer src="/reader-forum.js"></script>' : "";
  const readerAssets = analytics
    ? '<link rel="stylesheet" href="/reader-comments.css"><script defer src="/reader-comments.js"></script>' : "";
  const login = analytics
    ? '<button type="button" class="reader-login" data-reader-login hidden>Войти</button>' : "";
  const tracking = analytics ? editorialAnalyticsConfig() : null;
  const analyticsHead = tracking?.enabled ? `<script type="application/json" id="vyx-analytics-config">${JSON.stringify(tracking).replace(/</g,"\\u003c")}</script><script defer src="/ai-analytics.js"></script>` : "";
  const section = path.match(/^\/(news|reviews|guides|tools)\//)?.[1];
  const parent = section ? {"@type":"ListItem", position:2, name:labels[{news:'news',reviews:'review',guides:'guide',tools:'tool'}[section]], item:origin+'/'+section} : null;
  const breadcrumbs =
    path !== "/"
      ? [
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "VYX", item: origin },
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
  const organization = {"@type":"Organization", "@id":origin+"/#organization", name:"VYX", url:origin+"/about", logo:{"@type":"ImageObject",url:origin+"/assets/vyx-apple-touch-v1.png"}};
  const website = {"@type":"WebSite", "@id":origin+"/#website", name:"VYX", url:origin+"/", inLanguage:"ru", description:settings.seoDescription || settings.summary || description, publisher:{"@id":organization["@id"]}};
  const pageSchema = schema?.["@type"] === "WebSite" ? {"@type":"WebPage", name:title, description, url:canonical} : schema || {"@type":"WebPage",name:title,description,url:canonical};
  const structured = {
    "@context": "https://schema.org",
    "@graph": [{...pageSchema,"@id":canonical+"#webpage",inLanguage:"ru",isPartOf:{"@id":website["@id"]}}, organization, website, ...breadcrumbs],
  };
  const image = schema?.image || origin + "/assets/vyx-apple-touch-v1.png";
  const robots = noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1';
  const social = `<meta property="og:locale" content="ru_RU"><meta property="og:image:alt" content="${esc(imageAlt)}"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}"><meta name="twitter:image:alt" content="${esc(imageAlt)}">${["Article", "NewsArticle"].includes(schema?.["@type"]) ? `<meta property="article:published_time" content="${esc(schema.datePublished)}"><meta property="article:modified_time" content="${esc(schema.dateModified)}">` : ""}`;
  const navigation = settings.menu
    ? settings.menu.split("\n").map((line) => {
        const [label, href] = line.split("|");
        return [href.trim(), label.trim()];
      })
    : [
        ["/news", "Новости"],
        ["/reviews", "Обзоры"],
        ["/guides", "Гайды"],
        ["/tools", "AI-инструменты"],
      ];
  if (!navigation.some(([href]) => href === "/api-access")) navigation.push(["/api-access", "API-доступ"]);
  if (!navigation.some(([href]) => href === "/forum")) navigation.push(["/forum", "Форум"]);
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta name="theme-color" content="#0a0a0f"><meta name="robots" content="${robots}"><link rel="canonical" href="${esc(canonical)}"><meta property="og:type" content="${["Article", "NewsArticle"].includes(schema?.["@type"]) ? "article" : "website"}"><meta property="og:site_name" content="VYX"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="${largeImage ? 'summary_large_image' : 'summary'}">${social}<link rel="icon" href="/ai-mark.svg"><link rel="manifest" href="/app.webmanifest"><link rel="alternate" type="application/rss+xml" title="VYX — публикации" href="/feed.xml"><link rel="stylesheet" href="/ai-platform.css">${motion}<script defer src="/ai-platform.js"></script>${analyticsHead}${readerAssets}${forumAssets}<script type="application/ld+json">${JSON.stringify(structured).replace(/</g, "\\u003c")}</script></head><body><a class="skip-link" href="#content">К содержанию</a><header class="site-header"><a class="brand" href="/" aria-label="VYX — главная">${logo}</a><nav id="site-navigation" aria-label="Главная навигация">${navigation.map(([href, text]) => `<a href="${href}" ${active === href ? 'aria-current="page"' : ""}>${esc(text)}</a>`).join("")}</nav><div class="header-actions"><a class="search-link" href="/search" aria-label="Поиск">⌕<span>Поиск</span></a><button type="button" class="icon-button" data-theme aria-label="Переключить тему">◐</button>${login}<button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-navigation">Меню</button></div></header><main id="content">${body}</main><footer class="site-footer"><div><a class="brand" href="/">${logo}</a><p>Discover. Learn. Build.</p><p class="muted">Практический взгляд на искусственный интеллект.</p></div><div><h2>Исследовать</h2><a href="/reviews">Обзоры</a><a href="/guides">Гайды</a><a href="/tools">AI-инструменты</a><a href="/news">Новости</a><a href="/api-access">API-доступ</a><a href="/forum">Форум</a><a href="/feed.xml">Подписка по RSS</a></div><div><h2>Платформа</h2><a href="/about">О VYX</a><a href="/disclosure">Партнёрские ссылки</a><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия использования</a>${tracking?.enabled ? '<button class="text-link" type="button" data-analytics-settings>Настройки аналитики</button>' : ""}${settings.email ? `<a href="mailto:${esc(settings.email)}">Связаться с редакцией</a>` : ""}${settings.socialURL ? `<a href="${esc(settings.socialURL)}" rel="noopener noreferrer">Социальный канал</a>` : ""}</div><div class="footer-bottom"><span>© ${new Date().getFullYear()} VYX</span><span>Инструменты. Знания. Возможности.</span></div></footer><p class="toast" role="status" aria-live="polite" hidden></p></body></html>`;
}
export function partnerCard(record, source) {
  const d = record.data;
  if (!d.active || (!d.referralURL && !d.officialURL)) return "";
  return `<aside class="partner-card"><div>${d.logo ? picture(d.logo, "", "40px").replace("<img", '<img width="40" height="40"') : ""}<p class="eyebrow">${d.referralURL ? "Партнёрская ссылка" : "Официальный сайт"}</p><h3>${esc(d.title)}</h3><p>${esc(d.offer || d.summary)}</p>${d.promo ? `<p>Промокод <code>${esc(d.promo)}</code></p>` : ""}${d.terms ? `<details><summary>Условия предложения</summary><p>${esc(d.terms)}</p></details>` : ""}</div><a class="button primary" href="/go/${record.id}?source=${esc(source || "")}" rel="${d.referralURL ? "sponsored " : ""}nofollow noopener">Перейти на сайт</a></aside>`;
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
    return `<section class="section"><div class="section-heading"><div><p class="eyebrow">${kind === "review" ? "Взгляд редакции" : kind === "guide" ? "От идеи к результату" : "Под вашу задачу"}</p><h2>${title}</h2><p>${desc}</p></div><a class="text-link" href="/${sections[kind]}">${kind === "tool" ? "Все AI-инструменты" : kind === "review" ? "Все обзоры" : "Все гайды"}</a></div>${selected.length ? `<div class="cards">${selected.map((r) => card(r, records)).join("")}</div>` : `<div class="empty-state"><h3>${kind === "review" ? "Обзоры готовятся к публикации" : kind === "guide" ? "Первые инструкции появятся здесь" : "Каталог готовится к открытию"}</h3><p>Редакция добавит материалы после проверки.</p></div>`}</section>`;
  };
  return `<div class="page-container"><section class="home-news" aria-labelledby="home-news-title"><header class="page-heading"><p class="eyebrow">VYX · Новости AI</p><h1 id="home-news-title">Новости искусственного интеллекта</h1><p>Новые модели, обновления нейросетей и главное из мира AI.</p>
    <button type="button" class="news-emblem" disabled aria-label="Повернуть объёмный знак VYX"><span aria-hidden="true">✳</span><canvas width="336" height="336" hidden aria-hidden="true"></canvas></button>
  </header>${news.length ? `<div class="news-list">${news.map((r, i) => newsCard(r, i, i === 0)).join("")}</div><p class="news-more"><a class="text-link" href="/news">Все новости →</a></p>` : `<div class="empty-state"><h2>Скоро здесь появятся новости</h2><p>Свежие публикации будут появляться по мере выхода.</p><a class="text-link" href="/news">Открыть раздел новостей →</a></div>`}</section>${section("tool", "Найди свой инструмент", "Ассистенты, генерация, программирование и автоматизация.")}${section("review", "Разобраться перед выбором", "Возможности, ограничения и сценарии применения.")}${section("guide", "Меньше теории. Больше практики.", "Пошаговые инструкции, которые можно повторить.")}<section class="section categories-section"><div class="section-heading"><div><p class="eyebrow">По направлениям</p><h2>Что хотите сделать?</h2></div></div><div class="category-grid">${
    categories.length
      ? categories
          .sort((a, b) => a.data.order - b.data.order)
          .slice(0, 8)
          .map(
            (c) =>
              `<a href="/categories/${c.slug}"><span>${esc(c.data.title)}</span><span aria-hidden="true">+</span></a>`,
          )
          .join("")
      : '<p class="muted">Направления появятся вместе с первыми публикациями.</p>'
  }</div></section>${
    articles.some((r) => r.data.featured)
      ? `<section class="section"><div class="section-heading"><h2>Выбор редакции</h2></div><div class="cards">${articles
          .filter((r) => r.data.featured)
          .slice(0, 3)
          .map((r) => card(r, records))
          .join("")}</div></section>`
      : ""
  }${
    articles.length
      ? `<section class="section"><div class="section-heading"><h2>Последние публикации</h2></div><div class="latest-list">${articles
          .slice(0, 5)
          .map(
            (r) =>
              `<a href="${recordPath(r)}"><span class="eyebrow">${labels[r.kind]}</span><h3>${esc(r.data.title)}</h3><time>${date(r.publishedAt)}</time></a>`,
          )
          .join("")}</div></section>`
      : ""
  }<section class="subscribe section"><div><p class="eyebrow">Оставайтесь в курсе</p><h2>Новые идеи — в вашей ленте.</h2><p>Читайте новости, обзоры и гайды VYX в удобном RSS-приложении.</p></div><a class="button secondary" href="/feed.xml">Подписаться по RSS</a></section></div>`;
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
        .toLocaleLowerCase("ru")
        .includes(query.toLocaleLowerCase("ru")),
    );
  if (category)
    results = results.filter((r) => r.data.categories.includes(category));
  if (tag) results = results.filter((r) => r.data.tags.includes(tag));
  if (sort === "title")
    results.sort((a, b) => a.data.title.localeCompare(b.data.title, "ru"));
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
    body: `<div class="page-container listing"><header class="page-heading"><p class="eyebrow">VYX / ${esc(title)}</p><h1>${esc(title)}</h1><p>${esc(summary)}</p></header><form class="filter-bar" role="search"><label class="search-field"><span class="sr-only">Поиск по материалам</span><input type="search" name="q" value="${esc(query)}" placeholder="Поиск по названию или задаче" maxlength="120"></label>${fixedCategory ? '' : `<label><span class="sr-only">Категория</span><select name="category"><option value="">Все категории</option>${records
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
      )}</select></label>`}<label><span class="sr-only">Сортировка</span><select name="sort"><option value="new">Сначала новые</option><option value="title" ${sort === "title" ? "selected" : ""}>По названию</option></select></label>${tag ? `<input type="hidden" name="tag" value="${esc(tag)}">` : ""}<button class="button primary">Найти</button></form><p class="muted" role="status">${count ? `Материалов найдено · ${count}` : "Пока нет опубликованных материалов"}</p>${shown.length ? `<div class="${kind === "news" ? "news-list" : "cards"}">${shown.map((r, i) => kind === "news" ? newsCard(r, i, i === 0 && page === 1 && !query && !category && !tag) : card(r, records)).join("")}</div>` : `<div class="empty-state"><h2>${query || category ? "Ничего не найдено" : kind === "news" ? "Скоро здесь появятся новости" : "Здесь появятся первые публикации"}</h2><p>${query || category ? "Попробуйте другой запрос или сбросьте фильтры." : kind === "news" ? "Новые публикации будут появляться по мере выхода." : "Материалы появятся после редакционной проверки."}</p>${query || category ? '<a class="text-link" href="?">Сбросить фильтры</a>' : ""}</div>`}${total > 1 ? `<nav class="pagination" aria-label="Страницы">${page > 1 ? `<a href="${esc(pageURL(page - 1))}">Назад</a>` : ""}<span>${page} / ${total}</span>${page < total ? `<a href="${esc(pageURL(page + 1))}">Далее</a>` : ""}</nav>` : ""}</div>`,
  };
}
export function article(record, records, { discussion = false } = {}) {
  const jump = discussion
    ? '<a href="#comments" data-comment-link>Комментарии</a><button type="button" class="rc-like" data-article-like aria-pressed="false" hidden></button>'
    : "";
  const comments = discussion
    ? `<div class="reader-end"><button type="button" class="rc-like" data-article-like data-like-footer aria-pressed="false" hidden></button></div>
       <section class="reader-comments" id="comments" data-discussion="${esc(record.id)}" aria-label="Комментарии"><h2>Комментарии</h2><noscript>Включите JavaScript для обсуждения.</noscript></section>`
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
  return `<div class="page-container article-page"><nav class="breadcrumbs" aria-label="Хлебные крошки"><a href="/">VYX</a><span>/</span><a href="/${sections[record.kind]}">${labels[record.kind]}</a><span>/</span><span>${esc(d.title)}</span></nav><header class="article-heading"><p class="eyebrow">${esc(category?.data.title || labels[record.kind])}${d.demo ? " · Демонстрационный материал" : ""}</p><h1>${esc(d.title)}</h1><p class="lead">${esc(d.summary)}</p><div class="article-meta"><span>${esc(d.author || "Редакция VYX")}</span><span>Опубликовано ${date(record.publishedAt)}</span><span>Обновлено ${date(record.updatedAt)}</span>${d.difficulty ? `<span>${esc(d.difficulty)}</span>` : ""}${d.duration ? `<span>${esc(d.duration)}</span>` : ""}${jump}</div>${d.cover ? `${picture(d.cover, d.coverAlt, "(max-width: 1100px) 100vw, 1050px", { priority: true, className: "article-cover", story: record })}` : ""}</header><div class="article-layout"><aside class="toc">${rendered.toc.length ? `<details open><summary>В этом материале</summary><nav aria-label="Оглавление">${rendered.toc.map((h) => `<a href="#${h.id}">${esc(h.title)}</a>`).join("")}</nav></details>` : ""}<button class="text-link" data-share>Поделиться</button><button class="text-link" data-save="${record.id}" aria-pressed="false">Сохранить</button></aside><article class="article-content">${d.requirements ? `<aside class="callout"><strong>Перед началом</strong><p>${esc(d.requirements)}</p></aside>` : ""}${record.kind === "tool" ? `<dl class="tool-facts">${d.toolType ? `<div><dt>Тип</dt><dd>${esc(d.toolType)}</dd></div>` : ""}${d.freePlan ? "<div><dt>Бесплатный тариф</dt><dd>Есть</dd></div>" : ""}${d.api ? "<div><dt>API</dt><dd>Есть</dd></div>" : ""}${d.price ? `<div><dt>Стоимость</dt><dd>${esc(d.price)}</dd></div>` : ""}</dl>` : ""}${rendered.html}${lines("Основные возможности", d.features)}${lines("Сценарии применения", d.useCases)}${d.price && record.kind !== "tool" ? `<h2>Стоимость</h2><p>${esc(d.price)}</p>` : ""}${lines("Преимущества", d.pros)}${lines("Ограничения", d.cons)}${d.conclusion ? `<h2>Итог</h2><p>${esc(d.conclusion)}</p>` : ""}${partners.map((p) => partnerCard(p, record.id)).join("")}${d.officialURL ? `<p><a class="button secondary" href="${esc(d.officialURL)}" rel="noopener noreferrer">${record.kind === "news" ? "Источник" : "Официальный сайт"}</a></p>` : ""}${partners.some((p) => p.data.referralURL) ? '<p class="disclosure">Некоторые ссылки в материале — партнёрские. VYX может получить вознаграждение за переход или покупку. <a href="/disclosure">Как это работает</a></p>' : ""}<div class="article-tags">${records.filter(r => r.kind === "category" && d.categories.includes(r.id)).map(c => `<a href="${recordPath(c)}">${esc(c.data.title)}</a>`).join("")}${d.tags
    .map((id) => records.find((r) => r.id === id))
    .filter(Boolean)
    .map((t) => `<a href="/search?tag=${t.id}">#${esc(t.data.title)}</a>`)
    .join("")}</div></article></div>${comments}${
    records.some((r) => d.related.includes(r.id) || d.tools.includes(r.id))
      ? `<section class="section"><h2>По теме</h2><div class="cards">${records
          .filter((r) => d.related.includes(r.id) || d.tools.includes(r.id))
          .filter((r) => sections[r.kind] && r.kind !== "category")
          .map((r) => card(r, records))
          .join("")}</div></section>`
      : ""
  }</div>`;
}
export const editorialLabels = labels;
