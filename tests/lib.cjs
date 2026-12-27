// Shared helpers for the app health tests: static server, browser setup, fakes.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json' };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end('nf'); return; }
      rsp.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, base: `http://localhost:${srv.address().port}/` }));
  });
}

// A short valid mp3 (silence) served in place of every remote recitation/adhan/adhkar file.
const MP3 = fs.readFileSync(path.join(__dirname, 'fixtures', 'tone.mp3'));
const AUDIO = /everyayah\.com|mp3quran\.net|archive\.org|adhan-mp3|azkar-API|radiojar\.com|qurango\.net/;

async function browser() {
  return chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
}

// One phone-sized context. External hosts are blocked (tests must not depend on the network),
// remote audio is replaced by the local mp3. opts: lang ('ar'|'en'), skin, qf (mushaf font), size [w, h], tz (time zone), extra init script.
async function phone(b, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: (opts.size || [390])[0], height: (opts.size || [0, 844])[1] }, isMobile: true, hasTouch: true, timezoneId: opts.tz || 'Africa/Cairo',
    permissions: ['geolocation', 'microphone', 'notifications', 'accelerometer', 'gyroscope', 'magnetometer'],
    geolocation: { latitude: 30.0444, longitude: 31.2357 } });
  const audio = [];
  await ctx.route(/^https?:\/\/(?!localhost)/, r => {
    const u = r.request().url();
    if (AUDIO.test(u)) { audio.push(decodeURIComponent(u)); return r.fulfill({ status: 200, contentType: 'audio/mpeg', body: MP3, headers: { 'access-control-allow-origin': '*' } }); }
    return r.abort();
  });
  await ctx.addInitScript(o => {
    if (!sessionStorage.getItem('__init')) {
      sessionStorage.setItem('__init', '1');
      localStorage.setItem('qa_tour', '1'); localStorage.setItem('qa_lvTip', '1');
      if (o.lang === 'en') localStorage.setItem('qa_uil', '"en"');
      if (o.skin) localStorage.setItem('qa_skin', JSON.stringify(o.skin));
      if (o.qf) { localStorage.setItem('qa_qf', JSON.stringify(o.qf)); localStorage.setItem('qa_qfm', '1'); }
    }
    sessionStorage.setItem('spl', '1');
    // Rows of long lists that were not shown yet have no innerText (content-visibility): finish them before reading, so text checks see every row.
    const IT = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText');
    Object.defineProperty(HTMLElement.prototype, 'innerText', { ...IT, get() { this.querySelectorAll('.sitem,.hrow,.rdR,.nm,.mtc').forEach(e => e.classList.add('cvw')); return IT.get.call(this); } });
    window.open = () => null; window.print = () => {};
    // Fake speech recognition: speaks the phrases in window.__say, one result every 300 ms.
    window.__say = [];
    class SR { start() { const me = this; const L = window.__say.slice(); window.__say = []; const R = []; let i = 0;
        setTimeout(function step() { if (i >= L.length) { setTimeout(() => me.onend && me.onend(), 300); return; }
          const r = [{ transcript: L[i++], confidence: .9 }]; r.isFinal = true; R.push(r);
          me.onresult && me.onresult({ resultIndex: R.length - 1, results: R }); setTimeout(step, 300); }, 150); }
      stop() { this.onend && this.onend(); } abort() { this.stop(); } }
    window.SpeechRecognition = window.webkitSpeechRecognition = SR;
  }, opts);
  return { ctx, audio };
}

// Collects JS errors of a page. Network failures of blocked hosts are expected and ignored.
function watch(p) {
  const errs = [];
  p.on('pageerror', e => errs.push('JS: ' + e.message + ' @ ' + String(e.stack || '').split('\n')[1]));
  p.on('console', m => { if (m.type() === 'error' && !/net::|Failed to load resource|NotSupportedError|NotAllowedError|play\(\)|AbortError/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
  p.on('response', r => { if (r.status() >= 400 && r.url().includes('localhost')) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  p.on('dialog', d => d.dismiss().catch(() => {}));
  return errs;
}

async function open(ctx, base, hash, wait = 5000) {
  const p = await ctx.newPage();
  const errs = watch(p);
  await p.goto(base + 'index.html' + (hash ? '#' + hash : ''));
  await p.waitForTimeout(wait);
  return { p, errs };
}

function views() {
  const s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const v = s.match(/views=\[([^\]]*)\]/)[1] + ',' + [...s.matchAll(/views\.push\(([^)]*)\)/g)].map(m => m[1]).join(',');
  return [...new Set([...v.matchAll(/'(\w+)'/g)].map(m => m[1]))];
}

module.exports = { ROOT, serve, browser, phone, watch, open, views };
