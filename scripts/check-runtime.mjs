import {access,constants} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {assertDatabaseLocation} from '../server/database-config.js';
import {withDB} from '../server/db.js';

export async function checkRuntime({env=process.env,database=withDB,requireLocal=true}={}) {
  const {local}=assertDatabaseLocation(env,requireLocal);
  const root=resolve(env.VYX_EDITORIAL_DIR||'/var/lib/vyx/editorial');
  await access(root,constants.R_OK|constants.W_OK);
  await access(join(root,'media'),constants.R_OK|constants.W_OK);
  const editorial=new DatabaseSync(join(root,'content.sqlite'),{readOnly:true});
  try { editorial.prepare('SELECT count(*) FROM records').get(); } finally { editorial.close(); }
  await database(async db=>{
    const [result]=await db.q("SELECT to_regclass('public.users') IS NOT NULL AND to_regclass('public.sessions') IS NOT NULL AND to_regclass('public.oauth_attempts') IS NOT NULL AS ready");
    if (!result?.ready) throw Error('Authentication tables are unavailable.');
    await db.q('SELECT 1 FROM users LIMIT 1');
    await db.q('SELECT 1 FROM sessions LIMIT 1');
  });
  return {ok:true,localDatabase:local,editorial:true,authentication:true};
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await checkRuntime())); }
  catch { console.error('VYX runtime check failed: verify local PostgreSQL, authentication tables and editorial storage.');process.exitCode=1; }
}
