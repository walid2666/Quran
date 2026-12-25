// Checks the outside audio files the app plays. Run: node tests/links.cjs
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const s = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const urls = [];
// everyayah reciter folders: first, a middle and the last ayah
const folders = new Set([...s.matchAll(/["']([\w-]+\d+kbps\w*)["']/g), ...s.matchAll(/\/data\/([A-Za-z_0-9]+kbps)\//g)].map(m => m[1]));
for (const f of folders) for (const a of ['001001', '002255', '114006']) urls.push(`https://everyayah.com/data/${f}/${a}.mp3`);
// whole-surah reciters (only the surahs the app offers)
for (const m of s.matchAll(/full:"(https:[^"]+)",sl:\[([\d,]+)\]/g)) m[2].split(',').forEach(n => urls.push(m[1] + n.padStart(3, '0') + '.mp3'));
// the longer list of whole-surah reciters: the first, a middle and the last surah of each
JSON.parse(s.match(/const XR=(\[[\s\S]*?\n\]);/)[1]).forEach(x => {
  const n = (x[6] || '1-114').split(',').flatMap(p => { const [a, b = a] = p.split('-').map(Number); return Array.from({ length: b - a + 1 }, (_, i) => a + i); });
  const base = (x[5][0] === 'm' ? 'https://cdn.mp3quran.net/audio/' : 'https://archive.org/download/') + x[5].slice(2) + (/[/_]$/.test(x[5]) ? '' : '/');
  new Set([n[0], n[n.length >> 1], n[n.length - 1]]).forEach(k => urls.push(base + String(k).padStart(3, '0') + '.mp3'));
});
// adhan
const adBase = s.match(/const ADURL=f=>'([^']+)'/)[1];
const i = s.indexOf('const ADG=') + 10; let d = 0, k = i;
for (; k < s.length; k++) { if (s[k] === '[') d++; else if (s[k] === ']' && --d === 0) break; }
JSON.parse(s.slice(i, k + 1)).forEach(g => g[1].forEach(x => urls.push(adBase + encodeURIComponent(x[1]))));
// adhkar clips
const azBase = s.match(/const AZURL='([^']+)'/)[1];
const az = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/x/azkar.json'), 'utf8'));
new Set(az.c.flatMap(c => c[1].map(y => y[2]).filter(Boolean))).forEach(f => urls.push(azBase + f));

// Every link gets up to TRIES tries. Only the ones that failed are tried again, after a pause, so a
// short outage at a source does not turn the run red.
const TRIES = 10, PAUSE = +(process.env.LINKS_PAUSE_MS || 30000), TIMEOUT = 15000;

// the real reason of a network failure (timeout, refused, DNS, certificate) is in the cause
const reason = e => (e.cause && (e.cause.code || e.cause.message)) || e.name;
// each check returns '' when the link works, otherwise the reason it failed
async function checkFile(u) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), TIMEOUT);
  try {
    const r = await fetch(u, { headers: { range: 'bytes=0-2047' }, redirect: /archive\.org/.test(u) ? 'follow' : 'manual', signal: c.signal });
    if (!r.ok) return String(r.status);
    await r.body.getReader().read();
    return '';
  } catch (e) { return reason(e); } finally { clearTimeout(t); c.abort(); }
}
// live radio: a station is fine when any of its streams answers; only the first bytes are read
async function checkRadio(s) {
  const why = [];
  for (const u of s.u) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), TIMEOUT);
    try {
      const r = await fetch(u, { signal: c.signal }), v = r.ok && (await r.body.getReader().read()).value, m3 = /m3u8/.test(u);
      if (v && v.length && (!m3 || Buffer.from(v).toString().startsWith('#EXTM3U'))) { console.log(`  radio ${s.id}: ${r.headers.get('content-type')} ${r.headers.get('icy-br') || ''} ${new URL(r.url).protocol}`); return ''; }
      why.push(r.status);
    } catch (e) { why.push(reason(e)); } finally { clearTimeout(t); c.abort(); }
  }
  return why.join(', ');
}

(async () => {
  const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/radio.json'), 'utf8')).s;
  const files = urls.map(u => ({ name: decodeURIComponent(u), check: () => checkFile(u) }));
  const radio = R.map(s => ({ name: `radio ${s.id}`, check: () => checkRadio(s) }));
  const run = async l => { l.why = await l.check(); };
  const total = files.length + radio.length;
  let bad = [...files, ...radio];
  for (let t = 1; t <= TRIES && bad.length; t++) {
    if (t > 1) {
      console.log(`try ${t} of ${TRIES} in ${PAUSE / 1000}s for: ${bad.map(l => `${l.name} (${l.why})`).join('; ')}`);
      await new Promise(r => setTimeout(r, PAUSE));
    }
    const q = bad.filter(l => files.includes(l));
    await Promise.all([
      ...Array.from({ length: 8 }, async () => { while (q.length) await run(q.shift()); }),
      ...bad.filter(l => radio.includes(l)).map(run),
    ]);
    bad = bad.filter(l => l.why);
  }
  console.log(`${total - bad.length}/${total} audio links OK`);
  bad.forEach(l => console.log(`✘ ${l.name}: ${l.why} (failed ${TRIES} tries)`));
  process.exit(bad.length ? 1 : 0);
})();
