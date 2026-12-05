import {esc} from './editorial-markdown.js';

export const apiAccessPath = '/api-access';
export const apiBillingModes = {
  usage: 'Оплата по использованию',
  balance: 'Пополнение баланса',
  package: 'Пакет токенов',
  subscription: 'Подписка на API',
};

// Drafts and incomplete offers must never become purchase buttons.
export function availableAPIPlans(records) {
  return records.filter(r => r.kind === 'api-plan' && r.data.active !== false &&
    (r.status === 'published' || (r.status === 'scheduled' && Date.parse(r.publishedAt) <= Date.now())) &&
    r.data.apiModel && r.data.price && r.data.apiPriceUnit && r.data.apiDelivery && r.data.terms && /^https:\/\//.test(r.data.officialURL || ''))
    .sort((a,b) => (a.data.order || 0) - (b.data.order || 0));
}

export function apiAccessPage(records) {
  const plans = availableAPIPlans(records), ready = plans.length > 0;
  const title = ready ? 'API-токены и доступ к нейросетям | VYX' : 'API-доступ для AI-проектов | VYX';
  const description = ready
    ? 'API-доступ для ботов, приложений и AI-агентов: доступные модели, цены, единицы расчёта и условия подключения.'
    : 'Будущий раздел API-доступа VYX: тарифы, модели и условия подключения для ботов, приложений и AI-агентов. Готовим запуск.';
  const offers = plans.map(r => {
    const d = r.data;
    return `<article class="api-plan"><p class="eyebrow">${esc(apiBillingModes[d.apiBillingMode] || apiBillingModes.usage)}</p><h3>${esc(d.title)}</h3><p class="api-model">${esc(d.apiModel)}</p>${d.summary ? `<p>${esc(d.summary)}</p>` : ''}<div class="api-plan-price">${esc(d.price)}<small>${esc(d.apiPriceUnit || 'Условия расчёта указаны ниже')}</small></div>${d.apiDelivery ? `<p>${esc(d.apiDelivery)}</p>` : ''}<details><summary>Условия тарифа</summary><p class="api-terms">${esc(d.terms)}</p></details><a class="button primary" href="${esc(d.officialURL)}" rel="noopener noreferrer">Перейти к оформлению</a></article>`;
  }).join('');
  return {title, description, ready, schema: {'@type':'WebPage',name:'API-доступ VYX',description}, body:
    `<div class="page-container api-access-page"><section class="api-hero"><div><p class="eyebrow">VYX / API-доступ</p><p class="api-launch-label">${ready ? 'Тарифы и подключение' : 'Готовим запуск'}</p><h1>API для ваших<br>AI-проектов</h1><p class="lead">От первого бота до рабочего AI-сервиса. Выбирайте доступ к моделям по задаче, стоимости токенов и условиям использования.</p><div class="api-hero-actions"><a class="button primary" href="#api-plans">${ready ? 'Посмотреть тарифы' : 'О запуске'}</a><a class="button secondary" href="#api-how">Как это работает</a></div></div><aside class="api-blueprint" aria-label="Схема использования API"><p class="eyebrow">Один рабочий процесс</p><div class="api-blueprint-flow"><span>Ваше приложение</span><span class="api-blueprint-core">API</span><span>AI-модель</span></div><div class="api-token-legend"><div><span>Вход</span><p>Запрос и контекст</p></div><div><span>Выход</span><p>Ответ модели</p></div></div><p class="muted">Токены помогают измерять объём текста, который модель обрабатывает и создаёт.</p></aside></section>
    <section class="section api-use-cases"><div class="section-heading"><div><p class="eyebrow">Под вашу задачу</p><h2>Что вы хотите построить?</h2></div></div><div class="api-scenarios"><article><span aria-hidden="true">⌘</span><h3>Бот или ассистент</h3><p>Ответы на вопросы, работа с документами и помощь пользователям.</p></article><article><span aria-hidden="true">{ }</span><h3>Приложение с ИИ</h3><p>Генерация текста и обработка данных внутри вашего продукта.</p></article><article><span aria-hidden="true">✳</span><h3>AI-агент</h3><p>Многошаговые задачи с учётом расхода на каждое обращение к модели.</p></article></div></section>
    <section class="section" id="api-plans"><div class="section-heading"><div><p class="eyebrow">Модели и стоимость</p><h2>${ready ? 'Выберите подходящий тариф' : 'Тарифы появятся к запуску'}</h2><p>Сравнивайте цену вместе с единицей расчёта, лимитами и способом получения доступа.</p></div></div>${ready ? `<div class="api-plans">${offers}</div>` : `<div class="api-coming-soon"><div class="api-coming-symbol" aria-hidden="true">{ API }</div><div><h3>Продажи пока не открыты</h3><p>Перед запуском здесь появятся доступные модели, цены и условия подключения.</p><p class="muted">Следить за открытием можно на этой странице.</p></div></div>`}</section>
    <section class="section" id="api-how"><div class="section-heading"><div><p class="eyebrow">Подключение</p><h2>От тарифа к вашему проекту</h2></div></div><ol class="api-steps"><li><h3>Сравните условия</h3><p>Выберите модель и формат оплаты. Проверьте стоимость и объём доступа в карточке тарифа.</p></li><li><h3>Откройте оформление</h3><p>Кнопка в опубликованном тарифе ведёт на страницу оформления с условиями покупки.</p></li><li><h3>Получите доступ</h3><p>Способ выдачи, сроки и порядок подключения указываются в условиях выбранного тарифа.</p></li></ol></section>
    <section class="section api-faq"><div class="section-heading"><div><p class="eyebrow">Перед подключением</p><h2>Частые вопросы</h2></div></div><details><summary>Что такое API-токены?</summary><p>Это единицы, на которые модель разбивает текст. Запрос, история диалога и ответ могут расходовать токены; стоимость зависит от модели и условий тарифа.</p></details><details><summary>Чем API отличается от подписки на чат?</summary><p>API используют для подключения модели к своему боту, приложению или автоматизации. Подписка на чат и API-доступ имеют собственные условия и лимиты; состав выбранного предложения указан в тарифе.</p></details><details><summary>Как сравнивать стоимость?</summary><p>Смотрите на единицу расчёта: сумму пополнения, объём пакета или период подписки. При оплате по использованию отдельно учитывайте цену входных и выходных токенов, кеширование и платные инструменты.</p></details><details><summary>Где посмотреть условия выдачи и поддержки?</summary><p>В каждой карточке есть раздел «Условия тарифа». До оформления в нём должны быть указаны лимиты, способ получения доступа и порядок обращения за помощью.</p></details></section><section class="api-reading"><h2>Разобраться в расходах и возможностях</h2><a href="/news/openai-pamyat-agentov-rashody-api-sdk">Как учитывать расходы OpenAI API и себестоимость агента</a><a href="/guides/claude-kak-polzovatsya-vybor-modeli">Claude: выбор модели и отличие API от подписки</a></section></div>`};
}
