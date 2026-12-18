import { sections, safeURL } from './editorial-store.js';
import {availableAPIPlans, apiAccessPath} from './api-access.js';
import {localPath, tr} from './editorial-language.js';

const contentKinds = new Set(['guide', 'review', 'news', 'tool']);
const pathFor = r => `/${sections[r.kind]}/${r.slug}`;
export const publications = records => records.filter(r => contentKinds.has(r.kind));
export const lastModified = records => records.map(r => r.updatedAt).filter(Boolean).sort().at(-1);

export function collectionSchema(name, description, origin, path, result) {
  return {
    '@type': 'CollectionPage', name, description, url: origin + localPath(path), inLanguage: tr('ru', 'en'),
    mainEntity: {
      '@type': 'ItemList', numberOfItems: result.items.length,
      itemListElement: result.items.map((r, i) => ({
        '@type': 'ListItem', position: result.offset + i + 1,
        name: r.data.title, url: origin + localPath(pathFor(r)),
      })),
    },
  };
}

export function publicationSchema(record, records, origin) {
  const d = record.data, url = origin + localPath(pathFor(record));
  let image = d.cover || d.logo;
  if (!image) {
    for (const match of String(d.body || '').matchAll(/!\[[^\]\n]*\]\(([^\s)]+)\)/g)) {
      try { image = safeURL(match[1]); } catch { continue; }
      if (image) break;
    }
  }
  const categories = records.filter(r => r.kind === 'category' && d.categories.includes(r.id));
  const organization = /^(VYX|Редакция VYX|VYX Editorial Team|VYX Editors)$/i.test(d.author || 'VYX');
  const schema = {
    '@type': record.kind === 'tool' ? 'WebPage' : record.kind === 'news' ? 'NewsArticle' : 'Article',
    name: d.title, description: d.seoDescription || d.summary, url, inLanguage: tr('ru', 'en'),
    datePublished: record.publishedAt, dateModified: record.updatedAt,
    author: organization
      ? {'@type': 'Organization', '@id': origin + '/#organization', name: 'VYX', url: origin + localPath('/about')}
      : {'@type': 'Person', name: d.author},
    publisher: {'@id': origin + '/#organization'},
  };
  if (image) schema.image = new URL(image, origin).href;
  if (record.kind === 'tool') {
    // A catalogue profile describes a service; it is not a software review
    // with an invented price, rating, or a claim that the service is free.
    schema.mainEntity = {'@type': 'Service', name: d.title, description: d.summary, serviceType: d.toolType || tr('AI-сервис', 'AI service')};
  } else {
    schema.headline = d.title;
    schema.mainEntityOfPage = url;
    if (categories.length) schema.articleSection = categories.map(r => r.data.title);
  }
  return schema;
}

export function sitemapEntries(records) {
  const content = publications(records);
  const settings = records.filter(r => r.kind === 'settings');
  const entries = [{path: '/', modified: lastModified([...content, ...settings])}, {path: '/about'}, {path: '/forum'}];
  const plans = availableAPIPlans(records);
  if (plans.length) entries.push({path:apiAccessPath, modified:lastModified(plans)});
  const addCollection = (path, items, record) => {
    if (!items.length) return;
    for (let page = 1; page <= Math.ceil(items.length / 12); page++) {
      entries.push({path: path + (page > 1 ? `?page=${page}` : ''), modified: lastModified([...items, ...(record ? [record] : [])])});
    }
  };
  for (const kind of ['review', 'guide', 'news', 'tool']) addCollection('/' + sections[kind], content.filter(r => r.kind === kind));
  for (const r of content) entries.push({path: pathFor(r), modified: r.updatedAt});
  for (const category of records.filter(r => r.kind === 'category')) {
    addCollection(pathFor(category), content.filter(r => r.data.categories.includes(category.id)), category);
  }
  return entries;
}

export function llmsIndex(records, origin) {
  const line = value => String(value || '').replace(/[\r\n\[\]]/g, ' ').trim();
  const url = path => origin + localPath(path);
  const groups = [
    ['news', tr('Новости', 'AI news')],
    ['guide', tr('Гайды', 'Guides')],
    ['review', tr('Обзоры', 'Reviews')],
    ['tool', tr('Инструменты и сервисы', 'AI tools and services')],
  ];
  const lines = [
    tr('# VYX — нейросети и AI-инструменты', '# VYX — AI news, guides and tools'), '',
    tr('> Новости нейросетей, русскоязычные гайды по ChatGPT и Codex, обзоры ИИ и каталог сервисов.',
       '> AI news, practical guides to ChatGPT and Codex, product reviews and a directory of AI tools.'), '',
    `${tr('Канонический сайт', 'Website')}: ${url('/')}`,
    `${tr('Карта сайта', 'Sitemap')}: ${origin}/sitemap.xml`,
    `RSS: ${url('/feed.xml')}`,
  ];
  for (const [kind, title] of groups) {
    lines.push('', '## ' + title, '', `- [${tr('Все материалы раздела', 'Browse all')}](${url('/' + sections[kind])})`);
    for (const r of records.filter(r => r.kind === kind)) {
      lines.push(`- [${line(r.data.title)}](${url(pathFor(r))}): ${line(r.data.summary)}`);
    }
  }
  if (availableAPIPlans(records).length) {
    lines.push('', tr('## API-доступ', '## API access'), '',
      `- [${tr('Тарифы и подключение API', 'API plans and access')}](${url(apiAccessPath)}): ${tr('модели, стоимость и условия оформления.', 'models, pricing and terms.')}`);
  }
  lines.push('', tr('## О проекте', '## About'), '',
    `- [${tr('О VYX', 'About VYX')}](${url('/about')})`,
    `- [${tr('Партнёрские ссылки', 'Affiliate disclosure')}](${url('/disclosure')})`, '',
    tr('Автор и даты указаны на страницах публикаций. Условия сторонних сервисов описаны в соответствующих материалах.',
       'Each article lists its author and dates. See the relevant articles for the terms of third-party services.'), '');
  return lines.join('\n');
}
