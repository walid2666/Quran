// Checks the outside audio files the app plays. Run: node tests/links.cjs
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const urls = [];
// everyayah reciter folders: first, a middle and the last ayah
const folders = new Set([...s.matchAll(/["']([A-Za-z_]+_\d+kbps[A-Za-z_]*)["']/g), ...s.matchAll(/\/data\/([A-Za-z_0-9]+kbps)\//g)].map(m => m[1]));
for (const f of folders) for (const a of ['001001', '002255', '114006']) urls.push(`https://everyayah.com/data/${f}/${a}.mp3`);
// whole-surah reciters (only the surahs the app offers)
for (const m of s.matchAll(/full:"(https:[^"]+)",sl:\[([\d,]+)\]/g)) m[2].split(',').forEach(n => urls.push(m[1] + n.padStart(3, '0') + '.mp3'));
// adhan
const adBase = s.match(/const ADURL=f=>'([^']+)'/)[1];
const i = s.indexOf('const ADG=') + 10; let d = 0, k = i;
for (; k < s.length; k++) { if (s[k] === '[') d++; else if (s[k] === ']' && --d === 0) break; }
JSON.parse(s.slice(i, k + 1)).forEach(g => g[1].forEach(x => urls.push(adBase + encodeURIComponent(x[1]))));
// adhkar clips
const azBase = s.match(/const AZURL='([^']+)'/)[1];
const az = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/x/azkar.json'), 'utf8'));
new Set(az.c.flatMap(c => c[1].map(y => y[2]).filter(Boolean))).forEach(f => urls.push(azBase + f));

(async () => {
  const bad = [];
  let n = 0;
  const q = urls.slice();
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (q.length) {
      const u = q.shift();
      let st = 0;
      for (let t = 0; t < 3 && !(st >= 200 && st < 300); t++) {
        try { const r = await fetch(u, { headers: { range: 'bytes=0-2047' }, redirect: 'manual' }); st = r.status; await r.arrayBuffer(); } catch (e) { st = 0; }
      }
      n++;
      if (!(st >= 200 && st < 300)) bad.push(`${st} ${decodeURIComponent(u)}`);
    }
  }));
  // live radio: a station is fine when any of its streams answers; only the first bytes are read
  const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/radio.json'), 'utf8')).s;
  await Promise.all(R.map(async s => {
    const why = [];
    for (const u of s.u) {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
      try {
        const r = await fetch(u, { signal: c.signal }), v = r.ok && (await r.body.getReader().read()).value, m3 = /m3u8/.test(u);
        if (v && v.length && (!m3 || Buffer.from(v).toString().startsWith('#EXTM3U'))) { console.log(`  radio ${s.id}: ${r.headers.get('content-type')} ${r.headers.get('icy-br') || ''} ${new URL(r.url).protocol}`); clearTimeout(t); c.abort(); n++; return; }
        why.push(r.status);
      } catch (e) { why.push(e.name); }
      clearTimeout(t); c.abort();
    }
    n++; bad.push(`radio ${s.id}: ${why.join(', ')}`);
  }));
  console.log(`${n - bad.length}/${n} audio links OK`);
  bad.forEach(b => console.log('✘ ' + b));
  process.exit(bad.length ? 1 : 0);
})();
