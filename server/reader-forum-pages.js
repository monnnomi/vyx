import { esc } from "./editorial-markdown.js";

const paths = {
  all: "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z",
  general: "M8 16H6l-3 3V5h15v3M10 10h11v11l-3-3h-8z",
  gpt: "M9 3h6l6 9-6 9H9l-6-9zM3 12l9-5 9 5-9 5zM9 3l3 4 3-4M9 21l3-4 3 4",
  claude: "M12 2v20M2 12h20M5 5l14 14M5 19 19 5M3 8l18 8M8 3l8 18M3 16l18-8M8 21l8-18",
  deepseek: "M2 11Q9 19 16 8l2-4 1 4 3 2-4 1q-2 10-12 6zM8 10l-2-4 6 2",
  gemini: "M12 2Q13 11 22 12 13 13 12 22 11 13 2 12 11 11 12 2Z",
  local: "M6 6h12v12H6zM10 10h4v4h-4zM10 3v3m4-3v3m-4 12v3m4-3v3M3 10h3m-3 4h3m12-4h3m-3 4h3",
  plus: "M5 12h14M12 5v14",
  reply: "M10 5 3 12l7 7v-4c5-1 8 0 11 4Q20 9 10 9z",
};
function icon(key) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
}

// Two translucent speech bubbles, drawn here to avoid an extra request.
const artwork = `<svg class="vf-art" viewBox="0 0 380 205" aria-hidden="true" fill="none">
  <defs>
    <linearGradient id="vf-back" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#f1deff"/><stop offset=".46" stop-color="#c493fa"/><stop offset="1" stop-color="#70378e"/></linearGradient>
    <linearGradient id="vf-front" x1="1" y1="0" x2=".2" y2="1"><stop stop-color="#f0f3ff"/><stop offset=".45" stop-color="#a7b3ff"/><stop offset="1" stop-color="#7054c5"/></linearGradient>
    <path id="vf-spark" d="M0 -16Q1 -1 16 0 1 1 0 16 -1 1 -16 0 -1 -1 0 -16Z"/>
  </defs>
  <g stroke="currentColor" stroke-width=".8" opacity=".36" transform="rotate(-17 190 104)">
    <ellipse cx="190" cy="104" rx="183" ry="56"/><ellipse cx="190" cy="104" rx="160" ry="70" stroke-dasharray="2 6"/>
  </g>
  <g transform="translate(66 52) rotate(-10)">
    <path d="M40 0h82a40 40 0 0 1 40 40v16a40 40 0 0 1-40 40H62l-29 21 3-21A40 40 0 0 1 0 56V40A40 40 0 0 1 40 0Z" fill="url(#vf-back)" stroke="#fbebff"/>
    <g stroke="#4b2578" stroke-linecap="round" stroke-width="7"><path d="M37 39h87M37 59h54"/></g>
  </g>
  <g transform="translate(189 67) rotate(9)">
    <path d="M40 0h60a40 40 0 0 1 40 40v4a40 40 0 0 1-32 39l3 19-28-18H40A40 40 0 0 1 0 44v-4A40 40 0 0 1 40 0Z" fill="url(#vf-front)" fill-opacity=".92" stroke="#f6f1ff"/>
    <g fill="#35296b"><circle cx="45" cy="43" r="6"/><circle cx="70" cy="43" r="6"/><circle cx="95" cy="43" r="6"/></g>
  </g>
  <g fill="currentColor"><use href="#vf-spark" x="263" y="38"/><use href="#vf-spark" transform="translate(51 136) scale(.7)"/><circle cx="334" cy="61" r="3"/><circle cx="58" cy="72" r="2.5"/></g>
</svg>`;

const formatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Yekaterinburg",
});
const plural = new Intl.PluralRules("ru-RU");
const number = n => Number(n).toLocaleString("ru-RU");
const replies = n => number(n) + " " + ({ one: "ответ", few: "ответа" }[plural.select(n)] || "ответов");
const time = value => `<time datetime="${esc(value)}" title="Екатеринбург, UTC+5">${formatter.format(new Date(value))}</time>`;
const boardPath = slug => slug ? "/forum/" + encodeURIComponent(slug) : "/forum";
const topicPath = id => "/forum/t/" + Number(id);

function branches({ boards, board }) {
  const total = boards.reduce((sum, item) => sum + item.count, 0);
  const links = [{ slug: null, name: "Главная", count: total }, ...boards];
  return `<nav class="vf-boards" aria-label="Ветки форума">${links.map(({ slug, name, count }) =>
    `<a href="${boardPath(slug)}"${slug === board ? ' aria-current="true"' : ""} data-board="${esc(slug || "all")}">${icon(slug || "all")}<span>${esc(name)}</span><span class="vf-num">${number(count)}</span></a>`
  ).join("")}</nav>`;
}

function pagination({ page, pages, board, topic }) {
  if (pages <= 1) return "";
  const path = topic ? topicPath(topic.id) : boardPath(board);
  const url = n => path + (n > 1 ? "?page=" + n : "") + (topic ? "#replies" : "#forum-topics");
  return `<nav class="vf-pages" aria-label="Страницы">
    ${page > 1 ? `<a href="${url(page - 1)}" rel="prev">← Назад</a>` : "<span></span>"}
    <span>${number(page)} из ${number(pages)}</span>
    ${page < pages ? `<a href="${url(page + 1)}" rel="next">Далее →</a>` : ""}
  </nav>`;
}

function composer({ topic, board, boards }) {
  const options = boards.map(b => `<option value="${esc(b.slug)}"${board === b.slug ? " selected" : ""}>${esc(b.name)}</option>`).join("");
  return `<dialog class="vf-dialog" aria-labelledby="vf-compose-title" data-compose>
    <form method="post">
      <button type="button" class="vf-close" aria-label="Закрыть" data-close>×</button>
      <h2 id="vf-compose-title">${topic ? "Ответить в теме" : "Новая тема"}</h2>
      <p class="vf-small">Вы пишете как <strong data-writer></strong></p>
      ${topic ? "" : `<label>Ветка<select name="board" required>${options}</select></label>
        <label>Заголовок<input autofocus name="title" minlength="4" maxlength="140" placeholder="Что хотите обсудить?" required></label>`}
      <label>${topic ? "Ваш ответ" : "Сообщение"}<textarea name="text" ${topic ? "autofocus" : ""} required maxlength="4000" rows="6" placeholder="${topic ? "Поделитесь опытом или задайте вопрос…" : "Опишите задачу и то, что уже пробовали…"}"></textarea></label>
      <div class="vf-note"><span>Без ссылок и рекламы</span><span data-length>0 / 4000</span></div>
      <p role="alert"></p>
      <button class="button primary" type="submit">${topic ? "Отправить ответ" : "Опубликовать тему"}</button>
    </form>
  </dialog>
  <dialog class="vf-dialog vf-confirm" aria-labelledby="vf-confirm-title" data-confirm>
    <form method="post">
      <h2 id="vf-confirm-title"></h2><p data-reason></p><p role="alert"></p>
      <div class="vf-choices"><button type="button" class="button secondary" autofocus data-close>Отмена</button><button type="submit" class="button primary"></button></div>
    </form>
  </dialog>`;
}

function invite(topic) {
  return `<button type="button" class="button primary vf-start" data-open hidden>${icon(topic ? "reply" : "plus")}${topic ? "Ответить" : "Новая тема"}</button>`;
}
const access = `<p class="vf-access" data-access hidden>Читать можно всем. Чтобы писать, <button type="button" data-sign-in>войдите</button> или <button type="button" data-register>зарегистрируйтесь</button>.</p>
  <p role="alert" data-status></p>
  <noscript>Включите JavaScript для входа и публикации сообщений.</noscript>`;

function topicList(model) {
  const names = new Map(model.boards.map(b => [b.slug, b.name]));
  const rows = model.topics.map(item =>
    `<li><a href="${topicPath(item.id)}" class="vf-topic-link">
       <div class="vf-meta"><span class="vf-tag">${esc(names.get(item.board))}</span><span>${esc(item.author)}</span>${time(item.createdAt)}</div>
       <h3>${esc(item.title)}</h3>
       <p>${esc(item.text.slice(0, 320))}</p>
       <div class="vf-latest"><span>${icon("general")}${replies(item.replyCount)}</span>${item.replyCount ? `<span>Последний ответ · ${esc(item.lastAuthor)} ${time(item.updatedAt)}</span>` : ""}</div>
    </a></li>`
  ).join("");
  return `<section class="vf-panel" id="forum-topics">
    <div class="vf-toolbar"><h2>Актуальные темы <span>${number(model.total)}</span></h2>${invite(false)}</div>
    ${access}
    ${rows ? `<ul class="vf-topics">${rows}</ul>` :
      `<div class="vf-empty">${icon("general")}<h3>Здесь пока нет тем</h3><p>${model.board ? "Задайте первый вопрос в этой ветке или поделитесь тем, что у вас получилось." : "Выберите ветку и начните обсуждение. В новой теме можно задать вопрос или показать свой способ решения задачи."}</p></div>`}
    ${pagination(model)}
  </section>`;
}

function post(item) {
  return `<article class="vf-post" id="post-${Number(item.id)}" data-post="${Number(item.id)}" data-author="${esc(item.author)}">
    <header class="vf-meta"><span class="vf-avatar" aria-hidden="true">${esc(item.author.slice(0, 1).toUpperCase())}</span>
      <strong>${esc(item.author)}</strong>${time(item.createdAt)}</header>
    <p class="vf-text">${esc(item.text)}</p>
    <footer><button type="button" data-post-action hidden></button><span role="status"></span></footer>
  </article>`;
}

function discussion(model, branch) {
  const { topic, total } = model;
  return `<div class="vf-panel">
    <nav class="vf-crumbs" aria-label="Хлебные крошки"><a href="/forum">Форум</a> / <a href="${boardPath(branch.slug)}">${esc(branch.name)}</a></nav>
    <h1>${esc(topic.title)}</h1>
    ${post(topic)}
    <div class="vf-toolbar" id="replies"><h2>Ответы <span>${number(total)}</span></h2>${invite(true)}</div>
    ${access}
    ${total ? model.replies.map(r => post(r)).join("") : '<p class="vf-no-replies">Пока нет ответов. Вы можете ответить первым.</p>'}
    ${pagination(model)}
    ${total ? invite(true) : ""}
  </div>`;
}

export function forumPage(model) {
  const branch = model.boards.find(b => b.slug === model.board);
  const intro = model.topic ? "" : `<header class="vf-hero">
    <div>${branch ? '<a href="/forum" class="vf-home">← Главная форума</a>' : '<p class="eyebrow">Сообщество</p>'}
      <h1>${branch ? esc(branch.name) : "Форум VYX"}</h1>
      <p>${branch ? esc(branch.description) : "Обсуждаем нейросети, сравниваем модели и делимся решениями для реальных задач."}</p>
    </div>${artwork}
  </header>`;
  return `<div class="page-container vf" data-forum data-topic="${esc(model.topic?.id)}">
    ${intro}
    <div class="vf-grid">${branches(model)}${model.topic ? discussion(model, branch) : topicList(model)}</div>
    ${composer(model)}
  </div>`;
}
