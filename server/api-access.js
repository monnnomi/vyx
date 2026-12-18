import {esc} from './editorial-markdown.js';
import {localPath, tr} from './editorial-language.js';
import {sections} from './editorial-store.js';

export const apiAccessPath = '/api-access';
export const apiBillingModes = {
  usage: 'Оплата по использованию',
  balance: 'Пополнение баланса',
  package: 'Пакет токенов',
  subscription: 'Подписка на API',
};
const englishBillingModes = {
  usage: 'Pay as you go',
  balance: 'Balance top-up',
  package: 'Token bundle',
  subscription: 'API subscription',
};

// Drafts and incomplete offers must never become purchase buttons.
export function availableAPIPlans(records) {
  return records.filter(r => r.kind === 'api-plan' && r.data.active !== false &&
    (r.status === 'published' || (r.status === 'scheduled' && Date.parse(r.publishedAt) <= Date.now())) &&
    r.data.apiModel && r.data.price && r.data.apiPriceUnit && r.data.apiDelivery && r.data.terms && /^https:\/\//.test(r.data.officialURL || ''))
    .sort((a,b) => (a.data.order || 0) - (b.data.order || 0));
}

function planCard({data: d}) {
  const mode = Object.hasOwn(apiBillingModes, d.apiBillingMode) ? d.apiBillingMode : 'usage';
  return `<article class="api-plan">
    <p class="eyebrow">${tr(apiBillingModes[mode], englishBillingModes[mode])}</p>
    <h3>${esc(d.title)}</h3><p class="api-model">${esc(d.apiModel)}</p>
    ${d.summary ? `<p>${esc(d.summary)}</p>` : ''}
    <div class="api-plan-price">${esc(d.price)}<small>${esc(d.apiPriceUnit)}</small></div>
    <p>${esc(d.apiDelivery)}</p>
    <details><summary>${tr('Условия тарифа', 'Plan terms')}</summary><p class="api-terms">${esc(d.terms)}</p></details>
    <a class="button primary" href="${esc(d.officialURL)}" rel="noopener noreferrer">${tr('Перейти к оформлению', 'Continue to checkout')}</a>
  </article>`;
}

function introduction(ready) {
  return `<section class="api-hero">
    <div><p class="eyebrow">VYX / ${tr('API-доступ', 'API access')}</p>
      <p class="api-launch-label">${ready ? tr('Тарифы и подключение', 'Plans and pricing') : tr('Готовим запуск', 'Coming soon')}</p>
      <h1>${tr('API для ваших<br>AI-проектов', 'API access for<br>your AI projects')}</h1>
      <p class="lead">${tr(
        'От первого бота до рабочего AI-сервиса. Выбирайте доступ к моделям по задаче, стоимости токенов и условиям использования.',
        'Whether you’re building your first bot or running an AI service, compare models by task, token cost and terms of use.')}</p>
      <div class="api-hero-actions">
        <a class="button primary" href="#api-plans">${ready ? tr('Посмотреть тарифы', 'View plans') : tr('О запуске', 'Launch details')}</a>
        <a class="button secondary" href="#api-how">${tr('Как это работает', 'How it works')}</a>
      </div>
    </div>
    <aside class="api-blueprint" aria-label="${tr('Схема использования API', 'How an API request works')}">
      <p class="eyebrow">${tr('Один рабочий процесс', 'From request to response')}</p>
      <div class="api-blueprint-flow"><span>${tr('Ваше приложение', 'Your app')}</span><span class="api-blueprint-core">API</span><span>${tr('AI-модель', 'AI model')}</span></div>
      <div class="api-token-legend">
        <div><span>${tr('Вход', 'Input')}</span><p>${tr('Запрос и контекст', 'Prompt and context')}</p></div>
        <div><span>${tr('Выход', 'Output')}</span><p>${tr('Ответ модели', 'Model response')}</p></div>
      </div>
      <p class="muted">${tr('Токены помогают измерять объём текста, который модель обрабатывает и создаёт.', 'Tokens measure how much text a model reads and generates.')}</p>
    </aside>
  </section>`;
}

function sectionHeading(label, heading, subtitle = '') {
  return `<div class="section-heading"><div><p class="eyebrow">${label}</p><h2>${heading}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div></div>`;
}

function useCases() {
  const cases = [
    ['⌘', tr('Бот или ассистент', 'Bot or assistant'), tr('Ответы на вопросы, работа с документами и помощь пользователям.', 'Answer questions, work with documents and help users.')],
    ['{ }', tr('Приложение с ИИ', 'AI application'), tr('Генерация текста и обработка данных внутри вашего продукта.', 'Generate text and process data in your product.')],
    ['✳', tr('AI-агент', 'AI agent'), tr('Многошаговые задачи с учётом расхода на каждое обращение к модели.', 'Run multi-step tasks and track the cost of each model call.')],
  ];
  return `<section class="section api-use-cases">
    ${sectionHeading(tr('Под вашу задачу', 'Use cases'), tr('Что вы хотите построить?', 'What do you want to build?'))}
    <div class="api-scenarios">${cases.map(([icon, title, text]) =>
      `<article><span aria-hidden="true">${icon}</span><h3>${title}</h3><p>${text}</p></article>`).join('')}</div>
  </section>`;
}

function pricing(plans) {
  const heading = plans.length ? tr('Выберите подходящий тариф', 'Choose a plan') : tr('Тарифы появятся к запуску', 'Plans will be available at launch');
  const subtitle = tr(
    'Сравнивайте цену вместе с единицей расчёта, лимитами и способом получения доступа.',
    'Compare prices, billing units, usage limits and how you’ll get access.');
  return `<section class="section" id="api-plans">
    ${sectionHeading(tr('Модели и стоимость', 'Models and pricing'), heading, subtitle)}
    ${plans.length ? `<div class="api-plans">${plans.map(planCard).join('')}</div>` :
      `<div class="api-coming-soon"><div class="api-coming-symbol" aria-hidden="true">{ API }</div>
        <div><h3>${tr('Продажи пока не открыты', 'Sales haven’t started yet')}</h3>
          <p>${tr('Перед запуском здесь появятся доступные модели, цены и условия подключения.', 'We’ll list available models, prices and access terms here before launch.')}</p>
          <p class="muted">${tr('Следить за открытием можно на этой странице.', 'Check this page for launch updates.')}</p>
        </div>
      </div>`}
  </section>`;
}

function steps() {
  const items = [
    [tr('Сравните условия', 'Compare plans'), tr(
      'Выберите модель и формат оплаты. Проверьте стоимость и объём доступа в карточке тарифа.',
      'Choose a model and billing method. Check the price and usage allowance on the plan card.')],
    [tr('Откройте оформление', 'Go to checkout'), tr(
      'Кнопка в опубликованном тарифе ведёт на страницу оформления с условиями покупки.',
      'Use the button on the plan card to review the purchase terms at checkout.')],
    [tr('Получите доступ', 'Get access'), tr(
      'Способ выдачи, сроки и порядок подключения указываются в условиях выбранного тарифа.',
      'The plan terms explain when and how you’ll get access and how to set it up.')],
  ];
  return `<section class="section" id="api-how">
    ${sectionHeading(tr('Подключение', 'Getting started'), tr('От тарифа к вашему проекту', 'How to get API access'))}
    <ol class="api-steps">${items.map(([title, text]) => `<li><h3>${title}</h3><p>${text}</p></li>`).join('')}</ol>
  </section>`;
}

function faq() {
  const items = [
    [tr('Что такое API-токены?', 'What are API tokens?'), tr(
      'Это единицы, на которые модель разбивает текст. Запрос, история диалога и ответ могут расходовать токены; стоимость зависит от модели и условий тарифа.',
      'Tokens are the units a model splits text into. Your prompt, conversation history and the response can all count toward token usage. The cost depends on the model and your plan.')],
    [tr('Чем API отличается от подписки на чат?', 'How does API access differ from a chat subscription?'), tr(
      'API используют для подключения модели к своему боту, приложению или автоматизации. Подписка на чат и API-доступ имеют собственные условия и лимиты; состав выбранного предложения указан в тарифе.',
      'An API connects a model to your bot, app or automation. API access and chat subscriptions have separate terms and limits. Check the plan for details of what’s included.')],
    [tr('Как сравнивать стоимость?', 'How do I compare prices?'), tr(
      'Смотрите на единицу расчёта: сумму пополнения, объём пакета или период подписки. При оплате по использованию отдельно учитывайте цену входных и выходных токенов, кеширование и платные инструменты.',
      'Compare the top-up amount, bundle size or subscription period. With usage-based billing, check the separate rates for input and output tokens, caching and paid tools.')],
    [tr('Где посмотреть условия выдачи и поддержки?', 'Where can I find access and support details?'), tr(
      'В каждой карточке есть раздел «Условия тарифа». До оформления в нём должны быть указаны лимиты, способ получения доступа и порядок обращения за помощью.',
      'Open “Plan terms” on each card. Before you buy, check the limits, how you’ll get access and how to contact support.')],
  ];
  return `<section class="section api-faq">
    ${sectionHeading(tr('Перед подключением', 'Before you start'), tr('Частые вопросы', 'Frequently asked questions'))}
    ${items.map(([question, answer]) => `<details><summary>${question}</summary><p>${answer}</p></details>`).join('')}
  </section>`;
}

function reading(records) {
  const articles = [
    ['news', 'openai-pamyat-agentov-rashody-api-sdk', tr('Как учитывать расходы OpenAI API и себестоимость агента', 'How to track OpenAI API spending and the cost of running an agent')],
    ['guide', 'claude-kak-polzovatsya-vybor-modeli', tr('Claude: выбор модели и отличие API от подписки', 'Choosing a Claude model and comparing API access with a subscription')],
  ].filter(([kind, slug]) => records.some(r => r.kind === kind && r.slug === slug));
  if (!articles.length) return '';
  return `<section class="api-reading">
    <h2>${tr('Разобраться в расходах и возможностях', 'Learn about API costs and capabilities')}</h2>
    ${articles.map(([kind, slug, label]) => `<a href="${localPath('/' + sections[kind] + '/' + slug)}">${label}</a>`).join('')}
  </section>`;
}

export function apiAccessPage(records) {
  const plans = availableAPIPlans(records), ready = plans.length > 0;
  const title = ready
    ? tr('API-токены и доступ к нейросетям | VYX', 'AI API tokens and model access plans | VYX')
    : tr('API-доступ для AI-проектов | VYX', 'API access for AI projects | VYX');
  const description = ready
    ? tr('API-доступ для ботов, приложений и AI-агентов: доступные модели, цены, единицы расчёта и условия подключения.',
         'Compare AI API plans for bots, apps and agents. Check available models, token prices, billing units and access terms.')
    : tr('Будущий раздел API-доступа VYX: тарифы, модели и условия подключения для ботов, приложений и AI-агентов. Готовим запуск.',
         'VYX is preparing to launch API access for bots, apps and AI agents. Find upcoming plans, models and access terms here.');
  return {
    title, description, ready,
    schema: {'@type': 'WebPage', name: tr('API-доступ VYX', 'VYX API access'), description, inLanguage: tr('ru', 'en')},
    body: `<div class="page-container api-access-page">${introduction(ready)}${useCases()}${pricing(plans)}${steps()}${faq()}${reading(records)}</div>`,
  };
}
