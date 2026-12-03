// Read-only crawl: no admin access, cookies, analytics events or referral clicks.
import assert from 'node:assert/strict';
const base = new URL(process.argv[2] || 'https://joinvyx.com');
const origin = new URL(process.argv[3] || base).origin;
const decode = s => s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
async function request(path, method='GET') {
  const u = new URL(path,base);
  for (let attempt=0;;attempt++) {
    try {return await fetch(u,{method,redirect:'manual',signal:AbortSignal.timeout(20000),headers:{'user-agent':'VYX-SEO-Check/1.0'}});}
    catch(e) {if(attempt)throw e;}
  }
}
const sitemap = await request('/sitemap.xml'); assert.equal(sitemap.status,200);
const xml = await sitemap.text();
const urls = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>decode(m[1]));
assert(urls.length && new Set(urls).size===urls.length,'Sitemap must contain unique URLs');
const titles=new Map(), descriptions=new Map(), links=new Set(), pages=[];
for (const url of urls) {
  const target=new URL(url);assert.equal(target.origin,origin);
  const path=target.pathname+target.search;
  const response=await request(path);assert.equal(response.status,200,`${path}: status`);
  assert(!/noindex/i.test(response.headers.get('x-robots-tag')||''),`${path}: X-Robots-Tag`);
  const html=await response.text();
  const title=decode(html.match(/<title>(.*?)<\/title>/s)?.[1]||'');
  const description=decode(html.match(/name="description" content="([^"]*)"/)?.[1]||'');
  assert(title&&description,`${path}: metadata missing`);
  assert.equal((html.match(/<h1\b/g)||[]).length,1,`${path}: H1`);
  assert.equal(decode(html.match(/rel="canonical" href="([^"]*)"/)?.[1]||''),url,`${path}: canonical`);
  assert(!/<meta name="robots" content="[^"]*noindex/.test(html),`${path}: robots`);
  const graph=JSON.parse(html.match(/type="application\/ld\+json">(.*?)<\/script>/s)?.[1]||'{}')['@graph'];
  assert(graph?.length,`${path}: structured data missing`);
  assert(graph.some(n=>n['@type']==='WebSite')&&graph.some(n=>n['@type']==='Organization'),`${path}: site identity`);
  assert(!titles.has(title),`${path}: duplicate title with ${titles.get(title)}`);titles.set(title,path);
  const previous=descriptions.get(description);
  assert(!previous||new URL(previous,base).pathname===target.pathname,`${path}: duplicate description with ${previous}`);
  descriptions.set(description,path);
  for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
    const raw=decode(match[1]);
    if(raw.startsWith('#')) {assert(html.includes(`id="${raw.slice(1)}"`),`${path}: broken anchor ${raw}`);continue;}
    const dest=new URL(raw,url);
    if(dest.origin!==origin||dest.pathname.startsWith('/go/')||dest.pathname.startsWith('/api/'))continue;
    links.add(dest.pathname+dest.search);
  }
  pages.push({path,title,description});
}
// HEAD avoids downloading media or recording a referral click.
for (const path of links) {
  const response=await request(path,'HEAD');
  assert([200,301,302,304].includes(response.status),`${path}: broken internal link (${response.status})`);
}
for(const path of ['/search','/tools?sort=title','/editor']) {
  const response=await request(path);assert.equal(response.status,200);
  assert.match(await response.text(),/name="robots" content="noindex,follow"/);
}
for(const path of ['/topics','/archive','/news'])assert.equal((await request(path,'HEAD')).status,410,`${path}: old community must remain retired`);
const robots=await request('/robots.txt');assert.equal(robots.status,200);assert((await robots.text()).includes(origin+'/sitemap.xml'));
const llms=await request('/llms.txt');assert.equal(llms.status,200);const ai=await llms.text();
for(const url of urls.filter(u=>/\/(guides|reviews|tools)\/[^/?]+$/.test(u)))assert(ai.includes(url),'Missing publication in llms.txt');
console.log(JSON.stringify({ok:true,indexablePages:pages.length,internalLinksAndAssets:links.size,pages},null,2));
