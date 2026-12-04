import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir,readFile,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertDatabaseLocation} from '../server/database-config.js';
import {checkRuntime} from '../scripts/check-runtime.mjs';
import {createEditorialStore} from '../server/editorial-store.js';
import {dailyEditorialBackup} from '../scripts/daily-editorial-backup.mjs';

test('local production guard rejects remote quota-limited databases and never exposes connection credentials',()=>{
 for(const host of ['127.0.0.1','localhost','[::1]'])assert.equal(assertDatabaseLocation({DATABASE_URL:`postgres://user:secret@${host}/db`},true).local,true);
 for(const url of ['postgres://private:supersecret@tenant.neon.tech/db','postgres://private:supersecret@127.0.0.1.attacker.test/db','bad-private-credential']){
  assert.throws(()=>assertDatabaseLocation({DATABASE_URL:url},true),error=>!String(error).includes('secret')&&!String(error).includes('tenant.neon.tech'));
 }
 assert.equal(assertDatabaseLocation({DATABASE_URL:'postgres://user:secret@remote.example/db'},false).local,false);
});
test('readiness distinguishes a running frontend from failed authentication storage and missing editorial files',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'vyx-readiness-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const store=createEditorialStore(folder);await mkdir(join(folder,'media'),{recursive:true});store.close();
 const env={DATABASE_URL:'postgres://local:secret@127.0.0.1/app',VYX_EDITORIAL_DIR:folder};
 const healthy=async fn=>fn({q:async sql=>sql.includes('to_regclass')?[{ready:true}]:[]});
 assert.deepEqual(await checkRuntime({env,database:healthy}),{ok:true,localDatabase:true,editorial:true,authentication:true});
 await assert.rejects(checkRuntime({env,database:async()=>{throw Error('Database unavailable');}}),/unavailable/);
 await assert.rejects(checkRuntime({env,database:async fn=>fn({q:async()=>[{ready:false}]})}),/Authentication tables/);
 await assert.rejects(checkRuntime({env:{...env,VYX_EDITORIAL_DIR:join(folder,'absent')},database:healthy}));
});
test('independent editorial backup works without PostgreSQL and rotates only completed copies after success',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'vyx-editorial-backup-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const source=join(folder,'source'),dest=join(folder,'copies'),store=createEditorialStore(source);store.save({kind:'news',slug:'saved-news',status:'published',data:{title:'Сохранённая новость',author:'VYX',body:'Текст сохранён.'}});store.close();await mkdir(join(source,'media'));await writeFile(join(source,'media','proof.png'),'media-bytes');
 const oldDir=process.env.VYX_EDITORIAL_DIR,oldDb=process.env.DATABASE_URL;process.env.VYX_EDITORIAL_DIR=source;delete process.env.DATABASE_URL;
 t.after(()=>{if(oldDir===undefined)delete process.env.VYX_EDITORIAL_DIR;else process.env.VYX_EDITORIAL_DIR=oldDir;if(oldDb===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=oldDb;});
 await mkdir(dest);
 for(let i=1;i<=8;i++)await mkdir(join(dest,`2026-11-${String(i).padStart(2,'0')}T00-00-00-000Z`));
 await mkdir(join(dest,'2026-11-09T00-00-00-000Z.pending'));await mkdir(join(dest,'manual-keep'));
 await assert.rejects(dailyEditorialBackup({root:dest,run:()=>({status:1})}),/previous backups retained/);assert.equal((await readdir(dest)).length,10);
 await dailyEditorialBackup({root:dest,now:new Date('2026-12-04T02:15:00Z')});
 const names=await readdir(dest);assert.equal(names.filter(n=>/^\d.*Z$/.test(n)).length,7);assert(names.includes('manual-keep'));assert(names.includes('2026-11-09T00-00-00-000Z.pending'));
 const restored=createEditorialStore(join(dest,'2026-12-04T02-15-00-000Z'));assert(restored.all().some(r=>r.slug==='saved-news'));restored.close();assert((await readFile(join(dest,'2026-12-04T02-15-00-000Z','editorial-media.tar.gz'))).length>0);
});
