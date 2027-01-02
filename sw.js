const C='quran-v195';
const DC='quran-data',AC='quran-audio',FC='quran-fonts';
const CORE=['./','index.html','manifest.json','icon-192.png','splash.webp','splash-exit.js','data/quran.json','data/stats.json','fonts/opening.svg','fonts/qpc1/QPC1BSML.ttf'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k!==DC&&k!==AC&&k!==FC).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(u.hostname==='cdn.mp3quran.net'||/(^|\.)archive\.org$/.test(u.hostname))return;
  /* live radio: endless streams must never go through the cache */
  if(/(^|\.)(ercdn\.net|itworkscdn\.net|kwikmotion\.com|mangomolo\.com|mp3islam\.com|mixlr\.com|munir\.ly|qurango\.net|radio\.co|radiojar\.com|radiotunisienne\.tn|starzplayarabia\.com|streamlock\.net|surfernetwork\.com|workers\.dev|zeno\.fm)$/.test(u.hostname))return;
  if(/(^|\.)(gold-api\.com|openstreetmap\.org|overpass-api\.de|private\.coffee|mail\.ru|kumi\.systems|currency-api\.pages\.dev)$/.test(u.hostname)||u.pathname.includes('currency-api'))return;
  /* ads are never saved on the phone */
  if(/(^|\.)(googlesyndication\.com|doubleclick\.net|googleadservices\.com|googletagservices\.com|adtrafficquality\.google|google\.com)$/.test(u.hostname))return;
  /* the adhan: the whole file is saved the first time, so it still plays without internet */
  if(u.origin===location.origin&&u.pathname.includes('/adhan/')){e.respondWith(caches.open(AC).then(c=>c.match(u.href).then(r=>r||fetch(u.href).then(res=>{if(res.ok)c.put(u.href,res.clone());return res}))));return}
  if(u.hostname==='everyayah.com'){e.respondWith(caches.open(AC).then(c=>c.match(u.href,{ignoreVary:true})).then(r=>r||fetch(e.request)));return}
  if(u.origin===location.origin&&(u.pathname.endsWith('/')||u.pathname.endsWith('index.html'))){
    const net=fetch(u.href,{cache:'no-store'}).then(r=>{if(r.ok){const cp=r.clone();caches.open(C).then(c=>c.put(u.origin+u.pathname,cp))}return r});/* one copy, whatever follows the ? (the Android app adds the opening time) */
    e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>hit||caches.match('index.html')).then(hit=>{if(hit){try{e.waitUntil(net.catch(()=>{}))}catch(_){}return hit}return net.catch(()=>caches.match('./'))}));return}
  if(u.origin===location.origin&&(u.pathname.includes('/fonts/q/')||u.pathname.includes('/fonts/qpc2/'))){e.respondWith(caches.open(FC).then(c=>c.match(e.request).then(hit=>hit||fetch(e.request).then(res=>{if(res.ok)c.put(e.request,res.clone());return res}))));return}
  /* the version live on Google Play: never an old saved copy */
  if(u.origin===location.origin&&u.pathname.endsWith('/data/play.json'))return;
  if(u.origin===location.origin&&u.pathname.includes('/data/')){
    /* the first time each file is asked for after an app update, wait for the new copy (saved copy if offline or slow); after that show the saved copy and refresh behind it */
    e.respondWith((async()=>{const c=await caches.open(DC),v=await caches.open(C),mk=u.origin+'/__fresh'+u.pathname,hit=await c.match(e.request)||await caches.match(e.request);
      const net=fetch(u.href,{cache:'no-cache'}).then(async r=>{if(r.ok){await c.put(e.request,r.clone());await v.put(mk,new Response('1'))}return r});
      if(!hit)return net;try{e.waitUntil(net.catch(()=>{}))}catch(_){}
      if(await v.match(mk))return hit;
      return Promise.race([net.then(r=>r.ok?r:hit),new Promise(ok=>setTimeout(()=>ok(hit),6000))]).catch(()=>hit)})());return}
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(C).then(c=>c.put(e.request,cp))}return res})))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=(e.notification.data&&e.notification.data.url)||'./';e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{for(const w of ws){if('focus'in w){w.navigate&&w.navigate(url);return w.focus()}}return clients.openWindow(url)}))});
self.addEventListener('periodicsync',e=>{if(e.tag!=='ayah-day')return;e.waitUntil((async()=>{const h=new Date().getHours();if(h<6||h>22)return;
  const c=await caches.open(DC);const key='https://ayah-day.local/'+new Date().toDateString();if(await c.match(key))return;
  const r=await caches.match('data/quran.json')||await fetch('data/quran.json');const Q=await r.json();const FL=[];Q.s.forEach((s,i)=>s[2].forEach((t,j)=>FL.push([i,j+1,t,s[0]])));
  const d=new Date(),n=Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5);const sp=t=>{const p=t.replace(/[ؐ-ًؚ-ٰٟۖ-ࣰۭ-ࣳ]/g,'');return /(^| )[وف]?(قال|قالوا|قالت|قالتا|يقول|يقولون|يقولوا|تقول|تقولون|نقول|قيل|نادى)( |$)/.test(p)||p.includes('كفروا')};
  const ok=g=>{if(FL[g][2].split(' ').length<6)return false;for(let k=0;k<3;k++){const x=g-k;if(x<0||FL[x][0]!==FL[g][0])break;if(sp(FL[x][2]))return false}return true};
  let g=((n*7919)%6236+6236)%6236;while(!ok(g))g=(g+1)%6236;
  let body=FL[g][2].replace(/[ؐ-ًؚ-ٟۖ-ࣰٰۭ-ࣲ]/g,'').slice(0,160)+' (سورة '+FL[g][3]+')';
  const L=await c.match('https://ui.local/lang');let en=!!L&&await L.text()==='en';
  if(en)try{const u='data/en/q/'+(FL[g][0]+1)+'.json',t=await caches.match(u)||await fetch(u),d=await t.json();body=d[FL[g][1]-1][0].replace(/\[\d+\]/g,'').slice(0,160)+' ('+(FL[g][0]+1)+':'+FL[g][1]+')'}catch(e){en=false}
  await c.put(key,new Response('1'));await self.registration.showNotification(en?'🌿 Verse of the day':'🌿 آية اليوم',{body,icon:'icon-192.png',tag:'ayah-day',lang:en?'en':'ar',dir:en?'ltr':'rtl',data:{url:'./#tadabbur'}})})())});
/* «أخطائي»: on the day an ayah is due, one notification. The list is left in the cache by the page */
self.addEventListener('periodicsync',e=>{if(e.tag!=='er-due')return;e.waitUntil((async()=>{const now=new Date(),h=now.getHours();if(h<8||h>22)return;
  const c=await caches.open(DC),r=await c.match('https://er-due.local/list');if(!r)return;const o=await r.json(),n=Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/864e5),L=o.l.filter(x=>x[0]<=n);if(!L.length)return;
  const k='https://er-due.local/day',p=await c.match(k);if(p&&await p.text()===String(n))return;await c.put(k,new Response(String(n)));
  const m=L.length-1;await self.registration.showNotification(o.en?'🔁 Review this verse':'🔁 راجع هذه الآية',{body:L[0][1]+(m?(o.en?' (+'+m+')':' ومعها '+m+' غيرها'):''),icon:'icon-192.png',tag:'er-due',lang:o.en?'en':'ar',dir:o.en?'ltr':'rtl',data:{url:'./#errs'}})})())});
