import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {createEditorialStore} from '../server/editorial-store.js';
import {createEditorialHandler} from '../server/editorial.js';
import {createStandaloneServer} from '../server/standalone.js';
const source=await readFile(new URL('../public/ai-analytics.js',import.meta.url),'utf8');
function browser({saved,enabled=true,path='/guides/public-guide',article=true,query='PRIVATE-QUERY',searchForm=['/search','/guides','/reviews','/news','/tools'].includes(path)||path.startsWith('/categories/')}={}){
 const nodes=new Map(),scripts=[],events={},documentEvents={},timers=[];
 const storage=new Map(saved?[['vyx-analytics-consent-v1',saved]]:[]);
 const location=new URL('https://joinvyx.com'+path+'?code=AUTH-SECRET#PRIVATE-FRAGMENT');
 if(query!==null)location.searchParams.set('q',query);
 const articleNode={getBoundingClientRect:()=>({top:100,height:1000}),contains:()=>true};
 const document={title:'Публичный гайд',visibilityState:'visible',referrer:'https://x.com/private-person?token=SECRET',
  getElementById:id=>id==='vyx-analytics-config'?{textContent:JSON.stringify({enabled,googleMeasurementId:'G-TEST1234',yandexCounterId:'114067415'})}:nodes.get(id),
  querySelector:selector=>selector==='link[rel="canonical"]'?{href:location.origin+path}:selector==='.article-content'&&article?articleNode:selector==='form[role="search"]'&&searchForm?{}:null,
  querySelectorAll:()=>[1,2,3],
  createElement:()=>({dataset:{},setAttribute(){},remove(){nodes.delete(this.id);}}),
  body:{appendChild(el){nodes.set(el.id,el);}},head:{appendChild(el){scripts.push(el);}},
  addEventListener(name,fn){documentEvents[name]=fn;},
 };
 const window={innerHeight:800,addEventListener(name,fn){events[name]=fn;}};
 runInNewContext(source,{window,document,location,URL,Date,Set,Number,Object,JSON,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval:fn=>timers.push(fn)});
 const choose=value=>documentEvents.click({target:{closest:selector=>selector==='[data-ai-consent]'?{dataset:{aiConsent:value}}:null}});
 const ready=()=>scripts.forEach(s=>s.onload());
 const views=()=>({google:(window.dataLayer||[]).filter(a=>a[0]==='event'&&a[1]==='page_view'),yandex:(window.ym?.a||[]).filter(a=>a[1]==='hit')});
 const goals=name=>({google:(window.dataLayer||[]).filter(a=>a[0]==='event'&&a[1]===name),yandex:(window.ym?.a||[]).filter(a=>a[1]==='reachGoal'&&a[2]===name)});
 return {nodes,scripts,document,window,choose,ready,views,goals,tick:n=>{for(let i=0;i<n;i++)timers.forEach(fn=>fn());}};
}
test('AI analytics is opt-in, keeps exact counters and public page paths, and stops after withdrawal',()=>{
 const b=browser();assert.equal(b.scripts.length,0);assert.ok(b.nodes.has('ai-analytics-consent'));
 b.choose('denied');assert.equal(b.scripts.length,0);
 b.choose('granted');assert.equal(b.scripts.length,2);b.ready();
 for(const views of Object.values(b.views()))assert.equal(views.length,1);
 assert.equal(b.views().google[0][2].page_location,'https://joinvyx.com/guides/public-guide');
 assert.equal(b.views().google[0][2].page_referrer,'https://x.com/');
 const config=b.window.dataLayer.find(a=>a[0]==='config')[2];assert.equal(config.send_page_view,false);assert.equal(config.allow_google_signals,false);
 const ymInit=b.window.ym.a.find(a=>a[1]==='init')[2];assert.equal(ymInit.defer,true);assert.equal(ymInit.webvisor,false);assert.equal(ymInit.ecommerce,false);
 b.choose('granted');for(const views of Object.values(b.views()))assert.equal(views.length,1);
 assert.doesNotMatch(JSON.stringify(b.views()),/PRIVATE|SECRET|private-person/);
 b.choose('denied');b.tick(40);for(const views of Object.values(b.views()))assert.equal(views.length,1);
 assert.equal(b.window['ga-disable-G-TEST1234'],true);assert.ok(b.window.ym.a.some(a=>a[1]==='destruct'));
});
test('analytics never loads in previews or editor; late vendor callbacks cannot send after a decline',()=>{
 for(const options of [{enabled:false},{path:'/editor'},{path:'/api/editorial'}]){
  const b=browser({...options,saved:'granted'});assert.equal(b.scripts.length,0);assert.equal(b.nodes.size,0);
 }
 const b=browser({saved:'granted'});b.choose('denied');b.ready();for(const views of Object.values(b.views()))assert.equal(views.length,0);
});
test('search does not export query text; article reading needs visible time and sufficient progress',()=>{
 const search=browser({saved:'granted',path:'/search',article:false});search.ready();search.choose('granted');
 for(const goals of Object.values(search.goals('content_search')))assert.equal(goals.length,1);
 assert.equal(search.goals('content_search').google[0][2].result_count,3);
 assert.doesNotMatch(JSON.stringify(search.window.dataLayer)+JSON.stringify(search.window.ym.a),/PRIVATE|SECRET|private-person/);
 const b=browser({saved:'granted'});b.ready();b.document.visibilityState='hidden';b.tick(40);
 for(const goals of Object.values(b.goals('article_read')))assert.equal(goals.length,0);
 b.document.visibilityState='visible';b.tick(29);for(const goals of Object.values(b.goals('article_read')))assert.equal(goals.length,0);
 b.tick(20);for(const goals of Object.values(b.goals('article_read')))assert.equal(goals.length,1);
});
test('submitted searches in every catalogue and category reach both counters once without exporting the query',()=>{
 for(const path of ['/search','/guides','/reviews','/news','/tools','/categories/coding']){
  const b=browser({saved:'granted',path,article:false});
  for(const goals of Object.values(b.goals('content_search')))assert.equal(goals.length,0);
  b.ready();b.choose('granted');
  for(const goals of Object.values(b.goals('content_search')))assert.equal(goals.length,1,path);
  assert.equal(b.goals('content_search').google[0][2].result_count,3);
  assert.doesNotMatch(JSON.stringify(b.window.dataLayer)+JSON.stringify(b.window.ym.a),/PRIVATE|SECRET|private-person/);
 }
 for(const query of [null,'','   ']){
  const b=browser({saved:'granted',path:'/guides',article:false,query});b.ready();
  for(const goals of Object.values(b.goals('content_search')))assert.equal(goals.length,0);
 }
 const article=browser({saved:'granted',path:'/guides/public-guide'});article.ready();
 for(const goals of Object.values(article.goals('content_search')))assert.equal(goals.length,0);
 const declined=browser({saved:'denied',path:'/tools',article:false});
 assert.equal(declined.scripts.length,0);for(const goals of Object.values(declined.goals('content_search')))assert.equal(goals.length,0);
});
test('SEO metadata is unique, empty sections wait for content, schemas and consent scripts respect page visibility',async t=>{
 const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
 const root=await mkdtemp(join(tmpdir(),'vyx-seo-'));const store=createEditorialStore(root);
 const editorial=createEditorialHandler({directory:root,store});
 const server=createStandaloneServer({editorial,handlers:{}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await new Promise(r=>server.close(r));store.close();await rm(root,{recursive:true,force:true});if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;});
 const base='http://127.0.0.1:'+server.address().port;
 const get=async path=>{const r=await fetch(base+path);return {response:r,html:await r.text()};};
 for(const path of ['/reviews','/guides','/news','/tools']){const {html}=await get(path);assert.match(html,/noindex,follow/);assert.match(html,/id="vyx-analytics-config"/);assert.match(html,/ai-analytics\.js/);}
 const before=(await get('/sitemap.xml')).html;assert.doesNotMatch(before,/<loc>[^<]+\/(?:guides|reviews|tools)<\/loc>/);
 const category=store.all().find(r=>r.slug==='coding');
 store.save({kind:'guide',slug:'real-guide',status:'published',data:{title:'Как использовать Codex',author:'VYX',summary:'Практика с Codex',body:'## Начало\nПример',categories:[category.id]}});
 const descriptions=[];
 for(const path of ['/','/guides','/categories/coding','/about']){
  const {response,html}=await get(path);assert.equal(response.status,200);assert.doesNotMatch(html,/<meta name="robots" content="noindex/);
  const description=html.match(/name="description" content="([^"]+)"/)?.[1];assert.ok(description,path);descriptions.push(description);
  const schema=JSON.parse(html.match(/type="application\/ld\+json">(.*?)<\/script>/s)[1]);assert.ok(schema['@graph'].every(Boolean));
  assert.match(response.headers.get('content-security-policy'),/www\.googletagmanager\.com/);
 }
 assert.equal(new Set(descriptions).size,descriptions.length);
 const article=(await get('/guides/real-guide')).html;const schema=JSON.parse(article.match(/type="application\/ld\+json">(.*?)<\/script>/s)[1]);assert.equal(schema['@graph'][0].author['@type'],'Organization');
 const sitemap=(await get('/sitemap.xml')).html;assert.match(sitemap,/<lastmod>/);assert.match(sitemap,/\/guides\/real-guide/);assert.doesNotMatch(sitemap,/<loc>[^<]+\/reviews<\/loc>/);
 for(const path of ['/editor','/missing-article','/topics']){const {html}=await get(path);assert.doesNotMatch(html,/ai-analytics\.js|vyx-analytics-config/);}
 const script=await get('/ai-analytics.js');assert.equal(script.response.status,200);assert.match(script.html,/vyx-analytics-consent-v1/);
});
