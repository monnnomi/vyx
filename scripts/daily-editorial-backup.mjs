// Independent from PostgreSQL: an auth DB outage must not cancel article backups.
import {mkdir,readdir,rename,rm,chmod} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
export async function dailyEditorialBackup({root=process.env.VYX_EDITORIAL_BACKUP_DIR||'/var/backups/vyx-editorial',now=new Date(),run=spawnSync}={}) {
  root=resolve(root);
  await mkdir(root,{recursive:true,mode:0o700});await chmod(root,0o700);
  const name=now.toISOString().replace(/[:.]/g,'-'),pending=join(root,name+'.pending'),destination=join(root,name);
  const result=run(process.execPath,[new URL('./editorial-backup.mjs',import.meta.url).pathname,pending],{env:process.env,stdio:['ignore','ignore','pipe'],timeout:300000});
  if(result.status!==0)throw Error('Editorial backup did not complete; previous backups retained.');
  await rename(pending,destination);
  const complete=(await readdir(root)).filter(n=>/^\d{4}-\d\d-\d\dT[\d-]+Z$/.test(n)).sort().reverse();
  for(const old of complete.slice(7))await rm(join(root,old),{recursive:true});
  return {ok:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{await dailyEditorialBackup();console.log('Independent VYX editorial backup completed.');}
  catch{console.error('Independent VYX editorial backup failed; previous backups retained.');process.exitCode=1;}
}
