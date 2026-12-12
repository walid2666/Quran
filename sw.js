const C='quran-v31';
const DC='quran-data',AC='quran-audio';
const CORE=['./','index.html','manifest.json','icon-192.png','data/quran.json','data/stats.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k!==DC&&k!==AC).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  if(u.hostname==='everyayah.com'){e.respondWith(caches.open(AC).then(c=>c.match(u.href,{ignoreVary:true})).then(r=>r||fetch(e.request)));return}
  if(u.origin===location.origin&&(u.pathname.endsWith('/')||u.pathname.endsWith('index.html'))){
    e.respondWith(fetch(u.href,{cache:'no-store'}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('index.html'))));return}
  if(u.origin===location.origin&&u.pathname.includes('/data/')){
    e.respondWith(caches.open(DC).then(c=>c.match(e.request).then(hit=>{const net=fetch(e.request).then(res=>{if(res.ok)c.put(e.request,res.clone());return res});if(hit){try{e.waitUntil(net.catch(()=>{}))}catch(_){}return hit}return net})));return}
  e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(C).then(c=>c.put(e.request,cp))}return res})))});
