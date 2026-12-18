import { isForumPath } from "./reader-forum.js";
import {shell} from './editorial-pages.js';
import {appURL} from './http.js';

// Only AI-platform assets and domain verification files are publicly served.
// Historical sources remain in Git; production never serves their application.
export const aiStaticFiles = [
 '/ai-platform.css','/ai-platform.js','/ai-analytics.js','/editorial-admin.js','/ai-mark.svg',
 '/editorial-dashboard.js','/editorial-dashboard.css','/editorial-world.svg',
 '/news-motion.css','/news-motion.js',
 '/language.css','/reader-en.js',
 '/reader-forum.css','/reader-forum.js',
 '/reader-comments.css','/reader-comments.js','/editorial-comments.css','/editorial-comments.js',
 '/app.webmanifest','/app-en.webmanifest','/robots.txt',
 '/google10a07c11a19a5a40.html','/yandex_44468441bed00f29.html',
 '/17415545ffe260c30b282a90e31a45c5.txt',
 '/assets/fonts/inter-variable.woff2','/assets/fonts/inter-OFL.txt',
 '/assets/vyx-apple-touch-v1.png',
];
export const isAIStaticFile = path => aiStaticFiles.includes(path);
const retiredPage = /^\/(?:archive|archive-admin|topics|forum|feed|rooms|chats|messages|profile|settings|tasks|quests|tournament|giveaways|wallet|tokens|nft|drops|members|referrals|activity|notifications|leaderboard|blog|blogs|farming)(?:\/|$)/i;
const retiredAPI = /^\/api\/(?:vyx|admin|presence|media|farm|farm-cron|news|news-cron)(?:\/|$)/i;
const oldQuery = ['topic','post','room','dm','ref'];

export function serveRetiredCommunity(req,res){
 const url=new URL(req.url,'http://localhost');
 const path=decodeURIComponent(url.pathname);
 const aliases={'/index.html':'/','/privacy.html':'/privacy','/admin.html':'/editor','/archive-admin':'/editor'};
 const destination=aliases[path] || (path==='/'&&oldQuery.some(key=>url.searchParams.has(key))?'/':null);
 if(destination&&['GET','HEAD'].includes(req.method)){
  res.writeHead(301,{'Location':destination,'Cache-Control':'no-store'});res.end();return true;
 }
 if(isForumPath(url.pathname.replace(/\/+$/, "")))return false;
 const api=retiredAPI.test(path);
 const obsoleteStatic=!isAIStaticFile(path)&&/\.(?:html?|js|css|webmanifest)$/i.test(path);
 if(!api&&!retiredPage.test(path)&&!obsoleteStatic)return false;
 res.statusCode=410;
 res.setHeader('X-Robots-Tag','noindex, nofollow');
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type',api?'application/json; charset=utf-8':'text/html; charset=utf-8');
 const body=api?JSON.stringify({error:'Этот сервис VYX закрыт.',code:'community_retired'}):shell({
  title:'Страница удалена | VYX',description:'Эта страница больше недоступна. VYX — платформа об искусственном интеллекте.',
  origin:appURL(),path:url.pathname,noindex:true,
  body:'<section class="page-container empty-state"><p class="eyebrow">VYX / 410</p><h1>Эта страница удалена</h1><p>Теперь VYX — платформа о нейросетях, AI-инструментах и практических гайдах.</p><a class="button primary" href="/">Открыть VYX</a><a class="button secondary" href="/guides">Перейти к гайдам</a></section>',
 });
 res.end(req.method==='HEAD'?undefined:body);return true;
}
