"use strict";
(() => {
  const root = document.getElementById("editor-root");
  if (!root) return;
  const e = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const names = {
    review: "Обзоры",
    news: "Новости",
    guide: "Гайды",
    tool: "Инструменты",
    partner: "Партнёры",
    category: "Категории",
    tag: "Теги",
    settings: "Настройки",
    "api-plan": "API-тарифы",
  };
  const labels = {
    draft: "Черновик",
    review: "На проверке",
    scheduled: "Запланировано",
    published: "Опубликовано",
    archived: "Архив",
  };
  let records = [],
    stats = [],
    kind = "review",
    selected = null,
    dirty = false,
    busy = false;
  function applyState(state) {
    records = state.records;
    stats = state.stats;
    for (const [selector, section, label, reports] of [
      ["[data-moderation]", "comments", "Комментарии", state.reportedComments],
      ["[data-forum-moderation]", "forum", "Форум", state.reportedForum],
    ]) {
      const link = document.querySelector(selector);
      if (!link) continue;
      link.textContent = reports ? label + " · жалобы " + reports : label;
      link.href = "/editor?section=" + section + (reports ? "&filter=reported" : "");
    }
  }
  async function request(value, action) {
    const response = await fetch(
      "/api/editorial" + (action ? "?action=" + action : ""),
      {
        credentials: "same-origin",
        cache: "no-store",
        method: value ? "POST" : "GET",
        headers: value ? { "Content-Type": "application/json" } : {},
        body: value ? JSON.stringify(value) : undefined,
      },
    );
    const result = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(result.error || "Ошибка запроса"), {
        status: response.status,
      });
    return result;
  }
  function notice(message) {
    let box = root.querySelector(".editor-notice");
    if (!box) {
      box = document.createElement("p");
      box.className = "editor-notice";
      box.setAttribute("role", "status");
      root.prepend(box);
    }
    box.textContent = message;
  }
  const field = (
    name,
    title,
    { type = "text", full = false, help = "", value } = {},
  ) =>
    `<label class="${full ? "full" : ""}">${title}${type === "textarea" ? `<textarea name="${name}" rows="3">${e(value ?? selected?.data?.[name] ?? "")}</textarea>` : `<input name="${name}" type="${type}" value="${e(value ?? selected?.data?.[name] ?? "")}" ${name === "title" ? 'required maxlength="180"' : ""}>`}${help ? `<small>${help}</small>` : ""}</label>`;
  const check = (name, title) =>
    `<label class="checkbox"><input type="checkbox" name="${name}" ${selected?.data?.[name] ? "checked" : ""}>${title}</label>`;
  const relation = (fieldName, title, allowed) =>
    `<label>${title}<select multiple name="${fieldName}">${records
      .filter((r) => allowed.includes(r.kind) && r.id !== selected?.id)
      .map(
        (r) =>
          `<option value="${r.id}" ${selected?.data?.[fieldName]?.includes(r.id) ? "selected" : ""}>${e(r.data.title)}${r.status !== "published" ? " (" + labels[r.status] + ")" : ""}</option>`,
      )
      .join(
        "",
      )}</select><small>Можно выбрать несколько записей.</small></label>`;
  function render() {
    const entries = records.filter((r) => r.kind === kind),
      articles = records.filter((r) => ["guide", "review", "news"].includes(r.kind));
    const publication = ["guide", "review", "news"].includes(kind),
      d = selected?.data || {};
    root.innerHTML = `<div class="stats"><div>Публикации<strong>${articles.filter((r) => r.status === "published" || (r.status === "scheduled" && new Date(r.publishedAt) <= new Date())).length}</strong></div><div>Черновики<strong>${articles.filter((r) => r.status === "draft").length}</strong></div><div>На проверке<strong>${articles.filter((r) => r.status === "review").length}</strong></div><div>Партнёрские переходы<strong>${stats.reduce((n, r) => n + r.count, 0)}</strong></div></div><nav class="editor-nav" aria-label="Разделы редакции">${Object.entries(
      names,
    )
      .map(
        ([id, title]) =>
          `<button data-kind="${id}" aria-pressed="${kind === id}">${title}</button>`,
      )
      .join(
        "",
      )}</nav><p class="editor-notice" role="status"></p><div class="editor-grid"><aside><button class="button primary" data-new>Создать запись</button><input id="record-search" type="search" placeholder="Поиск записей" aria-label="Поиск записей" style="width:100%;margin:12px 0"><div class="record-list">${entries.map((r) => `<button data-record="${r.id}" data-title="${e(r.data.title.toLowerCase())}" aria-pressed="${r.id === selected?.id}">${e(r.data.title)}<small>${labels[r.status]} · v${r.version}</small></button>`).join("") || '<p class="muted">Записей пока нет.</p>'}</div></aside><form class="editor-form" id="record-form"><h2>${selected ? "Редактировать" : "Создать"} · ${names[kind]}</h2><p class="muted" style="margin:12px 0 25px">${selected ? "Версия " + selected.version : "Новая запись будет сохранена как черновик."}</p><div class="editor-fields">${field("title", "Название")}${field("slug", "Адрес страницы", { value: selected?.slug || "", help: kind === "news" ? "Можно оставить пустым: адрес создастся из заголовка." : "Латинские буквы, цифры и дефисы." })}<label>Статус<select name="status">${Object.entries(
      labels,
    )
      .map(
        ([id, title]) =>
          `<option value="${id}" ${(selected?.status || "draft") === id ? "selected" : ""}>${title}</option>`,
      )
      .join(
        "",
      )}</select></label>${field("publishedAt", "Дата публикации", { type: "datetime-local", value: selected?.publishedAt ? localDate(selected.publishedAt) : "", help: "Дата и время в часовом поясе вашего устройства." })}${field("summary", "Краткое описание", { type: "textarea", full: true, help: kind === "news" ? "Можно оставить пустым: описание будет взято из текста новости." : "" })}
  ${publication || kind === "tool" ? `${field("author", "Автор", {value: d.author || (kind === "news" ? "VYX" : "")})}${field("cover", "URL обложки", { help: "Можно загрузить файл ниже." })}${field("coverAlt", "Описание обложки для доступности")}${check("featured", "Рекомендовать на главной")}` : ""}
  ${kind === "guide" ? `${field("difficulty", "Уровень сложности")}${field("duration", "Время выполнения")}${field("requirements", "Что понадобится", { type: "textarea", full: true })}` : ""}
  ${publication || kind === "tool" ? `${relation("categories", "Категории", ["category"])}${relation("tags", "Теги", ["tag"])}${relation("partners", "Партнёрские программы", ["partner"])}${relation("tools", "Необходимые инструменты / альтернативы", ["tool"])}${relation("related", "Связанные материалы", ["review", "guide", "news", "tool"])}` : ""}
  ${kind === "news" ? field("officialURL", "Ссылка на источник (необязательно)") : ""}
  ${kind === "api-plan" ? `<p class="full muted">Черновики видны только редактору. Опубликуйте тариф после проверки цены, лимитов, выдачи доступа и ссылки на оформление.</p>${field("apiModel", "Модель / состав доступа")}
  <label>Формат оплаты<select name="apiBillingMode">${Object.entries({usage:"По использованию",balance:"Пополнение баланса",package:"Пакет токенов",subscription:"Подписка на API"}).map(([id,title])=>`<option value="${id}" ${(d.apiBillingMode||"usage")===id?"selected":""}>${title}</option>`).join("")}</select></label>${field("price", "Цена", {help:"Реальная цена предложения; можно указать вход и выход отдельно."})}${field("apiPriceUnit", "Единица расчёта", {help:"Например: за 1 млн входных / выходных токенов, за пакет или за месяц."})}${field("officialURL", "HTTPS-ссылка на оформление")}${field("apiDelivery", "Получение доступа и поддержка", {type:"textarea",full:true})}${field("terms", "Условия, лимиты и возвраты", {type:"textarea",full:true})}${field("order", "Порядок в списке", {type:"number"})}${check("active", "Тариф доступен для оформления")}` : ""}
  ${kind === "tool" || kind === "partner" ? `${field("logo", "URL логотипа")}${field("officialURL", "Официальный HTTPS-сайт")}` : ""}
  ${kind === "tool" ? `${field("toolType", "Тип инструмента")}${check("freePlan", "Есть бесплатный тариф")}${check("api", "Есть API")}${field("price", "Стоимость и дата проверки")}` : ""}
  ${kind === "partner" ? `${field("referralURL", "Реферальный HTTPS-адрес")}${field("offer", "Предложение", { type: "textarea", full: true })}${field("promo", "Промокод")}${check("active", "Программа активна")}${field("terms", "Условия и ограничения", { type: "textarea", full: true })}` : ""}
  ${["category", "tag"].includes(kind) ? field("order", "Порядок", { type: "number" }) : ""}
  ${kind === "settings" ? `${field("heroTitle", "Заголовок главной", { full: true })}${field("heroSubtitle", "Подзаголовок главной", { type: "textarea", full: true })}${field("menu", "Навигация", { type: "textarea", full: true, help: "По одному пункту на строку: Обзоры|/reviews. Допустимые адреса: /news, /reviews, /guides, /tools, /api-access, /search, /about. Пустое поле восстанавливает меню по умолчанию." })}${field("email", "Контактный email", { type: "email" })}${field("socialURL", "Социальный канал (HTTPS)")}` : ""}</div>
  ${
    publication || kind === "tool"
      ? `<label class="upload-label">Обложка, логотип, скриншот или видео<input type="file" id="editor-upload" accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm"><small>Изображения до 10 МБ, видео до 50 МБ. Загруженный URL можно вставить в нужное поле.</small></label><p id="upload-result" role="status"></p><div class="markdown-tools" aria-label="Вставить блок">${[
          ["heading", "Заголовок"],
          ["list", "Список"],
          ["code", "Код"],
          ["table", "Таблица"],
          ["image", "Изображение"],
          ["video", "Видео"],
          ["note", "Совет"],
          ["warning", "Предупреждение"],
          ["partner", "Партнёрский блок"],
        ]
          .map(
            ([id, title]) =>
              `<button type="button" data-insert="${id}">${title}</button>`,
          )
          .join(
            "",
          )}</div>${field("body", "Текст · Markdown", { type: "textarea", full: true, help: "HTML отображается как текст. Для партнёрского блока используйте [partner:адрес-программы]." })}${kind !== "news" ? `<details><summary>Дополнительные поля обзора</summary><div class="editor-fields">${field("features", "Возможности (по одной на строку)", { type: "textarea" })}${field("useCases", "Сценарии применения", { type: "textarea" })}${field("pros", "Преимущества", { type: "textarea" })}${field("cons", "Ограничения", { type: "textarea" })}${kind !== "tool" ? field("price", "Стоимость и дата актуальности") : ""}${field("conclusion", "Заключение", { type: "textarea", full: true })}</div></details>` : ""}`
      : ""
  }
  <details><summary>SEO и языковые версии</summary><p class="muted">Выберите основной запрос, на который отвечает материал. Уточняющие запросы должны соответствовать тексту. Эти поля помогают планировать публикацию.</p><div class="editor-fields">${field("focusQuery", "Основной поисковый запрос", { help: "Например: как оплатить подписку ChatGPT." })}${field("searchQueries", "Уточняющие запросы", { type: "textarea", help: "По одному на строку: варианты формулировки и вопросы читателей." })}${field("seoTitle", "Заголовок для поиска", { help: "Коротко назовите тему и пользу. Если поле пустое, используется название материала." })}${field("seoDescription", "Описание для поиска", { type: "textarea", help: "Кратко объясните, что найдёт читатель. Если поле пустое, используется краткое описание." })}${publication || kind === "tool" ? relation("translations", "Связанные переводы", ["review", "guide", "news", "tool"]) : ""}</div><p class="muted">Основной язык — русский. Другие языки публикуются после подготовки полноценной версии.</p></details>
  <div class="editor-actions"><button class="button primary" type="submit">Сохранить</button>${publication || kind === "tool" ? '<button class="button secondary" type="button" data-preview>Предпросмотр материала</button>' : ""}${selected && ["guide", "review", "news", "tool", "category"].includes(kind) ? `<a class="text-link" href="/${{ guide: "guides", review: "reviews", news: "news", tool: "tools", category: "categories" }[kind]}/${selected.slug}" target="_blank" rel="noopener">Открыть опубликованную страницу</a>` : ""}</div>${kind === "api-plan" ? '<a class="text-link" href="/api-access" target="_blank" rel="noopener">Открыть страницу API-доступа</a>' : ""}<div class="editor-preview article-content" hidden></div></form></div>${
    kind === "partner"
      ? `<section class="section"><h2>Переходы по дням и материалам</h2><p class="muted">Счётчики ограничены по частоте запросов. Это агрегированные переходы, а не число уникальных покупателей.</p><div class="table-scroll"><table><thead><tr><th>Дата</th><th>Программа</th><th>Источник</th><th>Переходы</th></tr></thead><tbody>${stats
          .slice(0, 100)
          .map(
            (s) =>
              `<tr><td>${e(s.day)}</td><td>${e(records.find((r) => r.id === s.partner_id)?.data.title || "Архив")}</td><td>${e(records.find((r) => r.id === s.source_id)?.data.title || "Прямой переход")}</td><td>${s.count}</td></tr>`,
          )
          .join("")}</tbody></table></div>${
          selected
            ? `<h3>Связанные публикации</h3>${
                records
                  .filter((r) => r.data.partners.includes(selected.id))
                  .map((r) => `<p>${e(r.data.title)} · ${labels[r.status]}</p>`)
                  .join("") || '<p class="muted">Пока не используется.</p>'
              }`
            : ""
        }</section>`
      : ""
  }`;
    dirty = false;
  }
  function localDate(value) {
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  }
  function canLeave() {
    return (
      !dirty ||
      confirm("Есть несохранённые изменения. Продолжить без сохранения?")
    );
  }
  function collect() {
    const form = root.querySelector("#record-form"),
      values = new FormData(form),
      data = { ...selected?.data };
    for (const [key, value] of values) {
      if (["slug", "status", "publishedAt"].includes(key)) continue;
      data[key] = value;
    }
    for (const key of [
      "categories",
      "tags",
      "partners",
      "tools",
      "related",
      "translations",
    ])
      if (form.elements.namedItem(key)) data[key] = values.getAll(key);
    for (const key of ["featured", "active", "freePlan", "api"])
      if (form.elements.namedItem(key)) data[key] = values.get(key) === "on";
    if (form.elements.order) data.order = Number(values.get("order") || 0);
    let slug = String(values.get("slug") || "").trim();
    if (kind === "news" && !slug) {
      const letters = Object.fromEntries("а:a б:b в:v г:g д:d е:e ё:yo ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:kh ц:ts ч:ch ш:sh щ:shch ъ: ы:y ь: э:e ю:yu я:ya".split(" ").map(pair => pair.split(":")));
      const stem = String(data.title || "").toLowerCase().replace(/[а-яё]/g, c => letters[c]).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-|-$/g, "") || "news";
      slug = stem;
      let suffix = 2;
      while (records.some(r => r.kind === "news" && r.slug === slug)) slug = stem + "-" + suffix++;
      form.elements.namedItem("slug").value = slug;
    }
    return {
      id: selected?.id,
      version: selected?.version,
      kind,
      slug,
      status: values.get("status"),
      publishedAt: values.get("publishedAt")
        ? new Date(values.get("publishedAt")).toISOString()
        : null,
      data,
    };
  }
  root.addEventListener("input", (event) => {
    if (event.target.id === "record-search") {
      for (const item of root.querySelectorAll("[data-record]"))
        item.hidden = !item.dataset.title.includes(
          event.target.value.toLowerCase(),
        );
      return;
    }
    dirty = true;
  });
  root.addEventListener("change", async (event) => {
    if (event.target.id !== "editor-upload") return;
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > (file.type.startsWith("image/") ? 10 : 50) * 1024 * 1024) {
      notice("Изображение до 10 МБ, видео до 50 МБ.");
      return;
    }
    const button = root.querySelector("[type=submit]");
    button.disabled = true;
    try {
      const response = await fetch("/api/editorial?action=upload", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": file.type },
        body: file,
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      const box = root.querySelector("#upload-result");
      box.replaceChildren();
      const input = document.createElement("input");
      input.readOnly = true;
      input.value = result.url;
      input.setAttribute("aria-label", "URL загруженного файла");
      box.append(input);
      const body = root.querySelector("[name=body]");
      if (body) {
        body.value +=
          "\n\n" +
          (file.type.startsWith("video/")
            ? "[video]"
            : "![Описание изображения]") +
          "(" +
          result.url +
          ")\n";
        dirty = true;
      }
      notice("Файл загружен. Скопируйте URL для обложки или логотипа.");
    } catch (error) {
      notice(error.message);
    } finally {
      button.disabled = false;
    }
  });
  root.addEventListener("click", async (event) => {
    const button = event.target.closest("button");
    if (!button || busy) return;
    if (
      button.dataset.kind ||
      button.hasAttribute("data-new") ||
      button.dataset.record
    ) {
      if (!canLeave()) return;
      kind = button.dataset.kind || kind;
      selected = button.dataset.record
        ? records.find((r) => r.id === button.dataset.record)
        : kind === "settings"
          ? records.find((r) => r.kind === "settings")
          : null;
      render();
      return;
    }
    if (button.dataset.insert) {
      const snippets = {
        heading: "\n## Заголовок раздела\n",
        list: "\n- Пункт списка\n- Пункт списка\n",
        code: '\n```javascript\nconst message = "Пример";\n```\n',
        table:
          "\n| Критерий | Значение |\n| --- | --- |\n| Пример | Добавьте данные |\n",
        image: "\n![Описание изображения](/editorial-media/адрес-файла.png)\n",
        video: "\n[video](/editorial-media/адрес-файла.mp4)\n",
        note: "\n> [!NOTE] Полезный совет.\n",
        warning: "\n> [!WARNING] Важное ограничение.\n",
        partner: "\n[partner:адрес-программы]\n",
      };
      const area = root.querySelector("[name=body]");
      area.setRangeText(
        snippets[button.dataset.insert],
        area.selectionStart,
        area.selectionEnd,
        "end",
      );
      area.focus();
      dirty = true;
    }
    if (button.hasAttribute("data-preview")) {
      busy = true;
      button.disabled = true;
      try {
        const result = await request({
          action: "preview",
          body: root.querySelector("[name=body]").value,
          record: collect(),
        });
        const box = root.querySelector(".editor-preview");
        box.innerHTML = result.html;
        box.hidden = false;
        box.scrollIntoView({ block: "start", behavior: "smooth" });
      } catch (error) {
        notice(error.message);
      } finally {
        busy = false;
        button.disabled = false;
      }
    }
  });
  root.addEventListener("submit", async (event) => {
    if (event.target.id !== "record-form") return;
    event.preventDefault();
    if (busy) return;
    let record;
    try {
      record = collect();
    } catch {
      notice("Проверьте заполнение полей.");
      return;
    }
    if (
      record.status === "published" &&
      !confirm("Опубликовать эту версию? Она станет доступна всем посетителям.")
    )
      return;
    busy = true;
    const button = event.submitter;
    button.disabled = true;
    try {
      const result = await request({ action: "save", record });
      applyState(await request());
      selected = result.record;
      render();
      notice("Сохранено. Статус — " + labels[selected.status] + ".");
    } catch (error) {
      notice(error.message);
      if (error.status === 409)
        notice(
          error.message +
            " Скопируйте свои изменения перед обновлением страницы.",
        );
    } finally {
      busy = false;
      button.disabled = false;
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  request()
    .then((result) => {
      applyState(result);
      render();
    })
    .catch((error) => {
      root.innerHTML = `<section class="empty-state"><h2>${error.status === 401 ? "Войдите как администратор" : "Редактор недоступен"}</h2><p>${e(error.message)}</p>${error.status === 401 ? '<a class="button primary" href="/api/auth/x?returnTo=%2Fadmin">Войти через X</a>' : '<button class="button secondary" type="button" data-editor-reload>Повторить</button>'}</section>`;
      root
        .querySelector("[data-editor-reload]")
        ?.addEventListener("click", () => location.reload());
    });
})();
