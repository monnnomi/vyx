(function dashboard(){
  "use strict";
  const root = document.getElementById("vyx-dashboard");
  if (!root) return;
  const tabs = { overview: "Сводка", content: "Материалы", audience: "Аудитория", partners: "Партнёры", automation: "Автопостинг" };
  const periods = { today: "Сегодня", yesterday: "Вчера", "7d": "7 дней", "30d": "30 дней", "365d": "Год" };
  const types = { news: "Новости", review: "Обзоры", guide: "Гайды", tool: "Инструменты", category: "Категории" };
  const sources = { direct:"Прямые и без источника", internal:"Внутри VYX", google:"Google", yandex:"Яндекс",
    telegram:"Telegram", social:"Социальные сети", ai:"ИИ-сервисы", search:"Другие поисковики", other:"Другие сайты" };
  const places = { "/":"Главная", "/news":"Новости", "/reviews":"Обзоры", "/guides":"Гайды", "/tools":"Инструменты", "/api-access":"API-доступ", "/forum":"Форум", "/search":"Поиск", "/terms":"Условия", "/privacy":"Конфиденциальность", "/about":"О VYX", "/disclosure":"Партнёрские ссылки" };
  const paths = { overview:"M3 19V5M3 19H21M6 14l4-5 4 3 6-7", content:"M6 3H18V21H6ZM9 8h6M9 12h6M9 16h4",
    audience:"M14 21v-2a6 6 0 0 0-12 0v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4a3 3 0 0 1 0 6M16 14q6 0 6 7",
    partners:"M9 15l6-6M7 11 4 14a4 4 0 0 0 6 6l3-3M11 7l3-3a4 4 0 0 1 6 6l-3 3",
    automation:"M14 2 4 14h7l-1 8 10-12h-7z", reload:"M20 5v6h-6M20 11a8 8 0 1 0-2 7",
    download:"M12 3v12M7 10l5 5 5-5M4 16v5h16v-5", back:"M20 12H4M10 6l-6 6 6 6",
    eye:"M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    time:"M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 6v6l4 2", arrow:"M5 19 19 5M6 5h13v13" };
  const icon = key => `<svg class="va-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
  const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const n = v => v == null ? "—" : v.toLocaleString("ru-RU",{maximumFractionDigits:1});
  const pct = (a,b) => b ? n(a * 100 / b) + "%" : "—";
  const duration = v => `${Math.floor(v / 60)} мин ${Math.floor(v % 60)} с`;
  const day = iso => new Date(iso+"T12:00Z").toLocaleDateString("ru-RU",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Yekaterinburg"});
  const stamp = time => time ? new Date(time).toLocaleString("ru-RU",{timeZone:"Asia/Yekaterinburg",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "нет данных";
  const sum = (rows,k) => rows.reduce((v,r)=>v+(r[k]||0),0);
  const title = path => data.catalog[path]?.title || places[path] || path;
  const empty = text => `<div class="va-empty">${esc(text)}</div>`;
  const btn = (field,key,label,on) => `<button type="button" data-${field}="${key}" aria-pressed="${on}">${label}</button>`;
  const card = (name,body,meta="",extra="") => `<section class="va-box ${extra}"><div class="va-cap"><h2>${name}</h2>${meta}</div>${body}</section>`;
  const link = path => `<a href="${esc(path)}" target="_blank" rel="noopener noreferrer">${esc(title(path))} ${icon("arrow")}</a>`;
  const flag = (text,status="") => `<span class="va-flag ${status}"><i></i>${esc(text)}</span>`;
  const countries = new Intl.DisplayNames(["ru"], {type:"region"});
  const query = new URLSearchParams(location.search);
  let tab = Object.hasOwn(tabs,query.get("tab")) ? query.get("tab") : "overview";
  let period = Object.hasOwn(periods,query.get("period")) ? query.get("period") : "7d";
  let data, current, autoPeriod = "today", kind = "all", order = "views", ascending = false, expanded = false;
  function rowsOfArticles() {
    return data.pages.filter(r=>["news","review","guide"].includes(data.catalog[r.path]?.kind));
  }
  function metric(label,value,detail,mark,key) {
    const prev = key && data.previous[key];
    const canCompare = data.firstSeen && data.firstSeen <= Date.parse(data.previousStart+"T00:00+05:00");
    let delta="";
    if(canCompare && prev > 0) {
      const diff = (data.totals[key]-prev)/prev;
      delta = `<span class="va-delta ${diff<0?"down":""}" title="Предыдущий период с ${data.previousStart} по ${data.previousEnd}">${diff>0?"+":""}${n(diff*100)}%</span>`;
    }
    return `<article class="va-number"><div>${icon(mark)}${label}</div><strong>${value}${delta}</strong><small>${detail}</small></article>`;
  }
  function chart() {
    const series = data.series;
    const w=780,h=248,x0=45,x1=w-25,y0=15,y1=h-35;
    const scale=Math.max(4,Math.max(...series.map(p=>p.views)));
    const amt=10**Math.floor(Math.log10(scale/4));
    const max=Math.ceil(scale/4/amt)*amt*4;
    const x=i=>x0+(x1-x0)*i/(series.length-1),y=v=>y1-(y1-y0)*v/max;
    const steps=series.length>24?5:series.length>18?4:series.length>9?2:1;
    const currentHour=Number(new Date(data.generatedAt+5*3600000).getUTCHours());
    const limit=period==="today"?currentHour:series.length-1;
    const line=key=>{
      const d=series.slice(0,limit+1).map((b,i)=>`${i?"L":"M"}${x(i)} ${y(b[key])}`).join(" ");
      return `<g class="va-${key}">${key==="views"?`<path d="${d} V${y1} H${x0}Z" fill="url(#va-fade)"/>`:""}<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>${series.slice(0,limit+1).map((b,i)=>`<circle cx="${x(i)}" cy="${y(b[key])}" r="${series.length>15?2:3.5}" fill="currentColor" />`).join("")}</g>`;
    };
    const grid=Array.from({length:5},(_,i)=>`<line x1="${x0}" y1="${y(max*i/4)}" x2="${x1}" y2="${y(max*i/4)}" stroke="var(--line)" stroke-dasharray="4 4"/><text x="${x0-10}" y="${y(max*i/4)+5}" text-anchor="end">${Intl.NumberFormat("ru",{notation:"compact"}).format(max*i/4)}</text>`).join("");
    const ticks=series.map((p,i)=> i%steps===0?`<text x="${x(i)}" y="${h-7}" text-anchor="middle">${esc(p.label)}</text>`:"").join("");
    return card("Посещаемость", `<div class="va-chart">
      ${!data.totals.views?'<div class="va-nochart">За этот период просмотров пока нет</div>':""}
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Просмотры и посетители за выбранный период">
        <defs><linearGradient id="va-fade" x2="0%" y2="100%"><stop stop-color="var(--accent)" stop-opacity=".26"/><stop offset="100%" stop-color="var(--accent)" stop-opacity=".01"/></linearGradient></defs>
        ${grid}${ticks}${data.totals.views?line("views")+line("visitors"):""}
        ${series.slice(0,limit+1).map((b,i)=>`<rect data-point="${i}" x="${x(i)-.5*(x(1)-x0)}" y="${y0}" width="${x(1)-x0}" height="${y1-y0}" fill="transparent" tabindex="0" aria-label="${esc(b.label)}, просмотров ${b.views}, посетителей ${b.visitors}"/>`).join("")}
      </svg><div class="va-tip" hidden></div></div>`,
      `<div class="va-legend"><span class="va-views">Просмотры</span><span class="va-visitors">Посетители</span></div>`,"va-large");
  }
  function bars(rows,label = r=>r.label,metric="views",denominator=sum(rows,metric),max=8){
    if (!rows.length) return empty("Пока нет данных за этот период");
    return `<ol class="va-bars">${rows.slice(0,max).map((r,i)=>`<li><div><span>${esc(label(r))}</span><b>${n(r[metric])}</b><small>${pct(r[metric],denominator)}</small></div><div class="va-track"><i style="width:${Math.min(100,r[metric]*100/(denominator||1))}%;--i:${i%5}"></i></div></li>`).join("")}</ol>`;
  }
  function table(columns,rows,opts="") {
    return `<div class="va-table" tabindex="0"><table ${opts}><thead><tr>${columns.map(x=>`<th scope="col">${x}</th>`).join("")}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((col,i)=>`<td data-label="${esc(columns[i].replace(/<[^>]*>/g,"").replace(/[ ↑↓]+$/,""))}">${col}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }
  function topPages(){
    const best=data.pages.slice(0,6);
    return card("Популярные страницы",best.length?table(["Страница","Просмотры","Посетители"],best.map(r=>[link(r.path),n(r.views),n(r.visitors)])):empty("Здесь появятся страницы, которые открывали читатели."),'<button data-tab="content" class="va-more">Все материалы →</button>',"va-large");
  }
  function analysis(){
    const articles=rowsOfArticles(), complete=articles.filter(r=>r.views>=15);
    const advice=[];
    const sorted=(key,rows=complete)=>[...rows].sort((a,b)=>(b[key]/b.views-a[key]/a.views)||b.views-a.views);
    const top=sorted("finishes")[0];
    if(top?.finishes) advice.push(`<b>Тема для продолжения</b>${link(top.path)}<p>До конца дошли ${pct(top.finishes,top.views)} просмотров из ${n(top.views)}. Подготовьте пример по этой теме с пошаговым разбором.</p>`);
    const low=sorted("reads").reverse().find(p=>p.views>=25 && p.reads/p.views<0.25 && p!==top);
    if(low)advice.push(`<b>Проверить начало</b>${link(low.path)}<p>До середины дошли ${pct(low.reads,low.views)} просмотров. Проверьте, как быстро читатель получает обещанный результат.</p>`);
    const fav=sorted("saves").find(p=>p.saves>=3 && p!==top && p!==low);
    if(fav)advice.push(`<b>Часто сохраняют</b>${link(fav.path)}<p>Сохранили ${n(fav.saves)} раз. Стоит проверить актуальность шагов и добавить ссылку из свежей новости.</p>`);
    return card("Подсказки редакции",advice.length?`<div class="va-advice">${advice.map(x=>`<div>${x}</div>`).join("")}</div>`:empty("Для рекомендаций нужны статьи с 15 и более просмотрами и заметными действиями читателей."),"<small>По данным чтения и сохранений</small>");
  }
  function overview(){
    const t=data.totals, articles=rowsOfArticles(), totalViews=sum(articles,"views");
    const seen=Object.values(data.catalog).filter(r=>["news","guide","review"].includes(r.kind)&&r.publishedAt&&Date.parse(r.publishedAt)>=Date.parse(data.start+"T00:00+05:00")&&Date.parse(r.publishedAt)<Date.parse(data.end+"T00:00+05:00")+86400000);
    const ops=data.ops;
    return `<div class="va-numbers">
      ${metric("Посетители",n(t.visitors),"Вернулись в другой день · "+pct(t.returning,t.visitors),"audience","visitors")}
      ${metric("Просмотры",n(t.views),t.visitors?n(t.views/t.visitors)+" на посетителя":"По всем страницам","eye","views")}
      ${metric("На странице",t.views?duration(t.seconds/t.views):"—","Среднее время видимости","time")}
      ${metric("Переходы",n(t.clicks),"CTR партнёров · "+pct(t.clicks,t.impressions),"partners","clicks")}
    </div>
    <div class="va-grid">${chart()}${card("Источники",bars(data.sources,r=>sources[r.label],"views",t.views,6),'<button data-tab="audience" class="va-more">Подробнее →</button>')}</div>
    <div class="va-grid">${topPages()}${card("Редакция",`<div class="va-summary"><b>${n(seen.length)}</b><span>публикаций за период</span></div>
        ${facts([["Новости",seen.filter(r=>r.kind==="news").length],["Гайды",seen.filter(r=>r.kind==="guide").length],["Обзоры",seen.filter(r=>r.kind==="review").length],["Дочитывания",pct(sum(articles,"finishes"),totalViews)]])}
        <button data-tab="automation" class="va-ops-link">Автопостинг ${status(ops)} ${icon("arrow")}</button>`)}</div>${analysis()}`;
  }
  function facts(rows) {
    return `<dl class="va-facts">${rows.map(([k,v])=>`<div><dt>${k}</dt><dd>${typeof v==="number"?n(v):esc(v)}</dd></div>`).join("")}</dl>`;
  }
  function materialRows(){
    const list=data.pages.filter(r=>kind==="all"||data.catalog[r.path]?.kind===kind);
    const score=r=>order==="ratio"?r.finishes/r.views:order==="mean"?r.seconds/r.views:r[order];
    return list.sort((a,b)=>(score(b)-score(a))*(ascending?-1:1)||b.views-a.views);
  }
  function mentions(articles) {
    // Count views of matching headlines. A comparative review can mention multiple tools.
    const models = [
      ["ChatGPT / GPT", /\b(?:chatgpt|gpt|astra|codex)\b/i],
      ["Claude", /\b(?:claude|anthropic|sonnet|opus|fable)\b/i],
      ["Gemini", /\b(?:gemini|nano banana)\b/i],
      ["DeepSeek", /\bdeepseek\b/i], ["Qwen", /\bqwen/i],
      ["Llama", /\bllama/i], ["Grok", /\bgrok\b/i], ["Mistral", /\bmistral\b/i],
      ["Midjourney", /\bmidjourney\b/i], ["Kling", /\bkling\b/i],
      ["Sora", /\bsora\b/i], ["FLUX", /\bflux\b/i], ["ComfyUI", /\bcomfyui\b/i],
    ];
    return models.map(([label,regex])=>({label,views:sum(articles.filter(r=>regex.test(title(r.path))),"views")}))
      .filter(r=>r.views).sort((a,b)=>b.views-a.views);
  }
  function content(){
    const list=materialRows(), articles=rowsOfArticles(), t=data.totals;
    const cols={views:"Просмотры",visitors:"Посетители",mean:"Время",reads:"Прочтения",ratio:"Дочитали",saves:"Сохранили",shares:"Поделились",clicks:"Клики"};
    const tags=new Map();
    for(const a of articles) for(const id of data.catalog[a.path].categories) {
      const label=data.categories[id]; if(label) tags.set(label,(tags.get(label)||0)+a.views);
    }
    return `<div class="va-numbers">
      ${metric("Открытия статей",n(sum(articles,"views")),"Новости, гайды и обзоры","content")}
      ${metric("Прочтения",n(sum(articles,"reads")),"От 30 секунд и 50% текста","time")}
      ${metric("Дочитывания",n(sum(articles,"finishes")),"От 30 секунд и 90% текста","eye")}
      ${metric("Сохранения",n(t.saves),"Добавили в избранное","overview","saves")}
      </div>`+card("Эффективность материалов",`<label class="va-sort">Сортировка <select data-sort>${Object.entries(cols).map(([k,v])=>`<option value="${k}" ${k===order?"selected":""}>${v}</option>`).join("")}</select><button data-order="${order}" aria-label="Изменить порядок">${ascending?"↑":"↓"}</button></label>
      ${list.length?table(["Страница",...Object.entries(cols).map(([k,v])=>`<button data-order="${k}">${v}${order===k?(ascending?" ↑":" ↓"):""}</button>`)],list.slice(0,expanded?undefined:15).map(r=>[link(r.path),n(r.views),n(r.visitors),duration(r.seconds/r.views),n(r.reads),data.catalog[r.path]&&types[data.catalog[r.path].kind]&&data.catalog[r.path].kind!=="category"?pct(r.finishes,r.views):"—",n(r.saves),n(r.shares),n(r.clicks)])):empty("В этом разделе за период нет просмотров.")}
      ${list.length>15?`<button class="va-more" data-expand>${expanded?"Свернуть":"Показать все ("+list.length+")"}</button>`:""}
      <p class="va-help">Показаны страницы с просмотрами. Среднее время рассчитано за один просмотр. Клики учитывают партнёрские ссылки.</p>`,
      `<div class="va-switch">${Object.entries({all:"Все",news:"Новости",guide:"Гайды",review:"Обзоры",tool:"Сервисы"}).map(([k,v])=>btn("kind",k,v,k===kind)).join("")}</div>`)
      +`<div class="va-grid va-half">${card("Темы статей",bars([...tags].map(([label,views])=>({label,views})).sort((a,b)=>b.views-a.views),r=>r.label,"views",sum(articles,"views")),'<small>Одна статья может иметь несколько тем</small>')}
      ${card("Действия на сайте",facts([["Поиск по сайту",t.searches],["Копирование кода",t.copies],["Переходы по внешним ссылкам",t.tools],["Поделились",t.shares],["Открытия RSS",t.rss]]))}</div>`+card("Модели и инструменты",bars(mentions(articles),r=>r.label,"views",sum(articles,"views")),"<small>Доля просмотров статей с упоминанием в заголовке</small>")+analysis();
  }


  function audience(){
    const t=data.totals;
    const dots=data.cities.filter(c=>Number.isFinite(c.lat)&&Number.isFinite(c.lon)).map(c=>
      `<circle cx="${(180+c.lon)*4}" cy="${(90-c.lat)*4}" r="${Math.min(23,5+Math.sqrt(c.visitors))}"><title>${esc(c.label)} · ${n(c.visitors)}</title></circle>`).join("");
    const geography=`<div class="va-map"><svg viewBox="0 0 1440 720" role="img" aria-label="Города от трёх посетителей">${dots}</svg></div>
      <p class="va-help">${data.geo?"Приблизительно по адресу сети. VPN может менять город.":"Геобаза сейчас недоступна."} Города от 3 посетителей. <a href="https://db-ip.com/" target="_blank" rel="noreferrer">IP Geolocation by DB-IP</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>`;
    const sourceList=data.sources.length?table(["Откуда","Просмотры","Посетители"],data.sources.map(r=>[esc(sources[r.label]),n(r.views),n(r.visitors)])):empty("Источники появятся после первых визитов");
    return `<div class="va-grid">${card("География",geography,"","va-large")}${card("Страны",bars(data.countries,r=>countries.of(r.label),"views",t.views),"<small>Просмотры</small>")}</div>
      <div class="va-grid va-half">${card("Источники просмотров",sourceList+'<p class="va-help">Источник определяется для каждой страницы. Для прямого перехода и скрытого источника метка общая.</p>')}${card("Города",data.cities.length?table(["Город","Посетители","Просмотры"],data.cities.map(c=>[esc(c.label)+" · "+esc(c.country),n(c.visitors),n(c.views)])):empty("Покажем город, когда за выбранный период из него зайдут хотя бы с трёх разных браузеров."))}</div>
      <div class="va-grid va-three">${[["Устройства","devices"],["Браузеры","browsers"],["Системы","systems"]].map(([label,key])=>card(label,bars(data[key],r=>r.label,"views",t.views),"<small>Просмотры</small>")).join("")}</div>`;
  }
  function offers(){
    const byId = new Map(Object.entries(data.partnersById).map(([id,name])=>[id,{name,clicks:0,impressions:0,best:null}]));
    for(const row of data.partners){
      if(!byId.has(row.partner)) byId.set(row.partner,{name:"Архив",clicks:0,impressions:0,best:null});
      const p=byId.get(row.partner);
      p.clicks+=row.clicks;
      p.impressions+=row.impressions;
      if(row.clicks>(p.best?.clicks||0))p.best=row;
    }
    const items=[...byId.values()].sort((a,b)=>b.clicks-a.clicks||b.impressions-a.impressions);
    return card("Партнёрские ссылки", (items.length?table(["Программа","Показы","Переходы","CTR","Больше всего кликов"],items.map(p=>[esc(p.name),n(p.impressions),n(p.clicks),pct(p.clicks,p.impressions),p.best?link(p.best.path):"—"])):empty("Нет активных программ"))+
      `<p class="va-help">CTR — доля показов, которые привели к переходу. Один партнёр учитывается один раз на просмотр страницы, когда видна хотя бы половина ссылки или на неё нажали.</p>`)
      +card("По материалам",data.partners.length?table(["Страница","Программа","Показы","Переходы","CTR"],data.partners.map(p=>[link(p.path),esc(byId.get(p.partner).name),n(p.impressions),n(p.clicks),pct(p.clicks,p.impressions)])):empty("Пока нет показов партнёрских ссылок."))
      +`<p class="va-help">Здесь учитываются только посетители, разрешившие аналитику. Все серверные переходы по ссылкам /go/ по-прежнему доступны в редакции в разделе «Партнёры». Данных об оплатах и доходе нет.</p>`;
  }
  function status(ops){
    if(!ops||Date.now()-Date.parse(ops.generatedAt)>900000) return flag("Нет свежей сводки","warn");
    return ops.n8nActive===true ? flag("n8n запущен","up") : flag(ops.n8nActive===false?"n8n остановлен":"Статус неизвестен","warn");
  }
  function automation(){
    const o=data.ops;
    if(!o)return card("Автопостинг",empty("Сводка с сервера пока не поступила."));
    const p=o[autoPeriod];
    const missing=(p.astra.missing||0)+(p.sol.missing||0);
    const section=["news","guide","review"];
    return `<div class="va-box va-status"><div>${status(o)} <small>Сводка на ${stamp(o.generatedAt)}</small></div>
      ${facts([["Последний отбор",stamp(o.lastScanAt)],["В последнем списке",n(o.inbox)],["Последняя публикация",stamp(o.lastPublishedAt)]])}
      ${o.partial?'<p class="va-warn">Часть журналов недоступна. Итоги неполные.</p>':""}</div>`+
      card("Обработка материалов",table(["Раздел","Взято в работу","Отклонено","Отложено","Ошибки","Опубликовано"],section.map(k=>[types[k],...["found","skipped","held","errors","published"].map(f=>n(p[k][f]))]))+
        `<p class="va-help">У каждого этапа своя дата. Публикация засчитывается после проверки страницы. Ошибки отражают последние известные сбои обработки.</p>`)+
      `<div class="va-grid va-half">${card("Токены API",table(["Модель","Запросы","Токены","Без данных"],[["astra","GPT-6.3 Astra"],["sol","GPT-6.2 Sol"]].map(([k,label])=>[label,n(p[k].requests),n(p[k].tokens),n(p[k].missing)]))+
        `<p class="va-help">Сумма входных и выходных токенов по журналам рабочих запросов. Лачуга списывает токены с коэффициентом. ${missing?`Без информации о расходе осталось запросов — ${n(missing)}.`:""}</p>`)}
      ${card("Почему пропустили",p.reasons.length?bars(p.reasons,r=>r.label,"count"):empty("Причин пропуска в сводке нет"))}</div>`+
      card("На сколько хватит токенов",`<p class="va-help">Введите текущий остаток из кабинета Лачуги в миллионах. Для оценки используем средний рабочий расход за дни с доступными данными и коэффициенты из примеров списаний 15 декабря. Их можно заменить. Значения остаются в этой вкладке.</p>
        <div class="va-budgets">${[["astra","Astra",6],["sol","Sol",1.5]].map(([k,label,factor])=>`<div data-budget="${k}"><strong>${label}</strong><label>Остаток, млн<input aria-label="${label} остаток" inputmode="decimal" placeholder="0" data-balance></label><label>Коэффициент<input aria-label="${label} коэффициент" inputmode="decimal" value="${factor}" data-factor></label><output>—</output></div>`).join("")}</div>
        <p class="va-help">Прогноз приблизительный. Если часть запросов не вернула расход или есть другие списания, пакет закончится раньше. <a href="https://lachuga.shop/account/api-keys" rel="noreferrer" target="_blank">Проверить баланс ↗</a></p>`);
  }
  function draw(){
    const balances=Array.from(root.querySelectorAll(".va-budgets input"),x=>x.value);
    const {start,end}=data;
    const ops=tab==="automation";
    const choices=ops?{"today":"Сегодня","week":"7 дней"}:periods;
    const span=ops?(autoPeriod==="today"?"Сегодня":"За 7 дней"):day(start)+(start!==end?" — "+day(end):"");
    const page=({overview,content,audience,partners:offers,automation})[tab];
    root.innerHTML=`<div class="va-heading"><div><a href="/editor" class="va-back">${icon("back")} В редакцию</a><h1>Аналитика <span>VYX</span></h1></div>
      <div class="va-actions">${flag(n(data.online)+" за 5 минут",data.online?"up":"")}<button class="va-action" aria-label="Обновить" title="Обновить" data-reload>${icon("reload")}</button>${ops?"":`<button data-export class="va-action">${icon("download")} CSV</button>`}</div></div>
      <nav class="va-tabs" aria-label="Разделы аналитики">${Object.entries(tabs).map(([k,v])=>btn("tab",k,icon(k)+v,tab===k)).join("")}</nav>
      <div class="va-toolbar"><div><strong>${span}</strong><small>Екатеринбург · UTC+5</small></div><div class="va-switch">${Object.entries(choices).map(([k,v])=>btn(ops?"ops":"period",k,v,k===(ops?autoPeriod:period))).join("")}</div></div>
      ${!data.active?'<p class="va-warn">Сбор просмотров отключён.</p>':""}
      ${!ops && (!data.firstSeen || data.firstSeen>Date.parse(start+"T00:00+05:00"))?`<p class="va-note">${data.firstSeen?"Первый учтённый просмотр — "+stamp(data.firstSeen)+". Данные за период неполные.":"Счётчик ждёт первого просмотра с согласием. История сторонних сервисов сюда не переносилась."}</p>`:""}
      ${page()}
      <div class="va-foot"><span>Обновлено ${stamp(data.generatedAt)}</span><span>${ops?"Источники обновляются каждые 5 минут":"Учитываются браузеры с согласием. Посетитель — браузер с одним идентификатором на срок до 90 дней."}</span></div>`;
    if (ops && balances.length) {
      root.querySelectorAll(".va-budgets input").forEach((el,i)=>{el.value=balances[i];el.dispatchEvent(new Event("input",{bubbles:true}));});
    }
  }
  function download(){
    const rows=tab==="partners"?[["Программа","Страница","Показы","Клики"],...data.partners.map(p=>[data.partnersById[p.partner]||"Архив",title(p.path),p.impressions,p.clicks])]:
      tab==="audience"?[["Источник","Просмотры","Посетители"],...data.sources.map(s=>[sources[s.label],s.views,s.visitors])]:
      tab==="overview"?[["Период","Просмотры","Посетители"],...data.series.map(p=>[p.label,p.views,p.visitors])]:
      [["Страница","URL","Просмотры","Посетители","Время, с","Прочтения","Дочитывания","Сохранения","Поделились","Клики"],...materialRows().map(p=>[title(p.path),p.path,p.views,p.visitors,p.seconds,p.reads,p.finishes,p.saves,p.shares,p.clicks])];
    const csv=rows.map(r=>r.map(v=>'"'+String(v).replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(";")).join("\r\n");
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
    a.download=`vyx-${tab}-${data.start}-${data.end}.csv`;
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  async function load(quiet=false){
    current?.abort();
    const ctrl=current=new AbortController();
    try {
      root.setAttribute("aria-busy","true");
      const res=await fetch("/api/editorial?action=analytics&period="+period,{cache:"no-store",credentials:"same-origin",signal:ctrl.signal});
      if(!res.ok) throw Object.assign(new Error(),{status:res.status});
      const result=await res.json();
      if(ctrl!==current)return;
      data=result;
      if(quiet){
        const el=root.querySelector(".va-actions .va-flag");
        if(el)el.outerHTML=flag(n(data.online)+" за 5 минут",data.online?"up":"");
        root.querySelector(".va-foot span").textContent="Обновлено "+stamp(data.generatedAt);
        if(!root.contains(document.activeElement)&&!root.querySelector(".va-tip:not([hidden])"))draw();
      } else draw();
    }catch(error){
      if(ctrl!==current || error.name==="AbortError")return;
      if(quiet&&![401,403].includes(error.status)) {
        const note=root.querySelector(".va-foot span");
        if(note)note.textContent="Не удалось обновить · "+stamp(data.generatedAt);
        return;
      }
      data=null;
      root.innerHTML=`<section class="empty-state"><h2>${error.status===401?"Войдите как администратор":error.status===403?"Нет доступа к редакции":"Не удалось получить статистику"}</h2><p>${error.status===401?'<a class="button primary" href="/api/auth/x?returnTo=%2Fadmin">Войти через X</a>':'<button class="button secondary" data-reload>Повторить</button>'}</p><a class="text-link" href="/editor">В редакцию</a></section>`;
    } finally { if(ctrl===current)root.removeAttribute("aria-busy"); }
  }
  root.addEventListener("click",ev=>{
    const button=ev.target.closest("button"); if(!button)return;
    const d=button.dataset;
    if("reload" in d)return load();
    if("export" in d)return download();
    if(d.tab)tab=d.tab;
    if(d.ops)autoPeriod=d.ops;
    if(d.kind){kind=d.kind;expanded=false;}
    if("expand" in d)expanded=!expanded;
    if(d.order){ascending=d.order===order?!ascending:false;order=d.order;}
    if (d.period)period=d.period;
    history.replaceState(null,"",`/editor?section=analytics&tab=${tab}&period=${period}`);
    if(period!==data.period)return load();
    draw();
    if(d.tab)root.querySelector(".va-tabs").scrollIntoView({block:"nearest"});
  });
  root.addEventListener("change",ev=>{
    if(ev.target.hasAttribute("data-sort")){order=ev.target.value;ascending=false;draw();}
  });
  root.addEventListener("input",ev=>{
    const row=ev.target.closest("[data-budget]"); if(!row)return;
    const amount=key=>Number(row.querySelector(key).value.trim().replace(",","."));
    const balance=amount("[data-balance]"),factor=amount("[data-factor]");
    const usage=data.ops.week[row.dataset.budget];
    const days=usage.days;
    const est=balance*1000000*days/(factor*usage.tokens);
    row.querySelector("output").textContent=balance>0&&factor>0&&Number.isFinite(est)&&days>0?"≈ "+n(est)+" дн.":"—";
  });
  function point(ev){
    const target=ev.target;
    const tip=root.querySelector(".va-tip");if(!tip)return;
    if(!target.hasAttribute("data-point")||ev.type==="focusout"||ev.type==="pointerleave"){tip.hidden=true;return;}
    const i=+target.dataset.point, p=data.series[i];
    tip.hidden=false;
    tip.style.left=`${Math.max(20,Math.min(80,100*i/(data.series.length-1)))}%`;
    tip.textContent=`${p.label} · ${n(p.views)} просм. · ${n(p.visitors)} посет.`;
  }
  ["pointerover","focusin","focusout","pointerleave"].forEach(event=>root.addEventListener(event,point));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&data)load(true);});
  setInterval(()=>{if(!document.hidden && data && !root.hasAttribute("aria-busy") && ["overview","automation"].includes(tab))load(true);},60000);
  load();
})();
