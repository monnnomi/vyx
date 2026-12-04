import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {createEditorialStore} from '../server/editorial-store.js';
import {createEditorialHandler} from '../server/editorial.js';
import {createStandaloneServer} from '../server/standalone.js';

test('old pages, APIs and assets cannot reopen the community; AI content and editor auth remain available',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'vyx-retired-'));
 const store=createEditorialStore(directory);
 const editorial=createEditorialHandler({directory,store,authenticate:async()=>{throw Object.assign(Error('Войдите'),{status:401});}});
 let oldCalls=0,authCalls=0;
 const server=createStandaloneServer({editorial,handlers:{
  '/api/vyx':()=>{oldCalls++;throw Error('Old API reached');},
  '/api/auth/x':(req,res)=>{authCalls++;res.end('editor login');},
 }});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));store.close();await rm(directory,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+server.address().port;
 store.save({kind:'guide',slug:'current-ai-guide',status:'published',data:{title:'Гайд по нейросетям',summary:'Готовая статья',author:'VYX',body:'## Практика\nМатериал сохранён.'}});
 const removed=['/topics','/topics/8b314228-578e-4744-8714-a87edd379949','/topics/','/%74opics/example','/archive','/archive?topic=old','/tournament','/giveaways','/wallet','/drop-lab.html','/app.js','/forum-topics.js','/softpop.css','/public-forum.css','/api/vyx?action=topics','/api/vyx?action=state','/api/admin','/api/media','/api/presence','/api/news','/api/news-cron','/api/farm','/api/farm-cron/04'];
 for(const path of removed){
  const res=await fetch(base+path,{redirect:'manual'});
  assert.equal(res.status,410,path);assert.match(res.headers.get('x-robots-tag'),/noindex/);
  const body=await res.text();assert.doesNotMatch(body,/VYX Crypto Forum|Crypto research topics|<script[^>]+(?:app|forum-topics|softpop)\.js/);
 }
 assert.equal((await fetch(base+'/api/vyx',{method:'POST',headers:{'content-type':'application/json'},body:'{"action":"topic-create"}'})).status,410);
 const head=await fetch(base+'/topics/example',{method:'HEAD'});assert.equal(head.status,410);assert.equal(await head.text(),'');
 assert.equal(oldCalls,0);
 for(const [path,destination] of [['/?topic=old','/'],['/?post=old','/'],['/?ref=old','/'],['/index.html','/'],['/privacy.html','/privacy'],['/admin.html','/editor'],['/archive-admin','/editor']]){
  const res=await fetch(base+path,{redirect:'manual'});assert.equal(res.status,301,path);assert.equal(res.headers.get('location'),destination);
 }
 for(const path of ['/','/news','/reviews','/guides','/tools','/about','/privacy','/editor','/guides/current-ai-guide','/ai-platform.css','/ai-platform.js','/editorial-admin.js','/ai-mark.svg','/app.webmanifest','/assets/fonts/inter-variable.woff2','/google10a07c11a19a5a40.html','/yandex_44468441bed00f29.html']){
  const res=await fetch(base+path);assert.equal(res.status,200,path);await res.arrayBuffer();
 }
 for(const path of ['/assets/jvyx-token-256.png','/assets/halloween-hero.webp','/assets/interface-ru/index.html']){
  const res=await fetch(base+path);assert.ok([404,410].includes(res.status),path);
 }
 assert.equal((await fetch(base+'/api/editorial')).status,401);
 assert.equal(await (await fetch(base+'/api/auth/x?returnTo=%2Fadmin')).text(),'editor login');assert.equal(authCalls,1);
 for(const path of ['/sitemap.xml','/feed.xml','/llms.txt']){
  const text=await (await fetch(base+path)).text();assert.doesNotMatch(text,/\/topics|\/archive|Crypto Forum|#giveaways/);
 }
 const sitemap=await (await fetch(base+'/sitemap.xml')).text();assert.match(sitemap,/\/guides\/current-ai-guide/);
 const robots=await (await fetch(base+'/robots.txt')).text();assert.doesNotMatch(robots,/Disallow:\s*\/(?:archive|topics)/);
});

test('old hash bookmarks are cleaned without loading the archive or stripping article anchors',async()=>{
 const source=await readFile(new URL('../public/ai-platform.js',import.meta.url),'utf8');
 for(const [start,expected] of [
  ['https://joinvyx.com/?topic=old#topics','https://joinvyx.com/'],
  ['https://joinvyx.com/#giveaways','https://joinvyx.com/'],
  ['https://joinvyx.com/?utm_source=test&post=old#feed','https://joinvyx.com/?utm_source=test'],
  ['https://joinvyx.com/?auth=success#feed','https://joinvyx.com/'],
  ['https://joinvyx.com/guides/current-ai-guide#section-3','https://joinvyx.com/guides/current-ai-guide#section-3'],
 ]){
  let url=new URL(start);const events={};
  runInNewContext(source,{
   URL,location:{get pathname(){return url.pathname;},get href(){return url.href;}},
   history:{replaceState(a,b,next){url=new URL(next,url);}},
   document:{documentElement:{dataset:{}},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}},
   window:{matchMedia:()=>({matches:false,addEventListener(){}}),addEventListener(name,fn){events[name]=fn;}},
   localStorage:{getItem:()=>null},
  });
  assert.equal(url.href,expected);
  if(url.pathname==='/'){url.hash='#tournament';events.hashchange();assert.equal(url.hash,'');}
 }
});

test('production archive contains the AI frontend and auth but no forum shell or old public APIs',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'vyx-ai-package-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const archive=join(directory,'release.tar.gz');
 const result=spawnSync(process.execPath,['scripts/package-ai-release.mjs',archive],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);
 const listed=spawnSync('tar',['-tzf',archive],{encoding:'utf8'});assert.equal(listed.status,0,listed.stderr);
 assert.match(listed.stdout,/public\/ai-platform\.js/);assert.match(listed.stdout,/api\/auth\/callback\/x\.js/);
 assert.doesNotMatch(listed.stdout,/public\/(?:index\.html|admin\.html|privacy\.html|forum|softpop|app\.js)|api\/(?:vyx|farm|news|admin|media)\.js|server\/generated-interface-ru/);
});
