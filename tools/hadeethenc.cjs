// HadeethEnc.com hadiths and explanations (data/h in Arabic, data/en/h in English).
// Permission: email from the IslamHouse.com team, 27 Dec 2026. Its conditions:
//   the texts are shown exactly as published, "Source: HadeethEnc.com" is written with each hadith, they stay free
//   for every user, no ads beside them, the latest version is taken before each release, and errors go to admin@islamhouse.com.
//
//   node tools/hadeethenc.cjs --check   says whether the site has a newer version (exit code 1 if it does)
//   node tools/hadeethenc.cjs           downloads the latest version into data/. The texts are never edited here.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), SITE = 'https://hadeethenc.com';
const LANGS = { ar: 'data/h', en: 'data/en/h' };
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const ver = info => (info.match(/\(v([\d.]+)\)/) || [])[1];
const lf = s => (s || '').replace(/\r\n?/g, '\n');

async function get(url, type = 'text') {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(120000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r[type](); }
    catch (e) { if (i === 5) throw new Error(url + ': ' + e.message); await new Promise(ok => setTimeout(ok, i * 3000)); }
  }
}
function csv(s) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c !== '"') f += c; else if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function download(lang) {
  const rows = csv((await get(`${SITE}/en/browse/download/${lang}/csv`)).replace(/^\ufeff/, ''));
  const info = lf(rows[0][0]).trim(), at = rows.findIndex(r => r[0] === 'id'), head = rows[at];
  if (!ver(info) || at < 0) throw new Error(lang + ': the downloaded file does not look as expected');
  return { info, version: ver(info), list: rows.slice(at + 1).filter(r => r[0]).map(r => Object.fromEntries(head.map((h, i) => [h, lf(r[i])]))) };
}
async function check() {
  let old = 0;
  for (const [lang, dir] of Object.entries(LANGS)) {
    const have = read(dir + '/index.json').version, now = (await download(lang)).version, ok = have === now; if (!ok) old++;
    console.log(`${ok ? 'OK ' : 'OLD'} ${lang}: the app has ${have}, HadeethEnc.com has ${now}`);
  }
  if (old) { console.log('Run "node tools/hadeethenc.cjs" and publish the result.'); process.exitCode = 1; }
}
async function update(lang, dir) {
  const had = read(dir + '/index.json'), F = await download(lang), more = {};
  // topics, references and the opening words are not in the file: they come from the site's API
  const cats = (await get(`${SITE}/api/v1/categories/list/?language=${lang}`, 'json')).map(c => [c.id, c.title, +c.hadeeths_count, c.parent_id]);
  for (let i = 0; i < F.list.length; i += 50) {
    const ids = F.list.slice(i, i + 50).map(r => r.id).join();
    for (const x of await get(`${SITE}/api/v1/hadeeths/multiple/?language=${lang}&ids=${ids}`, 'json')) more[x.id] = x;
  }
  const lost = F.list.filter(r => !more[r.id]); if (lost.length) throw new Error(`${lang}: no details for ${lost.length} hadiths, such as ${lost[0].id}`);
  const ids = new Set(F.list.map(r => r.id)), gone = had.h.map(h => h[0]).filter(id => !ids.has(id));
  if (gone.length) console.log(`${lang}: no longer on the site: ${gone.join(' ')}`);
  const out = { info: F.info, version: F.version, cats, h: F.list.map(r => [r.id, r.title, r.hadith_text, r.grade, more[r.id].categories]), qd: had.qd.filter(id => ids.has(id)) };
  const D = path.join(ROOT, dir, 'd'); fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(D);
  for (let i = 0; i < F.list.length; i += 100) {
    fs.writeFileSync(path.join(D, i / 100 + '.json'), JSON.stringify(Object.fromEntries(F.list.slice(i, i + 100).map(r => {
      const m = more[r.id], d = [r.explanation, r.word_meanings || '', r.benefits, r.takhrij, lang === 'ar' ? lf(m.reference) : '', r.link];
      if (lang === 'ar') d.push(lf(m.hadeeth_intro)); return [r.id, d]; }))));
  }
  fs.writeFileSync(path.join(ROOT, dir, 'index.json'), JSON.stringify(out));
  console.log(`${lang}: ${had.version} -> ${F.version}, ${F.list.length} hadiths`);
}
(async () => { if (process.argv.includes('--check')) return check(); for (const [l, d] of Object.entries(LANGS)) await update(l, d); })()
  .catch(e => { console.error(e.message); process.exitCode = 2; });
