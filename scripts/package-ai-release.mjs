// Only the active AI frontend belongs in a production release.
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {aiStaticFiles} from '../server/retired-community.js';

if(!process.argv[2])throw Error('Usage: package-ai-release.mjs <archive.tar.gz>');
const result=spawnSync('tar',[
 '--exclude=server/generated-interface-ru',
 '-czf',resolve(process.argv[2]),
 ...aiStaticFiles.map(path=>'public'+path),
 'api/auth','server','scripts','deploy/zomro','locales','package.json','package-lock.json','analytics-settings.json','vercel.json',
],{stdio:'inherit',env:{...process.env,COPYFILE_DISABLE:'1'}});
if(result.error)throw result.error;
process.exitCode=result.status??1;
