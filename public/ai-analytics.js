'use strict';
(() => {
 const configNode=document.getElementById('vyx-analytics-config');
 if(!configNode)return;
 let config;try{config=JSON.parse(configNode.textContent);}catch{return;}
 if(!config.enabled||location.pathname==='/editor'||location.pathname.startsWith('/api/'))return;
 const ga=/^G-[A-Z0-9]{4,20}$/.test(config.googleMeasurementId||'')?config.googleMeasurementId:null;
 const counter=/^\d{5,12}$/.test(config.yandexCounterId||'')?Number(config.yandexCounterId):null;
 const key='vyx-analytics-consent-v1';
 let choice='unset';try{choice=localStorage.getItem(key)||choice;}catch{}
 if(!['granted','denied'].includes(choice))choice='unset';
 const pageURL=()=>{
  const canonical=document.querySelector('link[rel="canonical"]')?.href;
  const url=new URL(canonical||location.href,location.origin);
  return location.origin+url.pathname;
 };
 const referrer=()=>{try{return document.referrer?new URL(document.referrer).origin+'/':'';}catch{return '';}};
 const group=()=>location.pathname==='/'?'home':location.pathname.split('/')[1];
 const ready={},loading={},last={},pending={google:[],yandex:[]};
 let searchSent=false;
 const allowed=new Set(['article_read','article_save','share_click','code_copy_click','content_search','affiliate_click','rss_open','tool_visit']);
 function dispatch(vendor,event){
  if(choice!=='granted'||!ready[vendor])return;
  if(vendor==='google')window.gtag('event',event.name,{send_to:ga,...event.data,page_location:pageURL(),page_referrer:referrer()});
  else window.ym(counter,'reachGoal',event.name,event.data);
 }
 function track(name,parameters={}){
  if(choice!=='granted'||!allowed.has(name))return;
  const data={content_group:group()};
  if(name==='content_search')data.result_count=document.querySelectorAll('.content-card, .news-card').length;
  if(name==='tool_visit'&&typeof parameters.destination==='string'&&/^[a-z0-9.-]+$/.test(parameters.destination))data.destination=parameters.destination;
  for(const vendor of ['google','yandex']){
   const event={name,data};
   if(ready[vendor])dispatch(vendor,event);else if(pending[vendor].length<20)pending[vendor].push(event);
  }
 }
 function pageview(vendor){
  if(choice!=='granted'||!ready[vendor]||last[vendor]===pageURL())return;
  last[vendor]=pageURL();
  if(vendor==='google')window.gtag('event','page_view',{send_to:ga,page_location:pageURL(),page_referrer:referrer(),page_title:document.title,content_group:group()});
  else window.ym(counter,'hit',pageURL(),{title:document.title,referer:referrer()});
  for(const event of pending[vendor].splice(0))dispatch(vendor,event);
 }
 function load(vendor,src,onload){
  if(loading[vendor])return;
  loading[vendor]=true;
  const script=document.createElement('script');script.async=true;script.src=src;script.referrerPolicy='origin';script.dataset.analyticsVendor=vendor;
  script.onload=()=>{if(choice==='granted')onload();else loading[vendor]=false;};
  script.onerror=()=>{loading[vendor]=false;script.dataset.analyticsState='unavailable';};
  document.head.appendChild(script);
 }
 function start(){
  if(choice!=='granted')return;
  if(ga){
   window['ga-disable-'+ga]=false;
   window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};
   window.gtag('consent','default',{analytics_storage:'granted',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});
   window.gtag('js',new Date());
   window.gtag('config',ga,{send_page_view:false,page_location:pageURL(),page_referrer:referrer(),allow_google_signals:false,allow_ad_personalization_signals:false,cookie_flags:'SameSite=Lax;Secure'});
   if(ready.google)pageview('google');else load('google','https://www.googletagmanager.com/gtag/js?id='+ga,()=>{ready.google=true;pageview('google');});
  }
  if(counter){
   window.ym=window.ym||function(){(window.ym.a=window.ym.a||[]).push(arguments);};window.ym.l=window.ym.l||Date.now();
   const init=()=>{
    if(!ready.yandex)window.ym(counter,'init',{defer:true,webvisor:false,clickmap:false,trackLinks:false,trackHash:false,accurateTrackBounce:false,ecommerce:false,url:pageURL(),referrer:referrer(),params:{content_group:group()}});
    ready.yandex=true;pageview('yandex');
   };
   if(ready.yandex)pageview('yandex');else load('yandex','https://mc.yandex.ru/metrika/tag.js?id='+counter,init);
  }
  // Every catalogue uses the same search form, including category pages.
  // Count submitted text searches once; never send the query itself.
  if(!searchSent&&document.querySelector('form[role="search"]')&&new URL(location.href).searchParams.get('q')?.trim()){searchSent=true;track('content_search');}
 }
 function choose(value){
  if(!['granted','denied'].includes(value))return;
  choice=value;try{localStorage.setItem(key,value);}catch{}
  document.getElementById('ai-analytics-consent')?.remove();
  if(value==='granted')start();else{
   if(ga)window['ga-disable-'+ga]=true;
   if(ready.yandex){window.ym(counter,'destruct');ready.yandex=false;loading.yandex=false;}
   for(const vendor of ['google','yandex']){delete last[vendor];pending[vendor].splice(0);}
  }
 }
 function open(){
  if(document.getElementById('ai-analytics-consent'))return;
  const box=document.createElement('aside');box.id='ai-analytics-consent';box.className='ai-analytics-consent';box.setAttribute('role','region');box.setAttribute('aria-label','Настройки аналитики');
  box.innerHTML='<strong>Помогите улучшить VYX</strong><p>Разрешить Google Analytics и Яндекс Метрике учитывать посещения и действия на сайте? Вы можете изменить выбор внизу страницы. <a href="/privacy">Подробнее</a></p><div><button class="button secondary" data-ai-consent="denied">Отклонить</button><button class="button primary" data-ai-consent="granted">Разрешить</button></div>';
  document.body.appendChild(box);
 }
 document.addEventListener('click',event=>{
  const consent=event.target.closest('[data-ai-consent]');if(consent){choose(consent.dataset.aiConsent);return;}
  if(event.target.closest('[data-analytics-settings]')){open();return;}
  const button=event.target.closest('button');
  if(button?.hasAttribute('data-save')&&button.getAttribute('aria-pressed')==='true')track('article_save');
  if(button?.hasAttribute('data-share'))track('share_click');
  if(button?.hasAttribute('data-copy-code'))track('code_copy_click');
  const link=event.target.closest('a[href]');if(!link)return;
  const url=new URL(link.href,location.origin);
  if(url.origin===location.origin&&url.pathname.startsWith('/go/'))track('affiliate_click');
  else if(url.origin===location.origin&&url.pathname==='/feed.xml')track('rss_open');
  else if(url.protocol==='https:'&&url.origin!==location.origin&&document.querySelector('.article-content')?.contains(link))track('tool_visit',{destination:url.hostname});
 });
 window.addEventListener('storage',event=>{if(event.key===key)choose(event.newValue==='granted'?'granted':'denied');});
 // A reading event requires both visible reading time and half the article reached.
 let visibleSeconds=0,read=false;
 if(document.querySelector('.article-content'))setInterval(()=>{
  if(choice!=='granted'||document.visibilityState!=='visible'||read)return;
  visibleSeconds++;
  const article=document.querySelector('.article-content');const rect=article.getBoundingClientRect();
  if(visibleSeconds>=30&&window.innerHeight>=rect.top+rect.height*0.5){read=true;track('article_read');}
 },1000);
 window.VYXAIAnalytics={open,preference:()=>choice};
 if(choice==='granted')start();else if(choice==='unset')open();
})();
