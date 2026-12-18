import { esc } from "./editorial-markdown.js";
import { isEnglish, localPath, tr } from "./editorial-language.js";

const englishBoards = {
  general: { name: "General", description: "Choosing AI tools, discussing the news and sharing experiences" },
  gpt: { description: "ChatGPT, Codex and the OpenAI API" },
  claude: { description: "Claude Code, Cowork and other Anthropic projects" },
  deepseek: { description: "DeepSeek models, reasoning and coding" },
  gemini: { description: "Gemini, AI Studio and other Google tools" },
  local: { name: "Local models", description: "Running models on your own hardware and improving performance" },
};

// SSR and page metadata use the same labels. Never rewrite a reader’s post.
export function localizeForum(model) {
  if (!isEnglish()) return model;
  return { ...model, boards: model.boards.map(b => ({ ...b, ...englishBoards[b.slug] })) };
}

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

const dateOptions = {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "Asia/Yekaterinburg",
};
const ruDate = new Intl.DateTimeFormat("ru-RU", dateOptions);
const enDate = new Intl.DateTimeFormat("en-US", dateOptions);
const plural = new Intl.PluralRules("ru-RU");
const number = n => Number(n).toLocaleString(tr("ru-RU", "en-US"));
const replies = n => number(n) + " " + tr({ one: "ответ", few: "ответа" }[plural.select(n)] || "ответов", n === 1 ? "reply" : "replies");
const time = value => `<time datetime="${esc(value)}" title="${tr("Екатеринбург", "Yekaterinburg")}, UTC+5">${(isEnglish() ? enDate : ruDate).format(new Date(value))}</time>`;
const boardPath = slug => localPath(slug ? "/forum/" + encodeURIComponent(slug) : "/forum");
const topicPath = id => localPath("/forum/t/" + Number(id));

function branches({ boards, board }) {
  const total = boards.reduce((sum, item) => sum + item.count, 0);
  const links = [{ slug: null, name: tr("Главная", "Home"), count: total }, ...boards];
  return `<nav class="vf-boards" aria-label="${tr("Ветки форума", "Forum boards")}">${links.map(({ slug, name, count }) =>
    `<a href="${boardPath(slug)}"${slug === board ? ' aria-current="true"' : ""} data-board="${esc(slug || "all")}">${icon(slug || "all")}<span>${esc(name)}</span><span class="vf-num">${number(count)}</span></a>`
  ).join("")}</nav>`;
}

function pagination({ page, pages, board, topic }) {
  if (pages <= 1) return "";
  const path = topic ? topicPath(topic.id) : boardPath(board);
  const url = n => path + (n > 1 ? "?page=" + n : "") + (topic ? "#replies" : "#forum-topics");
  return `<nav class="vf-pages" aria-label="${tr("Страницы", "Pages")}">
    ${page > 1 ? `<a href="${url(page - 1)}" rel="prev">← ${tr("Назад", "Previous")}</a>` : "<span></span>"}
    <span>${number(page)} ${tr("из", "of")} ${number(pages)}</span>
    ${page < pages ? `<a href="${url(page + 1)}" rel="next">${tr("Далее", "Next")} →</a>` : ""}
  </nav>`;
}

function composer({ topic, board, boards }) {
  const options = boards.map(b => `<option value="${esc(b.slug)}"${board === b.slug ? " selected" : ""}>${esc(b.name)}</option>`).join("");
  return `<dialog class="vf-dialog" aria-labelledby="vf-compose-title" data-compose>
    <form method="post">
      <button type="button" class="vf-close" aria-label="${tr("Закрыть", "Close")}" data-close>×</button>
      <h2 id="vf-compose-title">${topic ? tr("Ответить в теме", "Reply to this topic") : tr("Новая тема", "New topic")}</h2>
      <p class="vf-small">${tr("Вы пишете как", "Posting as")} <strong data-writer></strong></p>
      ${topic ? "" : `<label>${tr("Ветка", "Board")}<select name="board" required>${options}</select></label>
        <label>${tr("Заголовок", "Title")}<input autofocus name="title" minlength="4" maxlength="140" placeholder="${tr("Что хотите обсудить?", "What would you like to discuss?")}" required></label>`}
      <label>${topic ? tr("Ваш ответ", "Your reply") : tr("Сообщение", "Message")}<textarea name="text" ${topic ? "autofocus" : ""} required maxlength="4000" rows="6" placeholder="${topic ? tr("Поделитесь опытом или задайте вопрос…", "Share your experience or ask a question…") : tr("Опишите задачу и то, что уже пробовали…", "Describe the task and what you’ve tried…")}"></textarea></label>
      <div class="vf-note"><span>${tr("Без ссылок и рекламы", "No links or ads")}</span><span data-length>0 / 4000</span></div>
      <p role="alert"></p>
      <button class="button primary" type="submit">${topic ? tr("Отправить ответ", "Post reply") : tr("Опубликовать тему", "Post topic")}</button>
    </form>
  </dialog>
  <dialog class="vf-dialog vf-confirm" aria-labelledby="vf-confirm-title" data-confirm>
    <form method="post">
      <h2 id="vf-confirm-title"></h2><p data-reason></p><p role="alert"></p>
      <div class="vf-choices"><button type="button" class="button secondary" autofocus data-close>${tr("Отмена", "Cancel")}</button><button type="submit" class="button primary"></button></div>
    </form>
  </dialog>`;
}

function invite(topic) {
  return `<button type="button" class="button primary vf-start" data-open hidden>${icon(topic ? "reply" : "plus")}${topic ? tr("Ответить", "Reply") : tr("Новая тема", "New topic")}</button>`;
}
const access = () => `<p class="vf-access" data-access hidden>${tr("Читать можно всем. Чтобы писать,", "Anyone can read the forum. To post,")} <button type="button" data-sign-in>${tr("войдите", "sign in")}</button> ${tr("или", "or")} <button type="button" data-register>${tr("зарегистрируйтесь", "sign up")}</button>.</p>
  <p role="alert" data-status></p>
  <noscript>${tr("Включите JavaScript для входа и публикации сообщений.", "Enable JavaScript to sign in and post.")}</noscript>`;

function topicList(model) {
  const names = new Map(model.boards.map(b => [b.slug, b.name]));
  const rows = model.topics.map(item =>
    `<li><a href="${topicPath(item.id)}" class="vf-topic-link">
       <div class="vf-meta"><span class="vf-tag">${esc(names.get(item.board))}</span><span>${esc(item.author)}</span>${time(item.createdAt)}</div>
       <h3>${esc(item.title)}</h3>
       <p>${esc(item.text.slice(0, 320))}</p>
       <div class="vf-latest"><span>${icon("general")}${replies(item.replyCount)}</span>${item.replyCount ? `<span>${tr("Последний ответ", "Latest reply")} · ${esc(item.lastAuthor)} ${time(item.updatedAt)}</span>` : ""}</div>
    </a></li>`
  ).join("");
  return `<section class="vf-panel" id="forum-topics">
    <div class="vf-toolbar"><h2>${tr("Актуальные темы", "Active topics")} <span>${number(model.total)}</span></h2>${invite(false)}</div>
    ${access()}
    ${rows ? `<ul class="vf-topics">${rows}</ul>` :
      `<div class="vf-empty">${icon("general")}<h3>${tr("Здесь пока нет тем", "No topics yet")}</h3><p>${model.board
        ? tr("Задайте первый вопрос в этой ветке или поделитесь тем, что у вас получилось.", "Ask the first question on this board or share what worked for you.")
        : tr("Выберите ветку и начните обсуждение. В новой теме можно задать вопрос или показать свой способ решения задачи.", "Choose a board and start a discussion. Ask a question or show how you solved a problem.")}</p></div>`}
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
    <nav class="vf-crumbs" aria-label="${tr("Хлебные крошки", "Breadcrumbs")}"><a href="${boardPath()}">${tr("Форум", "Forum")}</a> / <a href="${boardPath(branch.slug)}">${esc(branch.name)}</a></nav>
    <h1>${esc(topic.title)}</h1>
    ${post(topic)}
    <div class="vf-toolbar" id="replies"><h2>${tr("Ответы", "Replies")} <span>${number(total)}</span></h2>${invite(true)}</div>
    ${access()}
    ${total ? model.replies.map(r => post(r)).join("") : `<p class="vf-no-replies">${tr("Пока нет ответов. Вы можете ответить первым.", "No replies yet. Be the first to respond.")}</p>`}
    ${pagination(model)}
    ${total ? invite(true) : ""}
  </div>`;
}

export function forumPage(model) {
  const branch = model.boards.find(b => b.slug === model.board);
  const intro = model.topic ? "" : `<header class="vf-hero">
    <div>${branch ? `<a href="${boardPath()}" class="vf-home">← ${tr("Главная форума", "Forum home")}</a>` : `<p class="eyebrow">${tr("Сообщество", "Community")}</p>`}
      <h1>${branch ? esc(branch.name) : tr("Форум VYX", "VYX Forum")}</h1>
      <p>${branch ? esc(branch.description) : tr("Обсуждаем нейросети, сравниваем модели и делимся решениями для реальных задач.", "Discuss AI, compare models and share solutions to real problems.")}</p>
    </div>${artwork}
  </header>`;
  return `<div class="page-container vf" data-forum data-topic="${esc(model.topic?.id)}">
    ${intro}
    <div class="vf-grid">${branches(model)}${model.topic ? discussion(model, branch) : topicList(model)}</div>
    ${composer(model)}
  </div>`;
}
