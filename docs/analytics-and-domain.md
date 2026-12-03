# VYX AI — аналитика и поиск

Актуальная интеграция AI-платформы с 2 декабря 2026 года. Исторический план переноса SocialFi ниже не описывает текущий выпуск.

- Production: https://joinvyx.com, размещение Zomro. Существующие GA4 G-H4RVWMN67F (property 562276552, stream 16267886800) и Яндекс Метрика 114067415 сохранены.
- `server/editorial-analytics.js` читает публичные IDs из analytics-settings.json, с возможными GA4_MEASUREMENT_ID / YANDEX_METRIKA_ID overrides. Только NODE_ENV=production включает интеграцию.
- SSR подключает `public/ai-analytics.js` на публичных страницах; редактор, API и страницы ошибок не подключают счётчики. Production allowlist включает новый файл.
- До выбора посетителя SDK не загружаются. Используется прежний ключ vyx-analytics-consent-v1. Внизу страницы есть «Настройки аналитики»; отказ останавливает новые события.
- GA4 enhanced measurement выключен в кабинете. Приложение отправляет один ручной page_view. Для Метрики используются defer и ручной hit. Webvisor, clickmap, автоматические ссылки в инициализации и рекламная персонализация не включаются. Существующие автоцели в кабинете Метрики оставлены включёнными; для AI-платформы созданы отдельные ручные цели.
- В URL убираются параметры и hash, из referrer сохраняется только origin. Тексты внутреннего поиска не передаются. Число найденных материалов передаётся как result_count.
- События: article_read (30 видимых секунд и половина статьи достигнута), article_save, share_click, code_copy_click, content_search, affiliate_click, rss_open, tool_visit. tool_visit содержит только destination hostname.
- Для полного учёта действий в Метрике нужны восемь целей типа «Целевое событие» с точными идентификаторами: article_read, content_search, affiliate_click, article_save, share_click, code_copy_click, rss_open, tool_visit. Не создавайте дубли существующих целей.
- Событие content_search учитывает непустой текстовый поиск в общем поиске, гайдах, обзорах, инструментах и категориях. Пустая форма не считается поиском; запрос и параметры URL не передаются. Повторное согласие на той же странице не создаёт ещё одно событие.
- В GA4 создана связь существующего VYX Web с подтверждённым Search Console ресурсом https://joinvyx.com/.
- SEO: уникальные описания разделов, fallback SEO для категорий, JSON-LD Article/CollectionPage/WebPage и BreadcrumbList, canonical. Пустые каталоги и поиск noindex; sitemap включает только разделы с публикациями и lastmod материалов. Старый форум остаётся HTTP 410.

После каждого выпуска проверяйте фактические события в текущих отчётах сервисов. Исторический трафик и успешная загрузка SDK сами по себе не доказывают приём событий новой версии. Связь Search Console и отправка sitemap не гарантируют индексацию или место в выдаче.

## Результаты проверки production — 2 декабря 2026

- Выпуск 26b27f9 прошёл 364 теста, deployed-commit совпал, публичный ai-analytics.js отдаёт 200.
- GA4 realtime показал новые AI-заголовки, 3 page_view для главной и двух страниц поиска, content_search — 1. Метрика за 2 декабря показала 1 достижение цели «Поиск по материалам» и 3 просмотра. Это контролируемый тест, не органический рост посещаемости.
- В браузере не обнаружены ошибки CSP/JavaScript на главной при загрузке обоих SDK.
- Search Console повторно принял sitemap.xml со статусом «Успешно», 7 URL. Гайд доступен Googlebot, индексирование разрешено, canonical совпадает, но URL ещё не в индексе («просканирована, но пока не проиндексирована»). Запрос индексирования принят в приоритетную очередь.
- В отчёте поисковой эффективности за доступный период до 30 ноября — 4 показа, 0 кликов, в таблице только запрос vyx (2 показа). Для оценки новых AI-запросов данных ещё нет.
- Метрика успешно связана с существующим подтверждённым сайтом Вебмастера. Дополнительный обход через счётчики отключён и недоступен со стороны Яндекса. Инструмент Sitemap также работает только для чтения, поэтому отправить/переотправить карту в интерфейсе сейчас нельзя. Sitemap указан в публичном robots.txt.
- По автоматическим целям Метрики изменение не выполнено: автоматическая проверка потребовала отдельное подтверждение владельца. Старые автоцели не удалены и не отключены.
- Партнёрских программ пока нет: реальный affiliate_click на production не проверялся. article_read проверен автоматизированным тестом; приём события чтения в кабинетах отдельно не подтверждался.

## Карта тем и запросов

| Страница | Целевая тема |
| --- | --- |
| / | нейросети, обзоры нейросетей, практические гайды |
| /guides | гайды по нейросетям, ChatGPT, Codex |
| /guides/chatgpt-codex-gpt-6-2-guide | ChatGPT и Codex для начинающих, GPT-6.2, работа с Codex |
| /categories/coding | нейросети для программирования |
| /categories/agents | AI-агенты, гайды по AI-агентам |
| /categories/assistants | AI-ассистенты |
| /tools | каталог AI-инструментов (noindex до публикаций) |
| /reviews | обзоры нейросетей (noindex до публикаций) |

Карта основана на фактическом содержимом, без выдуманной частотности или обещания позиций. Текст присылает владелец, новые обзоры для SEO не создаются автоматически.

## Историческая конфигурация до AI-платформы

# VYX analytics and custom domain

All three integrations belong to the existing VYX project. Keep these counters when moving to a custom domain; do not create replacement counters.

- GA4 property: **562276552**; VYX Web stream: **16267886800**; measurement ID: **G-H4RVWMN67F**. Yandex counter: **114067415**.
- Public counter IDs: `analytics-settings.json`; optional Vercel environment overrides: `GA4_MEASUREMENT_ID`, `YANDEX_METRIKA_ID`.
- `scripts/build-analytics.mjs` generates `public/analytics-config.js` at deployment. Tracking is enabled only for production. Local and preview deployments are disabled.
- `public/analytics.js` waits for the visitor's choice before loading all three vendors, measures a fixed list of sections, strips query parameters, sends no room/person/post/receipt IDs, and uses the current origin automatically.
- Analytics choice is saved per browser/origin; Settings → Analytics allows changing it. The admin and OAuth pages do not load analytics.
- GA4 enhanced measurement is disabled. The app sends manual page views. Do not enable automatic form/link/history tracking without reviewing privacy and duplicate views.
- Yandex Webvisor and app-side automatic link/form/click tracking are disabled. A same-counter address allowlist is enabled in Yandex.
- Vercel Web Analytics uses the existing Hobby allowance. Current limit: 50,000 events/month shared across the team and one month of viewable history. No paid upgrade was requested.

## When the user provides the purchased domain

1. Add and verify it in the existing Vercel `vyx-social` project. Update DNS at the registrar using Vercel's current instructions. Wait for DNS and TLS readiness; timing depends on the provider.
2. Choose the canonical domain and redirect its www/apex alternative and the old Vercel alias to it only after testing. Do not remove the working old host early.
3. Update `PUBLIC_APP_URL=https://NEW_DOMAIN` in the Vercel production environment and add `https://NEW_DOMAIN/api/auth/callback/x` to the existing X app callback allowlist. Keep the old callback during migration. Redeploy and verify X sign-in and same-origin requests.
4. GA4: edit the website URL on the existing **VYX Web** stream. Keep its measurement ID and resource. Add old/new domains in cross-domain settings only if both remain separately navigable and session linking is needed; a redirect-only migration does not require a replacement stream.
5. Yandex: change the site address on counter **114067415**, add the new host and required www alternative to its allowed addresses. Keep the previous alias temporarily if it remains usable. Keep the counter ID unchanged.
6. Vercel: analytics stays on this project and its new hostname; no new installation is needed. Select the desired hostname in reports.
7. Verify a real visit and section navigation on the new host after allowing analytics, check all three reports, HTTPS redirects, OAuth, rooms and admin access. Old analytics history remains in the same counters, subject to each service's retention limits. Analytics cookies/consent and the VYX login cookie do not automatically move between unrelated domains; users may need to sign in and choose analytics again.

No source-code replacement or analytics reinstallation is needed merely to change the domain. DNS, ownership verification, provider settings and X callbacks are separate steps; do not promise a literal two-click or instant migration.
