import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withLanguage} from '../server/editorial-language.js';
import {collectionSchema, publicationSchema, sitemapEntries, llmsIndex} from '../server/editorial-seo.js';
import {apiAccessPage} from '../server/api-access.js';
import {markdown} from '../server/editorial-markdown.js';

const origin = 'https://joinvyx.com';
const article = {
  kind: 'news', slug: 'model-update', status: 'published',
  data: {
    title: 'Model update', summary: 'A new version is available.', author: 'VYX',
    body: '![Diagram](/editorial-media/diagram.png)', categories: ['coding'],
  },
};
const category = {id: 'coding', kind: 'category', slug: 'coding', data: {title: 'Coding'}};

test('English schema and llms.txt point to localized pages while media, publisher identity and the sitemap remain shared', async () => {
  const records = [article, category];
  const paths = sitemapEntries(records);
  const ru = publicationSchema(article, records, origin);
  await withLanguage('en', () => {
    const news = publicationSchema(article, records, origin);
    assert.equal(news['@type'], 'NewsArticle');
    assert.equal(news.inLanguage, 'en');
    assert.equal(news.url, origin + '/en/news/model-update');
    assert.equal(news.mainEntityOfPage, news.url);
    assert.equal(news.image, origin + '/editorial-media/diagram.png');
    assert.equal(news.author.url, origin + '/en/about');
    assert.deepEqual(news.publisher, ru.publisher);
    assert.deepEqual(news.articleSection, ['Coding']);
    const collection = collectionSchema('News', 'Updates', origin, '/news?page=2', {items: [article], offset: 12});
    assert.equal(collection.inLanguage, 'en');
    assert.equal(collection.url, origin + '/en/news?page=2');
    assert.equal(collection.mainEntity.itemListElement[0].url, news.url);
    assert.equal(collection.mainEntity.itemListElement[0].position, 13);
    const tool = publicationSchema({...article, kind: 'tool'}, records, origin);
    assert.equal(tool.mainEntity.serviceType, 'AI service');
    const index = llmsIndex(records, origin);
    for (const path of ['/en/news/model-update', '/en/feed.xml', '/en/about', '/sitemap.xml'])
      assert.ok(index.includes(origin + path), path);
    assert.doesNotMatch(index, /[а-яё]|\/en\/en\//i);
    assert.deepEqual(sitemapEntries(records), paths);
  });
  assert.equal(ru.inLanguage, 'ru');
  assert.equal(ru.url, origin + '/news/model-update');
  assert.deepEqual(publicationSchema(article, records, origin), ru);
});

test('English Markdown localizes internal links and labels without changing code, assets, sources or partner destinations', async () => {
  const source = [
    '[Here](/guides/example?ref=test&n=2#section-1)',
    '[Home](https://joinvyx.com/news) [English](/en/reviews)',
    '[Source](https://joinvyx.com.example.test/news) [Service](partner:demo)',
    '[Bad](javascript:alert) [Bad](//other.invalid/news)',
    '![Figure](/editorial-media/chart.png)',
    '[video](/editorial-media/video.mp4)',
    '```js', 'const url = "/guides/example";', '```',
    '| Model |', '| --- |', '| Demo |',
  ].join('\n');
  const options = {partnerLink: () => ({href: '/go/demo?source=post'})};
  await withLanguage('en', () => {
    const {html} = markdown(source, options);
    assert.ok(html.includes('href="/en/guides/example?ref=test&amp;n=2#section-1"'));
    assert.ok(html.includes('href="https://joinvyx.com/en/news"'));
    assert.ok(html.includes('href="/en/reviews"'));
    assert.ok(html.includes('href="https://joinvyx.com.example.test/news"'));
    assert.ok(html.includes('href="/go/demo?source=post" rel="sponsored nofollow noopener"'));
    assert.ok(html.includes('src="/editorial-media/chart.png"'));
    assert.ok(html.includes('src="/editorial-media/video.mp4"'));
    assert.ok(html.includes('&quot;/guides/example&quot;'));
    assert.doesNotMatch(html, /[а-яё]|javascript:|other\.invalid|\/en\/en\//i);
  });
  const {html} = markdown(source, options);
  assert.ok(html.includes('href="/guides/example?ref=test&amp;n=2#section-1"'));
  assert.ok(html.includes('href="https://joinvyx.com/news"'));
  assert.match(html, /Копировать/);
});

test('English API access page preserves availability and checkout rules for published plans', async () => {
  const plan = {
    kind: 'api-plan', status: 'published',
    data: {
      title: 'Test <plan>', apiBillingMode: 'balance', apiModel: 'Example',
      price: '10', apiPriceUnit: 'per top-up', apiDelivery: 'Order page', terms: 'Example terms',
      officialURL: 'https://example.test/checkout',
    },
  };
  await withLanguage('en', () => {
    for (const item of [{...plan, status: 'draft'}, {...plan, data: {...plan.data, active: false}}, {...plan, data: {...plan.data, price: ''}}]) {
      const page = apiAccessPage([item]);
      assert.equal(page.ready, false);
      assert.match(page.body, /Coming soon/);
      assert.doesNotMatch(page.body, /example\.test|[а-яё]/i);
      assert.doesNotMatch(llmsIndex([item], origin), /api-access/);
    }
    const page = apiAccessPage([plan, {...article, kind:'guide', slug:'claude-kak-polzovatsya-vybor-modeli'}]);
    assert.equal(page.ready, true);
    assert.equal(page.schema.inLanguage, 'en');
    assert.doesNotMatch(page.body + page.title + page.description, /[а-яё]/i);
    assert.match(page.body, /Balance top-up/);
    assert.match(page.body, /Test &lt;plan&gt;/);
    assert.match(page.body, /href="https:\/\/example\.test\/checkout"/);
    assert.match(page.body, /href="\/en\/guides\//);
    assert.doesNotMatch(page.body, /href="\/en\/news\//);
    assert.match(llmsIndex([plan], origin), /\/en\/api-access/);
  });
});
