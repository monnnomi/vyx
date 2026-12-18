// Read-only crawl: no admin access, cookies, analytics events or referral clicks.
import assert from 'node:assert/strict';
const base = new URL(process.argv[2] || 'https://joinvyx.com');
const origin = new URL(process.argv[3] || base).origin;
const decode = s => s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
const language = path => path.startsWith('/en/') ? 'en' : 'ru';
const publication = /^(?:\/en)?\/(news|guides|reviews|tools)\/[^/?]+$/;
const byLocale = {ru: {titles:new Map(), descriptions:new Map()}, en: {titles:new Map(), descriptions:new Map()}};

async function request(path, method='GET') {
  const u = new URL(path,base);
  assert.equal(u.origin,base.origin,'Only the requested site may be crawled');
  for (let attempt=0;;attempt++) {
    try {return await fetch(u,{method,redirect:'manual',signal:AbortSignal.timeout(20000),headers:{'user-agent':'VYX-SEO-Check/2.0'}});}
    catch(e) {if(attempt)throw e;}
  }
}
async function read(path) {
  const response = await request(path);
  assert.equal(response.status,200,path + ': status');
  return response.text();
}

function alternates(document) {
  const result = [];
  for (const [tag] of document.matchAll(/<(?:xhtml:)?link\b[^>]*>/g)) {
    const lang = tag.match(/\bhreflang="([^"]+)"/)?.[1];
    if (!lang) continue;
    assert.match(tag,/\brel="alternate"/,'hreflang must be an alternate');
    result.push([lang,decode(tag.match(/\bhref="([^"]*)"/)?.[1] || '')]);
  }
  return result;
}

function checkAlternates(url, entries, known, source) {
  const path = url.slice(origin.length);
  const ru = origin + (language(path) === 'en' ? path.slice(3) : path);
  const en = origin + '/en' + ru.slice(origin.length);
  assert(known.has(ru),url + ': missing original from sitemap');
  if (!known.has(en) && !entries.length) return null;
  assert.equal(entries.length,3,source + ' ' + path + ': missing or duplicate hreflang');
  assert.deepEqual(Object.fromEntries(entries),{ru,en,'x-default':ru},source + ' ' + path + ': hreflang');
  return en;
}

async function sitemapURLs() {
  const xml = await read('/sitemap.xml');
  const rows = [...xml.matchAll(/<url>(.*?)<\/url>/gs)].map(m=>m[1]);
  const urls = rows.map(row=>decode(row.match(/<loc>(.*?)<\/loc>/)?.[1] || ''));
  const known = new Set(urls);
  assert(urls.length && known.size === urls.length,'Sitemap must contain unique URLs');
  assert(known.has(origin + '/') && known.has(origin + '/en/'),'Both language homepages must be in the sitemap');
  for (const [i,url] of urls.entries()) {
    assert.equal(new URL(url).origin,origin);
    const en = checkAlternates(url,alternates(rows[i]),known,'sitemap');
    if (en) assert(known.has(en),en + ': sitemap points to an unpublished translation');
  }
  return known;
}

const urls = await sitemapURLs();
const links = new Set(), pages = [];
const late = new Set(), pending = [];
let pairs = 0;
async function checkPage(url) {
  const target=new URL(url);
  assert.equal(target.origin,origin);
  const path=target.pathname+target.search;
  const lang=language(path);
  const response=await request(path);
  assert.equal(response.status,200,path + ': status');
  assert(!/noindex/i.test(response.headers.get('x-robots-tag')||''),path + ': X-Robots-Tag');
  const html=await response.text();
  const head=html.split('</head>',1)[0];
  const title=decode(head.match(/<title>(.*?)<\/title>/s)?.[1]||'');
  const description=decode(head.match(/name="description" content="([^"]*)"/)?.[1]||'');
  assert(title&&description,path + ': metadata missing');
  assert.equal((html.match(/<h1\b/g)||[]).length,1,path + ': H1');
  assert.equal(head.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1],lang,path + ': html lang');
  const canonicals = [...head.matchAll(/rel="canonical" href="([^"]*)"/g)].map(m=>decode(m[1]));
  assert.deepEqual(canonicals,[url],path + ': canonical');
  assert(!/<meta name="robots" content="[^"]*noindex/.test(head),path + ': robots');
  const graph=JSON.parse(head.match(/type="application\/ld\+json">(.*?)<\/script>/s)?.[1]||'{}')['@graph'];
  assert(graph?.length,path + ': structured data missing');
  assert(graph.some(n=>n['@type']==='WebSite')&&graph.some(n=>n['@type']==='Organization'),path + ': site identity');
  assert.equal(graph[0].inLanguage,lang,path + ': schema language');
  assert.equal(graph[0].url,url,path + ': schema URL');
  if (['Article','NewsArticle'].includes(graph[0]['@type']))
    assert.equal(graph[0].mainEntityOfPage,url,path + ': article URL');

  // Both pages of a pair must advertise the same three URLs. Do not invent
  // an English page while its source is still waiting in the translation queue.
  const en=checkAlternates(url,alternates(head),urls,'HTML');
  if (en) {
    if (!urls.has(en)) late.add(en);
    if (lang==='en') pairs++;
  } else if (publication.test(path)) pending.push(path);

  const {titles,descriptions}=byLocale[lang];
  assert(!titles.has(title),path + ': duplicate title with ' + titles.get(title));
  titles.set(title,path);
  const previous=descriptions.get(description);
  assert(!previous||new URL(previous,base).pathname===target.pathname,path + ': duplicate description with ' + previous);
  descriptions.set(description,path);
  for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const raw=decode(match[1]);
    if(raw.startsWith('#')) {assert(html.includes('id="'+raw.slice(1)+'"'),path + ': broken anchor ' + raw);continue;}
    const dest=new URL(raw,url);
    if(dest.origin!==origin||dest.pathname.startsWith('/go/')||dest.pathname.startsWith('/api/'))continue;
    links.add(dest.pathname+dest.search);
  }
  pages.push({path,lang,title,description});
}
for(const url of urls) await checkPage(url);
// A translation can become public between fetching the sitemap and reading
// the article. Check the new counterpart against a fresh map and crawl it too.
if (late.size) {
  const fresh = await sitemapURLs();
  for (const url of late) {
    assert(fresh.has(url),url + ': hreflang target missing from sitemap');
    urls.add(url);
    await checkPage(url);
  }
}

// HEAD avoids downloading media or recording a referral click.
for (const path of links) {
  const response=await request(path,'HEAD');
  assert([200,301,302,304].includes(response.status),path + ': broken internal link (' + response.status + ')');
}
for (const path of ['/search','/en/search','/tools?sort=title','/en/tools?sort=title','/editor'])
  assert.match(await read(path),/name="robots" content="noindex,follow"/,path);
for(const path of ['/topics','/archive']) assert.equal((await request(path,'HEAD')).status,410,path + ': old community must remain retired');
assert((await read('/robots.txt')).includes(origin+'/sitemap.xml'));

const feeds={};
for(const lang of ['ru','en']) {
  const prefix=lang==='en' ? '/en' : '';
  const publications=pages.filter(page=>page.lang===lang&&publication.test(page.path));
  const index=await read(prefix+'/llms.txt');
  for(const {path} of publications) assert(index.includes(']('+origin+path+')'),path + ': missing from llms.txt');
  const feed=await read(prefix+'/feed.xml');
  assert.equal(feed.match(/<language>([^<]+)<\/language>/)?.[1],lang,prefix + '/feed.xml: language');
  const items=[...feed.matchAll(/<item>(.*?)<\/item>/gs)].map(m=>m[1]);
  const seen=new Set();
  for(const item of items) {
    const link=decode(item.match(/<link>([^<]*)<\/link>/)?.[1]||'');
    assert.match(link,/^https?:\/\//,'RSS article URL missing');
    const target=new URL(link);
    assert.equal(target.origin,origin);
    assert.equal(language(target.pathname),lang,link + ': wrong RSS language');
    assert(/^\/(?:en\/)?(?:news|guides|reviews)\/[^/]+$/.test(target.pathname),link + ': unexpected RSS content type');
    assert.equal(decode(item.match(/<guid[^>]*>([^<]*)<\/guid>/)?.[1]||''),link,link + ': RSS GUID');
    assert(!seen.has(link),link + ': duplicate RSS item');
    seen.add(link);
  }
  if (publications.some(p=>!p.path.startsWith(prefix+'/tools/'))) assert(items.length,prefix + '/feed.xml: empty RSS feed');
  feeds[lang]={articles:items.length,publications:publications.length,indexablePages:byLocale[lang].titles.size};
}
console.log(JSON.stringify({ok:true,indexablePages:pages.length,internalLinksAndAssets:links.size,pairs,pending,feeds,pages},null,2));
