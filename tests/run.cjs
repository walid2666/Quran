// App health tests. Run: node tests/run.cjs   (needs Playwright + Chromium)
// PART=2/4 runs every fourth test starting from the second, so parts can run side by side.
// Every check that fails prints why; the process exits 1 if anything failed.
const fs = require('fs');
const path = require('path');
const L = require('./lib.cjs');

const results = [];
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const T = [];
const test = (name, fn) => T.push([name, fn]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function must(cond, msg) { if (!cond) throw new Error(msg); }
function noErrs(errs, where) { must(!errs.length, (where ? where + ': ' : '') + errs.slice(0, 5).join(' | ')); }

/* ---------------- data ---------------- */
test('data: every JSON file parses', () => {
  const bad = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f); else if (f.endsWith('.json')) { try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (x) { bad.push(f); } }
  });
  walk(path.join(L.ROOT, 'data'));
  must(!bad.length, 'broken JSON: ' + bad.slice(0, 5).join(', '));
});
test('data: Quran text complete (114 surahs, 6236 ayat, 604 pages, 30 juz)', () => {
  const q = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/quran.json'), 'utf8'));
  must(q.s.length === 114, 'surahs ' + q.s.length);
  must(q.s.reduce((a, s) => a + s[2].length, 0) === 6236, 'ayat count');
  must(q.s.every(s => s[2].every(t => t && t.trim().length)), 'empty ayah text');
  must(q.pg.length >= 604 && q.jz.length >= 30, 'pages/juz tables');
});
test('data: tafsir files for all 114 surahs', () => {
  for (const k of ['m', 's']) for (let i = 1; i <= 114; i++) must(fs.existsSync(path.join(L.ROOT, `data/t/${k}/${i}.json`)), `missing data/t/${k}/${i}.json`);
});
test('data: every file of the offline packs exists', () => {
  const o = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/offline.json'), 'utf8'));
  const miss = o.flatMap(g => g.f || []).filter(f => !fs.existsSync(path.join(L.ROOT, f)));
  must(!miss.length, 'missing: ' + miss.slice(0, 5).join(', '));
});
test('data: local files named in the app and the service worker exist', () => {
  const s = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8') + fs.readFileSync(path.join(L.ROOT, 'sw.js'), 'utf8');
  const refs = [...new Set([...s.matchAll(/['"(]((?:data|fonts|lib)\/[A-Za-z0-9_./-]+\.(?:json|ttf|woff2?|otf|js|css|png|mp3|svg))/g)].map(m => m[1]))];
  const miss = refs.filter(r => !fs.existsSync(path.join(L.ROOT, r)));
  must(!miss.length, 'missing: ' + miss.join(', '));
  const core = JSON.parse(s.match(/const CORE=(\[[^\]]*\])/)[1].replace(/'/g, '"'));
  core.filter(c => c !== './').forEach(c => must(fs.existsSync(path.join(L.ROOT, c)), 'service worker core file missing: ' + c));
});
test('data: inline scripts have no syntax errors', () => {
  const s = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8');
  [...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => { try { new Function(m[1]); } catch (e) { throw new Error(`script #${i}: ${e.message}`); } });
  new Function(fs.readFileSync(path.join(L.ROOT, 'sw.js'), 'utf8').replace(/self\./g, 'void 0&&self.'));
});

/* ---------------- every screen ---------------- */
const VIEWS = L.views();
async function sweep(b, base, opts, label) {
  const { ctx } = await L.phone(b, opts);
  const { p, errs } = await L.open(ctx, base, 'more', 6000);
  const fails = [];
  for (const v of VIEWS) {
    errs.length = 0;
    await p.evaluate(v => { document.querySelectorAll('.sheet.on').forEach(x => x.classList.remove('on')); document.querySelectorAll('dialog[open]').forEach(x => x.close()); location.hash = '#' + v; }, v);
    await p.waitForTimeout(900);
    const to = opts.lang === 'en' && v === 'kutub' ? 'hadith' : v; // the six books have no English edition: English mode opens Hadith instead
    const i = await p.evaluate(v => { const el = document.getElementById('v-' + v); if (!el) return { missing: 1 };
      return { on: el.classList.contains('on'), len: el.innerText.trim().length, wide: document.documentElement.scrollWidth > innerWidth + 2 }; }, to);
    if (i.missing || !i.on) fails.push(`${v}: screen did not open`);
    else if (i.len < 30) fails.push(`${v}: screen is empty`);
    if (i.wide) fails.push(`${v}: page wider than the phone`);
    if (errs.length) fails.push(`${v}: ${errs[0]}`);
  }
  if (opts.lang === 'en') must(await p.evaluate(() => document.documentElement.lang === 'en'), 'English mode did not switch the page language');
  await ctx.close();
  must(!fails.length, `${label}: ` + fails.slice(0, 8).join(' | '));
}
test('screens: all open without errors (Arabic)', (b, base) => sweep(b, base, {}, 'ar'));
test('screens: all open without errors (English)', (b, base) => sweep(b, base, { lang: 'en' }, 'en'));
test('screens: all open without errors (night skin)', (b, base) => sweep(b, base, { skin: 'night' }, 'night'));
test('screens: all open without errors (Kaaba light skin)', (b, base) => sweep(b, base, { skin: 'kaaba' }, 'kaaba'));

// Taps up to 25 buttons in every screen and fails on any JS error.
test('screens: tapping buttons inside every screen causes no errors', async (b, base) => {
  const fails = [];
  const parts = [0, 1, 2, 3].map(k => VIEWS.filter((_, i) => i % 4 === k));
  await Promise.all(parts.map(async list => {
    const { ctx } = await L.phone(b, {});
    for (const v of list) {
      const { p, errs } = await L.open(ctx, base, v, 3500);
      const n = await p.evaluate(v => { const r = document.getElementById('v-' + v); const els = [...r.querySelectorAll('button,summary,.chip,[role=tab],select,[onclick]')].filter(e => e.getClientRects().length); els.forEach((e, i) => e.setAttribute('data-cw', i)); return els.length; }, v).catch(() => 0);
      for (let i = 0; i < Math.min(n, 25); i++) {
        await p.evaluate(i => { const e = document.querySelector('[data-cw="' + i + '"]'); if (!e || !e.getClientRects().length) return;
          if (/حذف|مسح|تصفير|إعادة ضبط|سجّل صوتك|تسجيل|Delete|Reset|Clear/i.test(e.textContent)) return;
          if (e.tagName === 'SELECT') { if (e.options.length > 1) { e.selectedIndex = e.options.length - 1; e.dispatchEvent(new Event('change', { bubbles: true })); } } else e.click(); }, i).catch(() => {});
        await p.waitForTimeout(250);
      }
      if (errs.length) fails.push(`${v}: ${errs[0]}`);
      await p.close();
    }
    await ctx.close();
  }));
  must(!fails.length, fails.slice(0, 8).join(' | '));
});

/* ---------------- every device: sizes and old phones ---------------- */
// The narrowest and widest phones and tablets, upright and sideways: nothing may stick out of the screen
// or be drawn over its neighbour in the header, and the two fixed bars must leave most of the screen free.
const SIZES = [[360, 374], [424, 360], [475, 751], [704, 933], [852, 883], [280, 653], [320, 568], [360, 780], [440, 956], [568, 320], [844, 390], [673, 841], [768, 1024], [1024, 768], [1024, 1366], [1366, 1024]].filter(z => !process.env.SIZE || z[0] === +process.env.SIZE);
test('devices: every screen fits phones and tablets of all sizes, upright and sideways', async (b, base) => {
  const fails = [], q = SIZES.slice();
  await Promise.all([0, 1, 2].map(async () => {
    for (let z; (z = q.shift());) {
      const { ctx } = await L.phone(b, { size: z });
      const { p, errs } = await L.open(ctx, base, 'more', 5000);
      for (const v of VIEWS) {
        errs.length = 0;
        await p.evaluate(v => { location.hash = '#' + v; }, v); await p.waitForTimeout(500);
        const r = await p.evaluate(v => {
          const W = innerWidth, o = [], el = document.getElementById('v-' + v);
          if (!el.classList.contains('on')) o.push('did not open');
          if (document.documentElement.scrollWidth > W + 1) o.push('wider than the screen');
          for (const e of el.querySelectorAll('*')) {
            if (e.closest('svg')) continue; const R = e.getBoundingClientRect(); if (!R.width || !R.height || (R.right <= W + 2 && R.left >= -2)) continue;
            let c = e.parentElement; while (c && c !== document.body && !/auto|scroll|hidden/.test(getComputedStyle(c).overflowX)) c = c.parentElement;
            if (!c || c === document.body) { o.push('sticks out: ' + (e.id || e.className || e.tagName)); break; }
          }
          const nav = document.getElementById('bnav'), hd = document.querySelector('header');
          if (nav.offsetHeight + hd.offsetHeight > innerHeight * .4) o.push('the bars cover too much of the screen');
          const B = [...hd.querySelectorAll('.top > *')].filter(x => x.getClientRects().length), br = B[0], g = document.createRange(); g.selectNodeContents(br);
          const t = g.getBoundingClientRect(); if (B.slice(1).some(x => { const R = x.getBoundingClientRect(); return R.left < t.right - 1 && R.right > t.left + 1; })) o.push('a header button covers the app name');
          return o; }, v);
        r.concat(errs).forEach(x => fails.push(`${z.join('x')} ${v}: ${x}`));
      }
      await ctx.close();
    }
  }));
  must(!fails.length, fails.length + ' problems: ' + fails.slice(0, 8).join(' | '));
});

// The printed mushaf lines must fit the page without words touching, also after the phone is turned or unfolded.
test('devices: mushaf lines fit every width, also after turning or unfolding', async (b, base) => {
  const { ctx } = await L.phone(b, { size: [360, 780] });
  const { p, errs } = await L.open(ctx, base, 'mushaf', 5000);
  const chk = (root, z) => p.evaluate(([root, z]) => {
    const l = [...document.querySelectorAll(root + ' .mpl')]; if (l.length < 10) return z + ': page not shown';
    const full = l.map(x => [...x.children].reduce((a, c) => a + c.getBoundingClientRect().width, 0) / x.clientWidth);
    const i = l.findIndex((x, i) => full[i] > 1 || x.scrollWidth > x.clientWidth + 1); if (i >= 0) return `${z}: line ${i + 1} is wider than the page (${full[i].toFixed(3)}, ${l[i].scrollWidth} in ${l[i].clientWidth}, font ${getComputedStyle(l[i]).fontSize}, window ${innerWidth})`;
    return Math.max(...full) < .8 && parseFloat(getComputedStyle(l[0]).fontSize) < 43 ? z + ': text did not grow with the page' : ''; }, [root, z]);
  const fails = [], sizes = [[360, 780], [280, 653], [320, 568], [844, 390], [673, 841], [390, 844], [1024, 1366]];
  const all = async (root, name) => { for (const z of sizes) { await p.setViewportSize({ width: z[0], height: z[1] }); await p.waitForTimeout(500); fails.push(await chk(root, name + ' ' + z.join('x'))); } };
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="18"]').click()); await p.waitForTimeout(2500); await all('#rPage', 'reader');
  await p.evaluate(() => { location.hash = '#mp/305'; }); await p.waitForTimeout(2500); await all('#mpW', 'Madina page');
  must(!fails.some(Boolean), fails.filter(Boolean).join(' | ')); noErrs(errs); await ctx.close();
});

// Foldables: opening or closing the phone in use keeps the reading place, the open sheet and the layout.
// A turning leaf carries the writing of the following page on its back, clear and readable, like a real mushaf.
test('page turn: the back of the leaf shows the writing of the next page, in both directions', async (b, base) => {
  const go = async mp => {
    const root = mp ? '#mpW' : '#rPage', { ctx } = await L.phone(b), { p, errs } = await L.open(ctx, base, mp ? 'mp/50' : 'mushaf', 4500);
    if (!mp) { await p.evaluate(() => __t.openPage(49)); await p.waitForTimeout(2500); }
    for (const [d, back] of [[1, '٥١'], [-1, '٥١']]) { // forward: page 51 behind page 50; back again: the same leaf returns
      const x = d > 0 ? 40 : 350; await p.mouse.move(x, 500); await p.mouse.down(); for (let i = 1; i <= 8; i++) { await p.mouse.move(x + d * i * 15, 500); await p.waitForTimeout(16); }
      const r = await p.evaluate(() => { const e = document.querySelector('.mfBw .mpLx'); if (!e) return null; let o = 1; for (let n = e; n && n !== document.body; n = n.parentElement) o *= +getComputedStyle(n).opacity;
        // the back is mirrored once more by the fold, so its writing must be mirrored here to be readable on the leaf
        return { o, page: document.querySelector('.mfBw .mpft').textContent, flip: /^matrix\(-1/.test(getComputedStyle(document.querySelector('.mfBw .mfI')).transform), words: e.querySelectorAll('.mpa').length }; });
      await p.mouse.up(); await p.waitForTimeout(1200);
      must(r && r.o === 1 && r.page === back && r.flip && r.words > 50, `${root} ${d > 0 ? 'next' : 'previous'}: back of the leaf is ${JSON.stringify(r)}`);
      must(await p.evaluate(() => __t.page) === (d > 0 ? 51 : 50) && !await p.evaluate(() => document.querySelector('.mfBw,.mfOn')), root + ': the turn did not finish');
    }
    noErrs(errs); await ctx.close(); };
  await Promise.all([go(false), go(true)]);
});
// An open foldable shows two mushaf pages side by side: odd page on the right, even page on the left.
test('foldables: two mushaf pages side by side when open, one when closed, at the same place', async (b, base) => {
  const OPEN = [750, 832], SHUT = [411, 960];
  const go = async mp => {
    const root = mp ? '#mpW' : '#rPage', { ctx } = await L.phone(b, { size: SHUT }); await ctx.addInitScript(() => { localStorage.setItem('qa_fsTip', '1'); });
    const { p, errs } = await L.open(ctx, base, mp ? 'mp/50' : 'mushaf', 4500);
    const size = async z => { await p.setViewportSize({ width: z[0], height: z[1] }); await p.waitForTimeout(1200); };
    const pages = () => p.evaluate(r => [...document.querySelectorAll(r + ' .mpft')].map(e => +e.textContent.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))).join('|'), root);
    const is = async (want, why) => { const g = await pages(); must(g === want, `${root}: ${why}: pages ${g}, wanted ${want}`); };
    const open = async n => { await p.evaluate(([mp, n]) => { mp ? location.hash = '#mp/' + n : __t.openPage(n - 1); }, [mp, n]); await p.waitForTimeout(1500); };
    const next = mp ? '#mpN' : '#rNext', prev = mp ? '#mpPv' : '#rPrev', tap = async q => { await p.evaluate(q => document.querySelector(q).click(), q); await p.waitForTimeout(1800); };
    if (!mp) await open(50);
    await is('50', 'closed phone');
    await size(OPEN); await is('49|50', 'opened phone');
    const fit = await p.evaluate(r => { const q = [...document.querySelectorAll(r + ' .spp')].map(e => e.getBoundingClientRect()), l = [...document.querySelectorAll(r + ' .mpl')];
      return { rtl: q[0].left > q[1].right - 1, over: l.filter(x => x.scrollWidth > x.clientWidth + 1).length, n: l.length, wide: document.documentElement.scrollWidth - innerWidth, fonts: new Set(l.map(x => getComputedStyle(x).fontSize)).size }; }, root);
    must(fit.rtl && !fit.over && fit.n > 24 && fit.wide < 2 && fit.fonts === 1, root + ': layout ' + JSON.stringify(fit));
    await size(SHUT); await is('50', 'closed again');
    await size(OPEN); await tap(next); await is('51|52', 'next'); await tap(prev); await tap(prev); await is('47|48', 'back twice');
    const drag = async d => { const x = d > 0 ? 100 : 620; await p.mouse.move(x, 500); await p.mouse.down(); for (let i = 1; i <= 12; i++) { await p.mouse.move(x + d * i * 30, 500); await p.waitForTimeout(16); }
      const mid = await p.evaluate(() => ({ on: __t.mf.on, sp: __t.mf.sp, pr: __t.mf.pr })); await p.mouse.up(); await p.waitForTimeout(1300); must(mid.on && mid.sp && mid.pr > .15 && mid.pr < .95, root + ': the leaf did not follow the finger ' + d + JSON.stringify(mid)); };
    await drag(1); await is('49|50', 'dragged forward'); await drag(-1); await is('47|48', 'dragged back');
    must(await p.evaluate(r => !document.querySelector('.mfBw,.mfOn') && document.querySelectorAll('.sp2').length === 1, root), root + ': pieces of the turning leaf were left behind');
    await open(1); await is('1|2', 'opening pages'); if (mp) { await tap(prev); await is('1|2', 'before the first page'); }
    await open(604); await is('603|604', 'last pages');
    if (mp) { await tap(next); await is('603|604', 'after the last page'); }
    await open(50); await tap(`[data-spt]:not([hidden])`); await is('50', 'one page chosen'); await tap('[data-spt]'); await is('49|50', 'two pages chosen');
    // full screen by one tap, tafsir by a double tap on the left page
    const w = () => p.evaluate(r => { const e = document.querySelectorAll(r + ' .spp')[1].querySelectorAll('.mpa')[60], q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, root);
    let c = await w(); await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(700); must(await p.evaluate(() => document.documentElement.classList.contains('fsr')), root + ': a tap did not fill the screen');
    must(await p.evaluate(r => { const q = document.querySelector(r).getBoundingClientRect(); return q.height < innerHeight; }, root), root + ': the two pages do not fit the full screen');
    await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(900); c = await w(); await p.touchscreen.tap(c.x, c.y); await p.touchscreen.tap(c.x, c.y); await p.waitForTimeout(1200);
    must(await p.evaluate(() => document.querySelector('#sheet').classList.contains('on')), root + ': double tap did not open the tafsir'); await p.goBack(); await p.waitForTimeout(600);
    // recitation reaches the left page without turning, and closing the phone shows the page being recited
    await open(49); await p.evaluate(([r]) => { const g = +document.querySelectorAll(r + ' .spp')[1].querySelector('.mpa').dataset.g; __t.play(g + 1); }, [root]); await p.waitForTimeout(700);
    await is('49|50', 'reciting on the left page'); await size(SHUT); await is('50', 'closed while reciting page 50'); await p.evaluate(() => document.querySelector('#pStop').click());
    // live correction goes on after the phone is opened
    await open(604); await p.evaluate(() => { window.__say = ['قل هو الله أحد', 'الله الصمد']; [...document.querySelectorAll('#rLv,#mpLv')].find(e => e.offsetParent).click(); }); await p.waitForTimeout(1500);
    const ok = () => p.evaluate(r => document.querySelectorAll(r + ' .lvOk').length, root), n0 = await ok(); await size(OPEN); const n1 = await ok(); must(n0 >= 5 && n1 === n0, `${root}: live correction marks ${n0} before opening the phone, ${n1} after`);
    await p.evaluate(() => document.querySelector('#lvX').click()); await p.waitForTimeout(500);
    if (mp) { // the memorization test keeps one page
      await p.evaluate(() => { location.hash = '#ptest'; }); await p.waitForTimeout(800); await p.evaluate(() => { document.querySelector('#ptP').value = 50; document.querySelector('#ptGo').click(); }); await p.waitForTimeout(2000);
      await is('50', 'memorization test'); must(await p.evaluate(() => !!document.querySelector('#ptBar')), 'memorization test did not start'); }
    else { // coloured tajweed is one flowing page
      await open(50); await tap('#tjBtn'); must(await p.evaluate(() => !document.querySelector('#rPage .sp2') && document.querySelector('#rTitle').textContent === 'صفحة ٥٠'), 'tajweed page is not page 50 alone'); await tap('#tjBtn'); await is('49|50', 'tajweed off'); }
    noErrs(errs); await ctx.close(); };
  await Promise.all([go(false), go(true)]);
});
test('foldables: opening and closing the phone keeps the place and the layout', async (b, base) => {
  const { ctx } = await L.phone(b, { size: [411, 960] }), fails = [];
  const { p, errs } = await L.open(ctx, base, 'names', 5000);
  const steps = { fold: [[750, 832], [832, 750], [411, 960]], wide: [[475, 751], [704, 933], [933, 704], [475, 751]], flip: [[411, 1006], [360, 374], [411, 1006]] };
  const mark = () => p.evaluate(() => { const y = document.querySelector('header').getBoundingClientRect().bottom + 14; const e = document.elementsFromPoint(innerWidth / 2, y).find(x => x.closest('.view.on') && !x.classList.contains('view') && x.offsetHeight < innerHeight); window.__m = e; return e ? e.textContent.trim().slice(0, 30) : ''; });
  for (const [v, y] of [['names', 2500], ['adhkar', 1800], ['stats', 1500], ['sira', 2000]]) {
    await p.evaluate(v => { location.hash = '#' + v; }, v); await p.waitForTimeout(1200);
    for (const k in steps) {
      await p.setViewportSize({ width: 411, height: 960 }); await p.waitForTimeout(700); await p.evaluate(y => scrollTo(0, y), y); await p.waitForTimeout(400);
      const m = await mark(); if (!m) { fails.push(v + ': nothing to follow'); break; }
      for (const z of steps[k]) {
        await p.setViewportSize({ width: z[0], height: z[1] }); await p.waitForTimeout(800);
        const r = await p.evaluate(() => { const r = __m.getBoundingClientRect(), y = document.querySelector('header').getBoundingClientRect().bottom + 14; return { off: Math.round(Math.max(r.top - y, y - r.bottom)), wide: document.documentElement.scrollWidth - innerWidth }; });
        if (r.off > 60) fails.push(`${v} ${k} ${z.join('x')}: «${m}» moved ${r.off}px away`); if (r.wide > 1) fails.push(`${v} ${k} ${z.join('x')}: wider than the screen`);
      }
    }
  }
  await p.evaluate(() => { document.querySelector('#night').click(); }); await p.waitForTimeout(700);
  for (const z of [[750, 832], [360, 374], [411, 960]]) {
    await p.setViewportSize({ width: z[0], height: z[1] }); await p.waitForTimeout(700);
    must(await p.evaluate(() => { const r = document.querySelector('#skinDlg').getBoundingClientRect(); return r.height > 100 && r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1; }), 'settings sheet is off the screen at ' + z.join('x'));
  }
  must(!fails.length, fails.slice(0, 8).join(' | ')); noErrs(errs); await ctx.close();
});

// iPhones that stop at iOS 12-16.3 refuse the whole script when it holds one of these, and the app never opens.
test('devices: the scripts hold nothing that old iPhones cannot read', () => {
  const s = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8');
  const js = [...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).concat(fs.readFileSync(path.join(L.ROOT, 'sw.js'), 'utf8'));
  const BAD = { 'lookbehind (?<= or (?<!': /\(\?<[=!]/, 'optional chaining ?.': /[\w$)\]]\?\.[A-Za-z_$([]/, '?? operator': /[^?\s(\[]\s*\?\?=?\s*[\w'"`([]/, '||= or &&=': /(\|\||&&)=/,
    '.at() / replaceAll / structuredClone': /\.at\(|\.replaceAll\(|structuredClone/, 'private #field': /this\.#/, 'main script as a bare block': /^\s*(\/\*(?:(?!\*\/)[\s\S])*\*\/\s*)?\{/ };
  js.forEach((t, i) => Object.entries(BAD).forEach(([n, r]) => { const m = r.exec(t); must(!m, `script #${i}: ${n} near «${m && t.slice(Math.max(0, m.index - 40), m.index + 40)}»`); }));
});

// Pretends the browser is an old one, so the stylesheet is rewritten as it is on an old phone.
test('devices: the page is laid out properly when the browser lacks new CSS', async (b, base) => {
  const { ctx } = await L.phone(b, { size: [360, 640] });
  await ctx.addInitScript(() => { CSS.supports = () => false; });
  const { p, errs } = await L.open(ctx, base, 'more', 5000);
  const r = await p.evaluate(() => { const n = document.getElementById('bnav').getBoundingClientRect(), c = document.querySelector('head style').textContent;
    return { nav: [n.left, n.right, n.bottom], left: (c.match(/color-mix\(|[;{\s]inset(-inline)?:|[;{\s]aspect-ratio:(?!390|1[;}])|\dcqw|overflow-x:clip/g) || []).join(), wide: document.documentElement.scrollWidth, h: innerHeight }; });
  must(!r.left, 'not rewritten: ' + r.left); must(r.nav[0] === 0 && r.nav[1] === 360 && r.nav[2] === r.h, 'bottom bar is not across the screen: ' + r.nav); must(r.wide <= 361, 'page is wider than the screen');
  await p.evaluate(() => { location.hash = '#mp'; }); await p.waitForTimeout(2500);
  const f = await p.evaluate(() => { const o = document.querySelector('#v-mp .opn').getBoundingClientRect(); return o.height / o.width; });
  must(Math.abs(f - 1180 / 720) < .03, 'opening page frame is out of shape: ' + f);
  noErrs(errs); await ctx.close();
});

// Quran text drawn in a font that lacks its marks shows empty boxes. Hafs text needs the Hafs font;
// the converted marks (U+08F0-08F2) must not be drawn in the Hafs font.
async function glyphs(b, base, qf) {
  const { ctx } = await L.phone(b, { qf });
  const bad = new Set();
  for (const v of [...VIEWS, 'mushaf']) {
    const { p } = await L.open(ctx, base, v, 3000);
    const scan = () => p.evaluate(() => { const r = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) { const t = n.nodeValue, h = /[\u065E\u0657\u0656]/.test(t), a = /[\u08F0-\u08F2]/.test(t); if (!h && !a) continue;
        const e = n.parentElement; if (!e.getClientRects().length) continue; const ff = getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim();
        const isH = /Hafs/i.test(ff); if ((h && !isH) || (a && isH)) r.push(`${(e.className || e.tagName).toString().slice(0, 30)} in ${ff}`); } return r; }).catch(() => []);
    (await scan()).forEach(x => bad.add(v + ': ' + x));
    if (v === 'mushaf') { await p.evaluate(() => document.querySelector('#v-mushaf [data-s="112"]').click()); await p.waitForTimeout(2500); (await scan()).forEach(x => bad.add('reader: ' + x)); }
    await p.close();
  }
  await ctx.close();
  must(!bad.size, [...bad].slice(0, 6).join(' | '));
}
test('quran text: no empty-box marks with the Madinah (Hafs) font', (b, base) => glyphs(b, base, 'hafs'));
test('quran text: no empty-box marks with the Amiri font', (b, base) => glyphs(b, base, 'amiri'));

/* ---------------- features ---------------- */
test('mushaf: surah, juz and page lists, opening a surah', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mushaf');
  must(await p.evaluate(() => document.querySelectorAll('#v-mushaf [data-s]').length) === 114, 'surah list is not 114');
  await p.evaluate(() => document.querySelector('#v-mushaf [data-m="j"]').click()); await p.waitForTimeout(400);
  must(await p.evaluate(() => document.querySelectorAll('#v-mushaf [data-j]').length) === 30, 'juz list is not 30');
  await p.evaluate(() => document.querySelector('#v-mushaf [data-j="29"]').click()); await p.waitForTimeout(2500);
  must(await p.evaluate(() => !document.querySelector('#reader').hidden && document.querySelectorAll('#reader [data-g]').length > 20), 'juz 30 did not open');
  await p.evaluate(() => { location.hash = '#mushaf'; }); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-m="p"]').click()); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-m="s"]').click()); await p.waitForTimeout(400);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="1"]').click()); await p.waitForTimeout(2500);
  must(await p.evaluate(() => document.querySelectorAll('#reader [data-g]').length > 20), 'Al-Baqarah did not open');
  noErrs(errs); await ctx.close();
});

test('mushaf: Madina page view shows pages and turns', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mp/1', 6000);
  must(await p.evaluate(() => document.querySelectorAll('#mpW .mpa').length > 20), 'page 1 has no words');
  await p.evaluate(() => { location.hash = '#mp/604'; }); await p.waitForTimeout(2500);
  must(await p.evaluate(() => document.querySelectorAll('#mpW .mpa').length > 40), 'page 604 has no words');
  noErrs(errs); await ctx.close();
});

test('mushaf: one tap fills the screen at once and leaves no dark spot; a double tap still opens the tafsir', async (b, base) => {
  const go = async mp => {
    const { ctx } = await L.phone(b, { skin: 'night_green' }); await ctx.addInitScript(() => { localStorage.setItem('qa_fsTip', '1'); const rf = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = function (...a) { window.__fs = 1; return rf.apply(this, a); }; });
    const { p, errs } = await L.open(ctx, base, mp ? 'mp/6' : 'mushaf', 4500);
    if (!mp) { await p.evaluate(() => __t.openPage(5)); await p.waitForTimeout(2500); }
    await p.evaluate(() => { document.querySelector('#ctip')?.remove(); document.querySelectorAll('.pulse').forEach(e => e.classList.remove('pulse')); });
    const root = mp ? '#mpW' : '#rPage', H = 'document.documentElement.classList.contains("fsr")';
    const word = await p.evaluate(r => { const e = document.querySelectorAll(r + ' .mpa')[45], q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, g: +e.dataset.g }; }, root);
    await p.evaluate(() => { window.__d = null; addEventListener('click', e => { const t = e.timeStamp; new MutationObserver((m, o) => { window.__d = performance.now() - t; o.disconnect(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); }, { capture: true, once: true }); });
    await p.touchscreen.tap(word.x, word.y); await p.waitForTimeout(700);
    must(await p.evaluate(H), root + ': one tap did not fill the screen');
    must(await p.evaluate(() => !window.__fs && !document.fullscreenElement), root + ': asked the browser for its own full screen, which shows the exit notice');
    const bars = await p.evaluate(() => ['header', '#bnav', '#reader .rbar', '.mpbar'].filter(q => { const e = document.querySelector(q); return e && e.getClientRects().length; })); must(!bars.length, `${root}: still showing ${bars}`);
    const d = await p.evaluate(() => window.__d); must(d != null && d < 200, `${root}: full screen started ${d} ms after the tap`);
    const spots = await p.evaluate(r => [...document.querySelectorAll(r + ' .mpa')].filter(e => getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)').length, root); must(spots === 0, `${root}: ${spots} words have a spot behind them`);
    must(await p.evaluate(r => getComputedStyle(document.querySelector(r + ' .mpa')).webkitTapHighlightColor, root) === 'rgba(0, 0, 0, 0)', root + ': the browser draws its own tap spot');
    await p.touchscreen.tap(195, 300); await p.waitForTimeout(900); must(!await p.evaluate(H), root + ': a second tap did not bring the buttons back');
    const w2 = await p.evaluate(r => { const e = document.querySelectorAll(r + ' .mpa')[45], q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }, root);
    await p.touchscreen.tap(w2.x, w2.y); await p.touchscreen.tap(w2.x, w2.y); await p.waitForTimeout(1200);
    const s = await p.evaluate(() => ({ on: document.querySelector('#sheet').classList.contains('on'), g: document.querySelector('#shRef').textContent.replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).match(/\d+/)?.[0], fs: document.documentElement.classList.contains('fsr') }));
    must(s.on && +s.g === word.g - 6 && !s.fs, `${root}: double tap gave ${JSON.stringify(s)}, wanted the tafsir of ayah ${word.g - 6}`);
    await p.goBack(); await p.waitForTimeout(500);
    must(await p.evaluate(r => !document.querySelector('#sheet').classList.contains('on') && document.querySelector(r).offsetWidth > 0, root), root + ': Back did not return from the tafsir to the page');
    noErrs(errs); await ctx.close(); };
  await Promise.all([go(false), go(true)]);
});

test('mushaf: the two opening pages have the illuminated frame and the text stays inside it', async (b, base) => {
  const fit = () => { const o = [...document.querySelectorAll('.opn')].find(e => e.offsetWidth); if (!o) return 'no frame'; const L = o.querySelector('#mpL,.mpLx,.onx'), B = L.getBoundingClientRect();
    const R = B.width / 2 + 1, X = B.left + B.width / 2, Y = B.top + B.height / 2;
    const out = [...L.querySelectorAll('.mpa,.w,.mpb,.ay')].flatMap(e => { const g = document.createRange(); g.selectNodeContents(e); return [...g.getClientRects()]; }).filter(r => { const y = (r.top + r.bottom) / 2 - Y; return Math.max(Math.hypot(r.left - X, y), Math.hypot(r.right - X, y)) > R; }).length;
    const over = [...L.querySelectorAll('.mpl')].some(l => [...l.children].some((e, i, a) => i && e.getBoundingClientRect().right > a[i - 1].getBoundingClientRect().left + 1));
    const g = new Set([...L.querySelectorAll('[data-g]')].map(e => e.dataset.g)).size; return [g, out, over].join(); };
  const go = async (o, w) => { const { ctx } = await L.phone(b, o); await ctx.addInitScript(t => localStorage.setItem('qa_tj', t), o.tj ? '1' : '0'); const { p, errs } = await L.open(ctx, base, 'mp/1', 4500);
    await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(500);
    let r = await p.evaluate(fit); must(r === '7,0,false', `Fatiha at ${w}: ${r}`);
    await p.evaluate(() => { location.hash = '#mp/2'; }); await p.waitForTimeout(2000); r = await p.evaluate(fit); must(r === '5,0,false', `Baqarah at ${w}: ${r}`);
    await p.evaluate(() => { location.hash = '#mushaf'; }); await p.waitForTimeout(600);
    for (const [s, n] of [[0, 7], [1, 5]]) { await p.evaluate(s => document.querySelector(`#v-mushaf [data-s="${s}"]`).click(), s); await p.waitForTimeout(2000); r = await p.evaluate(fit); must(r === n + ',0,false', `reader surah ${s + 1} at ${w}${o.tj ? ' tajweed' : ''}: ${r}`); }
    const tint = () => p.evaluate(async () => { const v = document.documentElement.style.getPropertyValue('--opn'); return v ? (await (await fetch(v.slice(4, -1).replace(/"/g, ''))).text()).match(/<style>.*?<\/style>/)[0] : ''; });
    const t0 = await tint(); await p.evaluate(() => { document.documentElement.dataset.skin = 'othmani'; }); await p.waitForTimeout(600); const t1 = await tint(); must(t0 && t1 && t0 !== t1, 'frame colours do not follow the theme');
    await p.evaluate(() => { location.hash = '#mp/3'; }); await p.waitForTimeout(1500); must(await p.evaluate(() => !document.querySelector('#mpW .opn') && !!document.querySelector('#mpW .mphd')), 'page 3 should be a plain page');
    noErrs(errs); await ctx.close(); };
  await Promise.all([go({}, 390), go({ tj: 1 }, 320), go({ tj: 1, qf: 'kufi' }, 390), go({ lang: 'en' }, 412)]);
});

const STYLES = ['amiri', 'naskh', 'sch', 'lateef', 'kufi'];
test('writing styles: every page keeps the full Quran text, word for word', async (b, base) => {
  for (const qf of ['hafs', 'amiri']) { const { ctx } = await L.phone(b, { qf }); const { p, errs } = await L.open(ctx, base, 'mp/50', 4000);
    await p.evaluate(() => __t.ws.pick('amiri'));
    const r = await p.evaluate(async () => { const got = {}, bad = [], d = document.createElement('div');
      for (let n = 1; n <= 604; n += 40) (await Promise.all(Array.from({ length: Math.min(40, 605 - n) }, (_, i) => fetch(`data/mq/${n + i}.json`).then(x => x.json())))).forEach(L => __t.ws.lines(L).forEach(l => { if (typeof l[0] !== 'string') l.forEach(w => { if (!w[1]) bad.push('empty word in ' + w[0]); (got[w[0]] = got[w[0]] || []).push(w[1]); }); }));
      for (let g = 0; g < 6236; g++) { d.innerHTML = (got[g] || []).join(' '); const num = d.querySelectorAll('.wsn').length; d.querySelectorAll('.wsn').forEach(e => e.remove()); if (num !== 1 || d.textContent.replace(/\s/g, '') !== __t.ws.text(g).replace(/\s/g, '')) bad.push(g); }
      return bad; });
    must(!r.length, `${qf}: ${r.length} ayat differ: ${r.slice(0, 5)}`); noErrs(errs); await ctx.close(); }
});
test('writing styles: lines fit the page and the round frame in each style, in both page views', async (b, base) => {
  await Promise.all(STYLES.map(async (id, k) => { const w = [320, 360, 390, 412, 768][k]; const { ctx } = await L.phone(b, { size: [w, 844] }); const { p, errs } = await L.open(ctx, base, 'mp/50', 4500);
    await p.click('#mpOut [data-wsopen]'); await p.waitForTimeout(400); must(await p.evaluate(() => document.querySelectorAll('#wsL .wsC').length) === 6, 'six choices expected');
    await p.click(`#wsL [data-ws=${id}]`); await p.waitForTimeout(1500);
    const fit = root => p.evaluate(root => { const W = document.querySelector(root), L = W.querySelector('#mpL,.mpLx'), B = L.getBoundingClientRect(), op = !!W.querySelector('.opn'), out = [];
      if (!document.documentElement.dataset.ws || !L.querySelector('.wsn')) return 'style not shown';
      L.querySelectorAll('.mpl').forEach((l, i) => { const c = [...l.children].map(e => e.getBoundingClientRect()); c.forEach((r, j) => { if (r.left < B.left - 1.5 || r.right > B.right + 1.5) out.push('line ' + i + ' too wide'); if (j && r.right > c[j - 1].left + 1) out.push('line ' + i + ' words overlap'); if (op) { const R = B.width / 2 + 1, y = (r.top + r.bottom) / 2 - B.top - B.height / 2, X = B.left + B.width / 2; if (Math.max(Math.hypot(r.left - X, y), Math.hypot(r.right - X, y)) > R) out.push('outside the circle'); } }); });
      return out.slice(0, 3).join(); }, root);
    for (const n of [50, 1, 2, 3, 187, 262, 340, 482, 586, 600, 604]) { await p.evaluate(n => { location.hash = '#mp/' + n; }, n); await p.waitForTimeout(700); const r = await fit('#mpW'); must(!r, `${id} ${w}px page ${n}: ${r}`); }
    await p.evaluate(() => { location.hash = '#mushaf'; }); await p.waitForTimeout(500);
    for (const n of [0, 1, 49]) { await p.evaluate(n => __t.openPage(n), n); await p.waitForTimeout(900); const r = await fit('#rPage'); must(!r, `${id} reader page ${n + 1}: ${r}`); }
    await p.reload(); await p.waitForTimeout(4000); must(await p.evaluate(() => document.documentElement.dataset.ws) === id, id + ' was not kept');
    await p.evaluate(() => { __t.openPage(49); __t.ws.pick('madina'); }); await p.waitForTimeout(1500);
    must(await p.evaluate(() => !document.documentElement.dataset.ws && !document.querySelector('.wsn') && document.querySelectorAll('#rPage .mpa').length > 40), 'could not go back to the Madinah style');
    noErrs(errs); await ctx.close(); }));
});

test('tafsir: long press opens the sheet with Muyassar and Saadi', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mushaf');
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="0"]').click()); await p.waitForTimeout(2500);
  const xy = await p.evaluate(() => { const r = document.querySelector('#reader [data-g]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await p.mouse.move(xy[0], xy[1]); await p.mouse.down(); await p.waitForTimeout(900); await p.mouse.up(); await p.waitForTimeout(2000);
  must(await p.evaluate(() => document.querySelector('#sheet').classList.contains('on')), 'tafsir sheet did not open');
  for (const t of ['الميسر', 'السعدي (مفصّل)', 'غريب الكلمات']) {
    await p.evaluate(t => [...document.querySelectorAll('#sheet button')].find(b => b.textContent.trim() === t).click(), t); await p.waitForTimeout(1500);
    must(!(await p.evaluate(() => /تعذّر/.test(document.querySelector('#sheet').innerText))), t + ' did not load');
  }
  noErrs(errs); await ctx.close();
});

test('audio: reciter question, recitation plays and moves ayah by ayah', async (b, base) => {
  const { ctx, audio } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mushaf');
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="111"]').click()); await p.waitForTimeout(2500);
  await p.evaluate(() => document.querySelector('#playHere').click()); await p.waitForTimeout(800);
  must(await p.evaluate(() => { const d = document.querySelector('#rqDlg'); return !!d && !!d.getClientRects().length; }), 'reciter question did not show');
  await p.evaluate(() => [...document.querySelectorAll('#rqDlg button')].find(b => b.textContent.includes('شغّل')).click());
  await p.waitForTimeout(9000);
  const files = audio.filter(u => /everyayah/.test(u)).map(u => u.split('/').pop());
  must(files.includes('112001.mp3') && files.includes('112003.mp3'), 'did not advance through the ayat: ' + files.join(','));
  noErrs(errs); await ctx.close();
});

test('audio: a reciter already chosen plays at once, without the list of reciters', async (b, base) => {
  const { ctx, audio } = await L.phone(b), { p, errs } = await L.open(ctx, base, 'mushaf', 3000);
  const asked = () => p.evaluate(() => document.querySelector('#rqDlg').classList.contains('on')), last = () => audio.filter(u => /\.mp3/.test(u)).pop() || '';
  const choose = v => p.evaluate(v => { const s = document.querySelector('#reader .recSel'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  const plays = async (what, click) => { await p.evaluate(() => { const w = document.querySelector('#au'); w.pause(); window.__pl = 0; w.addEventListener('play', () => __pl++, { once: true }); }); audio.length = 0; await click(); await p.waitForTimeout(1500);
    must(!(await asked()), what + ': asked for the reciter again'); must(await p.evaluate(() => __pl > 0 && __t.hf.on), what + ': did not play'); must(!(await p.evaluate(() => document.querySelector('.sheet.on'))), what + ': a sheet stayed open'); };
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="111"]').click()); await p.waitForTimeout(1500);
  await choose('alafasy|t');
  await plays('top bar', () => p.click('#playHere')); must(/Alafasy/i.test(last()), 'not the chosen reciter: ' + last());
  await p.evaluate(() => __t.openPage(0)); await p.waitForTimeout(1500);
  await p.dblclick('#rPage .ay[data-g="5"]'); await p.waitForTimeout(700);
  await plays('verse sheet', () => p.click('#aListen'));
  await p.evaluate(() => { location.hash = 'mp/3'; }); await p.waitForTimeout(3000);
  await plays('page view', () => p.click('#mpPlay'));
  // a reciter who did not record this surah: the list opens, so the button is never silent
  await p.evaluate(() => { location.hash = 'listen'; }); await p.waitForTimeout(800);
  await p.evaluate(() => { const s = document.querySelector('#recBar .rkS'); s.value = 'MY'; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#recs .rec').click(); document.querySelector('#au').pause(); });
  await p.evaluate(() => { location.hash = 'mp/3'; }); await p.waitForTimeout(2500); await p.click('#mpPlay'); await p.waitForTimeout(700);
  must(await asked(), 'the list should open when the chosen reciter did not record the surah');
  noErrs(errs); await ctx.close();
});

test('audio: turning the page moves the recitation to the new page, in both mushaf views', async (b, base) => {
  const go = async mp => {
    const { ctx, audio } = await L.phone(b), { p, errs } = await L.open(ctx, base, mp ? 'mp/1' : 'mushaf', 4500), root = mp ? '#mpW' : '#rPage';
    const at = () => p.evaluate(() => ({ page: __t.page, g: __t.hf.g, on: __t.hf.on, paused: document.querySelector('#au').paused }));
    const shown = g => p.evaluate(([r, g]) => !!document.querySelector(`${r} .ay.cur[data-g="${g}"]`), [root, g]);
    const tap = q => p.evaluate(q => document.querySelector(q).click(), q), next = mp ? '#mpN' : '#rNext', prev = mp ? '#mpPv' : '#rPrev';
    const open = n => p.evaluate(([mp, n]) => { mp ? location.hash = '#mp/' + n : __t.openPage(n - 1); }, [mp, n]);
    const is = async (page, lo, hi, why) => { const a = await at(); must(a.page === page && a.g >= lo && a.g <= hi && a.on && !a.paused, `${root}: ${why}: ${JSON.stringify(a)}, wanted page ${page}, verse ${lo}-${hi}`); must(await shown(a.g), `${root}: ${why}: the recited verse is not marked`); };
    if (!mp) { await open(1); await p.waitForTimeout(1500); }
    await p.evaluate(() => { __t.play(0); }); await p.waitForTimeout(700); await is(1, 0, 3, 'start');
    await tap(next); await p.waitForTimeout(3200); await is(2, 7, 11, 'next page'); // al-Baqarah begins at verse 7 (from 0)
    must(audio.some(u => u.endsWith('/001001.mp3')) && audio.some(u => /\/002001\.mp3$/.test(u)), root + ': al-Baqarah was not recited after the turn');
    // by finger
    await p.mouse.move(60, 500); await p.mouse.down(); for (let i = 1; i <= 10; i++) { await p.mouse.move(60 + i * 25, 500); await p.waitForTimeout(16); } await p.mouse.up(); await p.waitForTimeout(1500);
    await is(3, 12, 23, 'turned by finger');
    await tap(prev); await p.waitForTimeout(1900); await is(2, 7, 11, 'previous page');
    // the recitation turns the page by itself, and does not start the page again
    await p.evaluate(() => __t.play(11)); await p.waitForTimeout(300); const h0 = await p.evaluate(() => { window.__ls = 0; document.querySelector('#au').addEventListener('loadstart', () => __ls++); return history.length; }); await p.evaluate(() => __t.hf.ended()); await p.waitForTimeout(350);
    // the same paper turn as by hand, while the verse is already recited
    const mid = await p.evaluate(() => ({ on: __t.mf.on, pr: __t.mf.pr, leaf: !!document.querySelector('.mfBw'), g: __t.hf.g, page: __t.page, cur: !!document.querySelector('.ay.cur[data-g="12"]') })); must(mid.on && mid.cur && mid.leaf && mid.pr > 0 && mid.pr < 1 && mid.g === 12 && mid.page === 2, `${root}: the leaf did not turn by itself: ${JSON.stringify(mid)}`);
    must(await p.evaluate(() => new Promise(ok => setTimeout(() => ok(__t.mf.on && __t.mf.pr > .2 && __t.mf.pr < .95), 700))), root + ': the leaf is not drawn over slowly'); const starts = await p.evaluate(() => __ls); await p.waitForTimeout(1500); await is(3, 12, 14, 'reached the next page by itself'); must(await p.evaluate(h => !__t.mf.on && !document.querySelector('.mfBw,.mfOn') && history.length === h, h0), root + ': the turn by itself left something behind');
    must(starts === 1, root + ': the first verse of the page was started again');
    // while the screen is off the page is shown without the turn
    await p.evaluate(() => { __t.play(22); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); __t.hf.ended(); }); await p.waitForTimeout(500); must(await p.evaluate(() => !__t.mf.on), root + ': a turn started while the screen is off'); await is(4, 23, 24, 'screen off'); await p.evaluate(() => { delete document.hidden; });
    // paused: the turn stays quiet, and play starts from the new page
    await tap('#pPlay'); await p.waitForTimeout(300); const n0 = audio.length; await open(50); await p.waitForTimeout(1800);
    let a = await at(); must(a.page === 50 && a.paused && a.on && a.g === 293 && audio.length === n0, `${root}: turned while paused: ${JSON.stringify(a)}, ${audio.length - n0} files`);
    await tap('#pPlay'); await p.waitForTimeout(600); await is(50, 293, 296, 'play after a paused turn');
    await tap('#pStop'); await open(2); await p.waitForTimeout(1500); const n1 = audio.length; await p.waitForTimeout(600); a = await at(); must(a.page === 2 && !a.on && audio.length === n1, root + ': a turn after Stop started the recitation');
    noErrs(errs); await ctx.close(); };
  await Promise.all([go(false), go(true)]);
});
test('audio: when the next page is still loading, the recited page stays and then turns; without internet it still moves on', async (b, base) => {
  const go = async (mp, off) => {
    const { ctx } = await L.phone(b), root = mp ? '#mpW' : '#rPage'; await ctx.route(/qpc2\/p051|data\/mq\/51\.json/, async r => { if (off) return r.abort(); await sleep(6000); await r.continue().catch(() => {}); });
    const { p } = await L.open(ctx, base, mp ? 'mp/50' : 'mushaf', 2500); if (!mp) await p.evaluate(() => __t.openPage(49)); await p.waitForSelector(root + ' .mpa'); await p.waitForTimeout(500);
    const g = await p.evaluate(r => Math.max(...[...document.querySelectorAll(r + ' .mpa')].map(e => +e.dataset.g)), root);
    await p.evaluate(g => { __t.play(g); window.__s = []; const f = () => { __s.push(__t.mf.on ? 't' : __t.page); requestAnimationFrame(f); }; f(); setTimeout(() => __t.hf.ended(), 200); }, g); await p.waitForFunction(() => __t.page === 51 && !__t.mf.on, null, { timeout: 15e3 });
    const S = await p.evaluate(() => __s.filter((x, i) => x !== __s[i - 1]).join()); must(off ? /^50,(t,)?51$/.test(S) : S === '50,t,51', `${root}${off ? ' without internet' : ''}: ${S}`); await ctx.close(); };
  await Promise.all([go(false), go(true), go(false, true)]);
});
test('audio: the recitation goes on into the next surah until it is stopped, and the page turns with it', async (b, base) => {
  const go = async mp => {
    const { ctx, audio } = await L.phone(b), { p, errs } = await L.open(ctx, base, mp ? 'mp/1' : 'mushaf', 4500); if (!mp) { await p.evaluate(() => __t.openPage(0)); await p.waitForTimeout(1500); }
    const files = () => audio.map(u => u.split('/').pop()), root = mp ? '#mpW' : '#rPage';
    // the last verses of al-Fatiha from the listen button of a verse, left alone
    await p.evaluate(() => { const w = document.querySelector('#au'); window.__seq = []; w.addEventListener('timeupdate', () => { __seq.push(__t.hf.g); }); let was = false; window.__turn = 0; const f = () => { if (__t.mf.on && !was) __turn++; was = __t.mf.on; requestAnimationFrame(f); }; f(); });
    await p.dblclick(root + ' .ay[data-g="5"]'); await p.waitForTimeout(700); await p.evaluate(() => document.querySelector('#aListen').click()); await p.waitForTimeout(500);
    await p.evaluate(() => { const x = [...document.querySelectorAll('#rqDlg button')].find(b => b.textContent.includes('شغّل')); if (x && x.getClientRects().length) x.click(); });
    await p.waitForFunction(() => __t.hf.g >= 8 && __seq.includes(8) && !__t.mf.on, null, { timeout: 20e3 });
    const a = await p.evaluate(r => ({ page: __t.page, on: __t.hf.on, turn: __turn, seq: __seq.filter((x, i, A) => x !== A[i - 1]).join(), cur: !!document.querySelector(r + ' .ay.cur') }), root);
    must(a.page === 2 && a.on && a.turn === 1 && a.cur && /^5,6,7,8/.test(a.seq) && files().includes('002002.mp3'), root + ': ' + JSON.stringify(a));
    // at-Tawbah has no basmala, and the sleep timer's end of surah still stops
    await p.evaluate(() => { __t.play(1234); __t.hf.ended(); }); must(await p.evaluate(() => __t.hf.g === 1235 && /009001/.test(__t.ap.P.u)), root + ': at-Tawbah');
    await p.evaluate(() => { for (let i = 0; i < 5; i++) document.querySelector('#pSl').click(); __t.play(1234); __t.hf.ended(); }); must(await p.evaluate(() => !__t.hf.on), root + ': the sleep timer did not stop at the end of the surah');
    await p.evaluate(() => { __t.play(6235); __t.hf.ended(); }); must(await p.evaluate(() => !__t.hf.on), root + ': after an-Nas');
    noErrs(errs); await ctx.close(); };
  await Promise.all([go(false), go(true)]);
});
test('audio: turning the page with a reciter who has whole surahs only, and choosing a surah while another is recited', async (b, base) => {
  const { ctx, audio } = await L.phone(b);
  const { p, errs } = await L.open(ctx, base, 'listen', 3500);
  await p.evaluate(() => document.querySelector('#recBar [data-rf="all"]').click()); await p.waitForTimeout(600);
  must(await p.evaluate(() => { const r = [...document.querySelectorAll('#recs .rec')].find(x => /السورة كاملة/.test(x.textContent)); if (r) r.click(); return !!r; }), 'no whole-surah reciter');
  await p.evaluate(() => { location.hash = '#mp/3'; }); await p.waitForTimeout(2500);
  const full = () => audio.filter(u => /\/\d{3}\.mp3$/.test(u)).map(u => u.slice(-7, -4)), g = () => p.evaluate(() => [__t.hf.g, __t.page, __t.hf.on].join());
  await p.evaluate(() => __t.play(12)); await p.waitForTimeout(500);
  await p.evaluate(() => { location.hash = '#mp/4'; }); await p.waitForTimeout(900);
  must(full().join() === '002' && await g() === '7,4,true', 'a turn inside the surah started it again: ' + full() + ' ' + await g());
  await p.evaluate(() => { location.hash = '#mp/50'; }); await p.waitForTimeout(900);
  must(full().join() === '002,003' && await g() === '293,50,true', 'another surah did not start: ' + full() + ' ' + await g());
  // the surah ends: the next one starts and its page is shown
  await p.evaluate(() => { location.hash = '#mp/1'; }); await p.waitForFunction(() => { if (__t.hf.g !== 7) return false; document.querySelector('#au').pause(); return true; }, null, { timeout: 8e3 }); await p.waitForFunction(() => __t.page === 2 && !__t.mf.on, null, { timeout: 8e3 });
  must(/001,002/.test(full().join()), 'al-Baqarah did not follow al-Fatiha: ' + full() + ' ' + await g());
  await p.evaluate(() => document.querySelector('#pPlay').click()); await p.waitForTimeout(200);
  // three surahs share page 604: choosing one there moves to it
  await p.evaluate(() => { const s = document.querySelector('#mpSur'); s.value = '113'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(900);
  must(full().pop() === '114' && /^\d+,604,true$/.test(await g()), 'an-Nas did not start: ' + full());
  await p.evaluate(() => { const s = document.querySelector('#mpSur'); s.value = '111'; s.dispatchEvent(new Event('change')); }); await p.waitForTimeout(900);
  must(full().pop() === '112', 'al-Ikhlas on the same page did not start: ' + full());
  noErrs(errs); await ctx.close();
});
test('audio: a reciter with whole surahs: the recited ayah is marked, the page turns with it, and it starts from the page turned to', async (b, base) => {
  const { ctx, audio } = await L.phone(b), N = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/quran.json'), 'utf8')).s.map(x => x[2].length); let down = false;
  // each ayah lasts a tenth of a second from the sixth on, so the six seconds of the test sound pass over a page
  await ctx.route(/ayat_timing/, r => { if (down) return r.abort(); const s = +new URL(r.request().url()).searchParams.get('surah'); return r.fulfill({ json: Array.from({ length: N[s - 1] }, (_, i) => ({ ayah: i + 1, start_time: s === 2 ? [0, 300, 600, 900, 1200, 1500][i] ?? 1e5 + i : i * 300 })), headers: { 'access-control-allow-origin': '*' } }); });
  await ctx.route(/cdn\.mp3quran\.net/, r => { audio.push(r.request().url()); // the real server sends any part of a file, which is what makes seeking possible
    const F = fs.readFileSync(path.join(__dirname, 'fixtures', 'gap.mp3')), at = +(/bytes=(\d+)/.exec(r.request().headers().range || '') || [0, 0])[1];
    return r.fulfill({ status: 206, contentType: 'audio/mpeg', body: F.subarray(at), headers: { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-range': `bytes ${at}-${F.length - 1}/${F.length}` } }); });
  await ctx.addInitScript(() => localStorage.setItem('qa_rec', '"m253"'));
  const { p, errs } = await L.open(ctx, base, 'mp/2', 4500), st = () => p.evaluate(() => { const a = document.querySelector('#au'); return { v: __t.v(), page: __t.page, t: a.currentTime, m: a.muted, on: __t.hf.on, cur: [...new Set([...document.querySelectorAll('#mpW .ay.cur')].map(e => +e.dataset.g))].join() }; });
  await p.evaluate(() => { __t.play(7); }); await p.waitForFunction(() => __t.v() === 12 && __t.page === 3 && !__t.mf.on, null, { timeout: 8e3 }); let s = await st(); must(s.cur === '12' && !s.m && s.on, 'did not follow the ayat: ' + JSON.stringify(s));
  // back by hand: the sound goes back to the first ayah of that page, without loading the surah again
  const n = audio.length; await p.evaluate(() => { location.hash = '#mp/2'; }); await p.waitForFunction(() => __t.page === 2 && document.querySelector('#mpW .ay.cur'), null, { timeout: 5e3 }); s = await st(); must(s.page === 2 && s.v <= 11 && s.t < 1.6 && audio.length === n && s.cur === String(s.v), 'turned back: ' + JSON.stringify(s));
  // another surah: starts from the page, not from its beginning
  await p.evaluate(() => document.querySelector('#au').pause()); await p.evaluate(() => { location.hash = '#mp/51'; }); await p.waitForTimeout(700); await p.evaluate(() => document.querySelector('#pPlay').click()); await p.waitForTimeout(500);
  s = await st(); must(s.v >= 302 && s.v <= 305 && s.page === 51 && s.t >= 2.6 && !s.m && /003\.mp3$/.test(audio[audio.length - 1]), 'did not start from the page: ' + JSON.stringify(s));
  // no ayah times: the surah still plays aloud, and nothing pulls the page back
  down = true; await p.evaluate(() => { location.hash = '#mp/106'; }); await p.waitForTimeout(1200); s = await st(); must(s.on && !s.m && s.v === null && s.page === 106 && /00[45]\.mp3$/.test(audio[audio.length - 1]), 'without ayah times: ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});
test('audio: a page is fetched whole and recited as one sound, the next page is ready, the voice is whole', async (b, base) => {
  // gap.mp3 = 2 s silence + 2 s tone + 2 s silence
  const gap = fs.readFileSync(path.join(__dirname, 'fixtures', 'gap.mp3'));
  const { ctx } = await L.phone(b, {}); const asked = []; let fail = '', slow = 0;
  await ctx.route(/everyayah\.com/, async r => { const u = r.request().url(); asked.push(u.split('/').pop()); if (slow) await sleep(slow);
    return (fail && u.includes(fail) && r.request().resourceType() === 'fetch' ? r.abort() : r.fulfill({ status: 200, contentType: 'audio/mpeg', body: gap, headers: { 'access-control-allow-origin': '*' } })).catch(() => {}); });
  const { p, errs } = await L.open(ctx, base, 'listen', 3000);
  await p.evaluate(() => { window.__ls = 0; document.querySelector('#au').addEventListener('loadstart', () => __ls++); });
  const st = () => p.evaluate(() => { const a = document.querySelector('#au'), P = __t.ap.P, G = __t.ap.G; return { g: P.g, on: P.on, ld: P.ld || 0, paused: a.paused, blob: a.src.startsWith('blob:'), k: G && a.src === G.b ? G.k.map(x => x.u.split('/').pop()) : [], i: G && G.i, t: a.currentTime, at: G && G.k.map(x => x.s), u: P.u.split('/').pop(), ls: __ls, now: document.querySelector('#pNow').textContent }; });
  const until = async (f, ms, what) => { for (const e = Date.now() + ms; Date.now() < e; await p.waitForTimeout(40)) { const s = await st(); if (f(s)) return s; } throw new Error(what + ': ' + JSON.stringify(await st())); };
  const go = (g, x) => p.evaluate(([g, x]) => x ? __t.play(g) : __t.ap.go(g, false), [g, x]), tap = q => p.evaluate(q => document.querySelector(q).click(), q);
  // two ayat joined: 2 s + 2 s of sound, and next to nothing between them
  const c = await p.evaluate(async x => { const b = () => Uint8Array.from(atob(x), c => c.charCodeAt(0)).buffer, r = await __t.ap.cut(b()), C = new OfflineAudioContext(1, 1, 44100);
    const loud = d => { const v = []; for (let i = 0; i + 441 <= d.length; i += 441) { let m = 0; for (let j = i; j < i + 441; j++) m = Math.max(m, Math.abs(d[j])); v.push(m > .05); } return v; };
    const d = (await C.decodeAudioData(await new Blob([r.d, r.d]).arrayBuffer())).getChannelData(0), v = loud(d), one = loud((await C.decodeAudioData(b())).getChannelData(0)).filter(x => x).length / 100;
    return { one, off: r.off, t: r.t, len: d.length / 44100, voice: v.filter(x => x).length / 100, gap: v.slice(v.indexOf(true), v.lastIndexOf(true)).filter(x => !x).length / 100 }; }, gap.toString('base64'));
  must(Math.abs(c.voice - 2 * c.one) < .05 && Math.abs(c.len - 2 * c.t) < .01, 'the voice was cut: ' + JSON.stringify(c)); must(c.gap < .36, 'a pause was left: ' + JSON.stringify(c));
  // page 3 is verses 12 to 22 (from 0): nothing sounds before all of it is here, then it is one sound
  slow = 400; await go(12); let s = await st(); must(s.ld && s.paused && s.on && /تحميل/.test(s.now), 'the wait is not shown: ' + JSON.stringify(s));
  s = await until(s => !s.paused && s.ls, 6000, 'the page did not start'); slow = 0; must(s.k.length === 11 && s.k[0] === '002006.mp3' && s.k[10] === '002016.mp3', 'not the whole page: ' + JSON.stringify(s)); const ls = s.ls;
  for (let g = 13; g < 16; g++) { s = await until(s => s.g === g, 3500, 'did not reach verse ' + g); must(s.t - s.at[g - 12] < .2 && s.t >= s.at[g - 12] - .03, 'moved on at the wrong moment: ' + JSON.stringify(s)); }
  must(s.ls === ls && !s.paused && s.u === '002009.mp3', 'something was loaded between two ayat: ' + JSON.stringify(s)); must(asked.includes('002017.mp3') && asked.includes('002024.mp3'), 'the next page was not fetched: ' + asked.slice(-4));
  // the next page: one new sound, already here
  const n = asked.length; await p.evaluate(() => { const a = document.querySelector('#au'); a.currentTime = __t.ap.G.k[10].s + .2; }); await until(s => s.g === 22, 1500, 'last verse of the page');
  s = await until(s => s.g === 23 && !s.paused, 3200, 'did not go on to the next page'); must(s.ls === ls + 1 && !s.ld && s.k[0] === '002017.mp3', 'next page: ' + JSON.stringify(s)); must(!asked.slice(n).includes('002017.mp3'), 'the next page was fetched again');
  // another place plays the ayah asked for; stop while it is being fetched stays silent
  await go(300); s = await until(s => !s.paused, 4000, 'jump'); must(s.g === 300 && s.k[0] === '003008.mp3' && s.u === s.k[0], 'jump plays another ayah: ' + JSON.stringify(s));
  slow = 500; await go(1000); await tap('#pPlay'); await p.waitForTimeout(3000); s = await st(); must(s.paused && !s.ld && s.g === 1000, 'started after it was held: ' + JSON.stringify(s)); slow = 0;
  await tap('#pPlay'); await until(s => !s.paused && s.g === 1000, 4000, 'play after holding'); slow = 500; await go(2000); await tap('#pStop'); await p.waitForTimeout(2500); s = await st(); must(s.paused && !s.on && !s.ld, 'started after Stop: ' + JSON.stringify(s)); slow = 0;
  // repeat: the same ayah again, not the next one
  await tap('#pRep'); await go(12); s = await until(s => !s.paused, 4000, 'repeat'); must(s.k.length === 1, 'repeat: ' + JSON.stringify(s)); await p.waitForTimeout(3000); s = await st(); must(s.g === 12 && !s.paused, 'not repeated: ' + JSON.stringify(s)); for (let i = 0; i < 5; i++) await tap('#pRep');
  // an ayah that cannot be fetched plays the old way, and the recitation goes on after it
  fail = '004003'; await go(494); await until(s => s.g === 495 && !s.blob && !s.paused, 9000, 'did not move to the ayah that failed'); await until(s => s.g === 496 && s.blob && !s.paused, 9000, 'did not go on after it'); fail = '';
  // the last ayah of al-Fatiha, then the basmala and the first ayah of al-Baqarah
  await go(6); s = await until(s => s.g === 7 && !s.paused, 6000, 'did not go on into the next surah'); must(s.u === '001001.mp3' && s.k.slice(0, 2).join() === '001001.mp3,002001.mp3', 'the basmala: ' + JSON.stringify(s));
  await until(s => s.g === 7 && s.u === '002001.mp3' && s.i === 1, 4000, 'no first ayah after the basmala');
  noErrs(errs); await ctx.close();
});

test('reciters: search by name, countries, whole surahs, missing surahs, English', async (b, base) => {
  const { ctx, audio } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'listen');
  const names = () => p.evaluate(() => [...document.querySelectorAll('#recs .rec b')].map(x => x.textContent));
  const top = await names(); must(top.length === 25, 'the best known reciters should show first');
  // the three Walid asked for: in the first list, in the small list of the mushaf page, and verse by verse
  for (const [id, n, dir] of [['jaber', 'علي جابر', 'Ali_Jaber_64kbps'], ['ayyoub', 'محمد أيوب', 'Muhammad_Ayyoub_128kbps'], ['shuraim', 'سعود الشريم', 'Saood_ash-Shuraym_128kbps']]) {
    must(top.some(x => x.includes(n)), n + ' is not in the first list');
    must(await p.evaluate(id => { const o = [...document.querySelectorAll('select.recSel')]; return o.length > 0 && o.every(s => [...s.options].some(x => x.value === id + '|t')); }, id), n + ' is not in the small reciter list');
    const at = audio.length; await p.click(`#recs .rec[data-r="${id}"]`); await p.click('#lPlay'); await p.waitForTimeout(1500);
    must(audio.slice(at).some(u => u.includes('everyayah.com/data/' + dir + '/')), n + ' does not play verse by verse: ' + audio.slice(at));
    await p.evaluate(() => document.querySelector('#pStop').click());
  }
  const type = q => p.evaluate(q => { const i = document.querySelector('#recBar .rkQ'); i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); }, q);
  await type('عبدالرشيد صوفى'); must((await names()).length === 3, 'search should ignore spaces and letter forms: ' + await names());
  await type('turkey'); must((await names()).length === 7, 'search by country in English: ' + await names());
  await type('زززز'); must(await p.evaluate(() => !!document.querySelector('#recs .rkNo')), 'no message for an empty search');
  const pick = c => p.evaluate(c => { const s = document.querySelector('#recBar .rkS'); s.value = c; s.dispatchEvent(new Event('change', { bubbles: true })); }, c);
  await pick('MR'); must((await names()).length === 12, 'Mauritania: ' + await names());
  must(await p.evaluate(() => [...document.querySelectorAll('#recs .rec')].every(x => x.textContent.includes('موريتانيا'))), 'country is not written on the row');
  await p.evaluate(() => document.querySelector('#recBar [data-rf="na"]').click());
  must(await p.evaluate(() => document.querySelectorAll('#recs .rkC').length) >= 15, 'non-Arab countries should be grouped by country');
  // a reciter from the Internet Archive plays the whole surah
  await pick('TR'); await p.evaluate(() => { document.querySelector('#recs .rec').click(); const s = document.querySelector('#lSurah'); s.value = '111'; s.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#lPlay').click(); }); await p.waitForTimeout(1500);
  must(audio.some(u => /^https:\/\/archive\.org\/download\/[^/]+\/(kquran\.com_)?112\.mp3$/.test(u)), 'did not play the whole surah: ' + audio);
  // the list in the player offers every reciter; a surah the reciter did not record can't be chosen
  await p.evaluate(() => { const s = document.querySelector('#player .recSel'); s.value = '*'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(600);
  must(await p.evaluate(() => document.querySelector('#rqDlg').classList.contains('on')), '«كل القرّاء» did not open the list');
  must(await p.evaluate(() => { const s = document.querySelector('#rqBar .rkS'); s.value = 'MY'; s.dispatchEvent(new Event('change', { bubbles: true })); const r = [...document.querySelectorAll('#rqList .rqR')]; return r.length === 11 && r.some(x => x.classList.contains('off') && x.querySelector('button').disabled); }), 'Malaysian reciters in the dialog');
  await p.evaluate(() => { document.querySelector('#rqBar [data-rf="top"]').click(); document.querySelector('#rqList [data-rq^="alafasy"]').click(); }); await p.waitForTimeout(800); await p.evaluate(() => document.querySelector('#lPlay').click()); await p.waitForTimeout(1500);
  must(audio.some(u => /Alafasy_128kbps\//.test(u)), 'the chosen reciter did not take over');
  noErrs(errs); await ctx.close();
  const E = await L.phone(b, { lang: 'en' }), e = await L.open(E.ctx, base, 'listen');
  must(await e.p.evaluate(() => { document.querySelector('#recBar [data-rf="all"]').click(); const t = document.querySelector('#recBar').innerText + document.querySelector('#recs').innerText + document.querySelector('.recSel').innerText; return document.querySelectorAll('#recs .rec').length > 300 && !/[\u0621-\u064A]/.test(t); }), 'Arabic left in the English list');
  noErrs(e.errs); await E.ctx.close();
});

test('prayer: times for Cairo, adhan fires on time, countdown passes the prayer', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const p = await ctx.newPage(); const errs = L.watch(p); const adhan = []; p.on('request', r => { if (/\/adhan\//.test(r.url())) adhan.push(r.url()); });
  await p.clock.install({ time: new Date('2026-12-21T09:52:00Z') });
  await p.goto(base + 'index.html#prayer'); await p.clock.runFor(6000);
  await p.evaluate(() => [...document.querySelectorAll('#v-prayer button')].find(b => b.textContent.includes('استخدم موقعي')).click()); await p.clock.runFor(3000);
  const txt = await p.evaluate(() => document.querySelector('#v-prayer').innerText);
  must(/الظهر الساعة ١١:٥٤/.test(txt), 'next prayer should be Dhuhr 11:54 in Cairo');
  await p.clock.runFor(3 * 60 * 1000);
  must(adhan.some(u => /adhan\/mohamed-refaat\.mp3$/.test(u)), 'adhan sound was not played at Dhuhr');
  must(/العصر/.test(await p.evaluate(() => document.querySelector('#v-prayer').innerText.match(/الصلاة القادمة[^\n]*/)[0])), 'countdown did not move to Asr');
  noErrs(errs); await ctx.close();
});

test('adhan: only the listed voices, everyone moves once to Refaat, not in the USA, both buttons play', async (b, base) => {
  const src = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8'), list = JSON.parse(src.match(/const ADG=(\[.*?\]);\n/)[1]).flatMap(g => g[1]);
  must(!/Kiwifu|adhan-mp3/.test(src), 'the old collection is still used');
  const doc = fs.readFileSync(path.join(L.ROOT, 'adhan/README.md'), 'utf8'), dir = fs.readdirSync(path.join(L.ROOT, 'adhan')).filter(f => f.endsWith('.mp3'));
  must(dir.sort().join() === list.map(x => x[1]).sort().join(), 'files and list differ: ' + dir); dir.forEach(f => must(doc.includes(f), f + ' has no source and licence'));
  must(list.some(x => x[2]) && list.some(x => !x[2]), 'a Fajr adhan and another adhan are needed');
  const { ctx } = await L.phone(b, {});
  await ctx.addInitScript(() => { if (!localStorage.getItem('qa_pray')) { localStorage.setItem('qa_pray', JSON.stringify({ meth: 'egypt', asr: 1, loc: ['Cairo', 30.04, 31.23], adh: 2, on: { f: 1, d: 1, a: 1, m: 1, i: 1 }, adPicked: 1, adR: 'Ali_Ibn_Ahmad_Mala_HQ.mp3', adF: 'Adhan_Fajr_Cairo_Egypt.mp3' })); localStorage.setItem('qa_twa', '1'); localStorage.setItem('qa_twaS', '"old"'); } });
  const { p, errs } = await L.open(ctx, base, 'prayer');
  const r = await p.evaluate(() => { const dirty = !document.querySelector('#twaCard').classList.contains('ok'); document.querySelector('#twaBtn').click(); const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(localStorage.getItem('qa_twaS')).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); return { r: o.r, fj: o.fj, dirty, sel: [document.querySelector('#ptAdR').value, document.querySelector('#ptAdF').value] }; }); await sleep(1200);
  must(r.r === base + 'adhan/mohamed-refaat.mp3' && r.fj === base + 'adhan/fajr-besim-azemi.mp3', 'the phone app gets ' + r.r + ' ' + r.fj); must(r.dirty, 'the person is not asked to update the phone app');
  must(r.sel.join() === 'mohamed-refaat.mp3,fajr-besim-azemi.mp3', 'chosen: ' + r.sel);
  const got = []; p.on('request', q => { if (/\/adhan\//.test(q.url())) got.push(q.url().split('/').pop()); });
  for (const [id, f] of [['#ptTest', 'mohamed-refaat.mp3'], ['#ptTestF', 'fajr-besim-azemi.mp3']]) { await p.click(id); await p.waitForFunction(i => /إيقاف/.test(document.querySelector(i).textContent), id, { timeout: 15e3 }); must(got.includes(f), f + ' was not played'); await p.click(id); }
  await p.selectOption('#ptAdR', 'aaqib-azeez.mp3'); await p.reload(); await p.waitForSelector('#ptAdR'); must(await p.evaluate(() => document.querySelector('#ptAdR').value) === 'aaqib-azeez.mp3', 'the choice was not kept');
  noErrs(errs); await ctx.close();
  /* in the USA the Refaat recording is neither listed nor sent to the phone app, and it comes back when the person leaves */
  const { ctx: c2 } = await L.phone(b, {});
  await c2.addInitScript(() => { if (!localStorage.getItem('qa_pray')) { localStorage.setItem('qa_pray', JSON.stringify({ meth: 'isna', asr: 1, loc: ['Chicago', 41.88, -87.63], adh: 2, on: { f: 1, d: 1, a: 1, m: 1, i: 1 }, adR: 'asim-javed.mp3', adF: 'fajr-besim-azemi.mp3' })); } });
  const q = await L.open(c2, base, 'prayer'), look = () => q.p.evaluate(() => ({ v: document.querySelector('#ptAdR').value, all: document.querySelector('#ptAdR').innerHTML + document.querySelector('#ptAdF').innerHTML, r: window.__t.twa().r }));
  const us = await look(); must(us.v === 'aaqib-azeez.mp3' && !/refaat/.test(us.all) && /aaqib-azeez\.mp3$/.test(us.r), 'USA: ' + us.v + ' ' + us.r);
  await q.p.evaluate(() => { const o = JSON.parse(localStorage.getItem('qa_pray')); o.loc = ['Cairo', 30.04, 31.23]; localStorage.setItem('qa_pray', JSON.stringify(o)); }); await q.p.reload(); await q.p.waitForSelector('#ptAdR');
  const eg = await look(); must(eg.v === 'mohamed-refaat.mp3' && /mohamed-refaat\.mp3$/.test(eg.r), 'Cairo: ' + eg.v + ' ' + eg.r);
  noErrs(q.errs); await c2.close();
});

test('qibla: compass arrow points to Makkah (136° from Cairo)', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'qibla');
  await p.evaluate(() => [...document.querySelectorAll('#v-qibla button')].find(b => /موقعي/.test(b.textContent)).click()); await p.waitForTimeout(2000);
  await p.evaluate(() => [...document.querySelectorAll('#v-qibla button')].find(b => /البوصلة/.test(b.textContent)).click()); await p.waitForTimeout(800);
  const turn = async alpha => { await p.evaluate(a => { const e = new Event('deviceorientationabsolute'); Object.defineProperty(e, 'alpha', { value: a }); Object.defineProperty(e, 'absolute', { value: true }); dispatchEvent(e); }, alpha); await p.waitForTimeout(200);
    return p.evaluate(() => document.querySelector('#cmpHint').textContent); };
  must(!/✅/.test(await turn(0)), 'says facing qibla while facing north');
  must(/✅/.test(await turn(224)), 'does not say facing qibla at 136°');
  noErrs(errs); await ctx.close();
});

test('microphone: record, then check recitation words', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'rec');
  await p.evaluate(() => document.querySelector('#rcRec').click()); await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelector('#rcRec').click()); await p.waitForTimeout(1200);
  must(await p.evaluate(() => document.querySelectorAll('#v-rec audio').length) >= 1, 'recording was not saved');
  await p.evaluate(() => { window.__say = ['قل أعوذ برب الفلق', 'من شر ما خلق', 'ومن شر غاسق إذا وقب', 'ومن شر النفاثات في العقد', 'ومن شر حاسد إذا حسد']; document.querySelector('#rcChk').click(); });
  await p.waitForTimeout(3500);
  const res = await p.evaluate(() => document.querySelector('#rcRes').innerText);
  must(/١٠٠٪/.test(res), 'correct recitation not scored 100%: ' + res.slice(0, 40));
  noErrs(errs); await ctx.close();
});

for (const where of ['reader', 'mp']) test(`صحّحني: follows recitation and catches a wrong word (${where})`, async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, where === 'mp' ? 'mp/604' : 'mushaf', 6000);
  if (where === 'reader') { await p.evaluate(() => document.querySelector('#v-mushaf [data-s="112"]').click()); await p.waitForTimeout(2500); }
  await p.evaluate(() => { window.__say = ['قل أعوذ برب الفلق', 'من شر ما خلق', 'ومن شر قاسم إذا وقب', 'ومن شر النفاثات في العقد']; [...document.querySelectorAll('#rLv,#mpLv')].find(x => x.getClientRects().length).click(); });
  await p.waitForTimeout(3000);
  const m = await p.evaluate(() => [...__t.LV.mk.entries()].map(([k, v]) => [__t.LV.seq[k].w, v.s]));
  const ok = m.filter(x => x[1]).length, wrong = m.filter(x => !x[1]).map(x => x[0]);
  must(ok >= 15, `only ${ok} words followed`);
  must(wrong.length === 1 && /غَاسِقٍ/.test(wrong[0]), 'wrong-word detection: ' + wrong.join(','));
  noErrs(errs); await ctx.close();
});

test('offline: app and a surah open with no internet after the first visit', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mushaf', 4000);
  await p.evaluate(() => navigator.serviceWorker.register('sw.js'));
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload(); await p.waitForTimeout(5000);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="0"]').click()); await p.waitForTimeout(2500);
  await ctx.setOffline(true); await p.reload(); await p.waitForTimeout(5000);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="0"]').click()); await p.waitForTimeout(2500);
  must(await p.evaluate(() => document.querySelectorAll('#reader [data-g]').length > 5), 'Al-Fatiha did not open offline');
  noErrs(errs.filter(e => !/HTTP/.test(e))); await ctx.close();
});

test('update: a new version opens when the person comes back to the home screen, never over a recitation or another screen', async (b, base) => {
  // a server that can publish a "new version" while the app stays open
  let ver = 1; const srv = require('http').createServer(async (q, r) => { const f = await fetch(base + q.url.slice(1)); let d = Buffer.from(await f.arrayBuffer());
    if (/^\/sw\.js/.test(q.url)) d = Buffer.from(d.toString().replace(/quran-v\d+/, 'quran-t' + ver)); r.writeHead(f.status, { 'content-type': f.headers.get('content-type') || 'text/plain' }); r.end(d); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); const url = `http://localhost:${srv.address().port}/`;
  try { const { ctx } = await L.phone(b, {}); await ctx.addInitScript(() => { window.__swTest = 1; });
    const { p, errs } = await L.open(ctx, url, 'more', 4000);
    await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 }); await p.waitForTimeout(1000);
    const back = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))), mark = () => p.evaluate(() => { window.__old = 1; }), old = () => p.evaluate(() => !!window.__old);
    const publish = async () => { ver++; const v = ver; await p.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); return navigator.serviceWorker.getRegistration().then(r => r.update()); });
      await p.waitForFunction(v => caches.keys().then(k => k.includes('quran-t' + v) && !k.includes('quran-t' + (v - 1))), v, { timeout: 30000 }); await p.waitForTimeout(1200); };
    await mark(); await publish(); must(await old(), 'the page reloaded while the person was using it');
    await p.evaluate(() => { const x = window.__snd = new Audio('https://everyayah.com/data/x/001001.mp3'); x.loop = true; return x.play(); }); await back(); await p.waitForTimeout(1500); must(await old(), 'the update cut a recitation');
    await p.evaluate(() => { window.__snd.pause(); location.hash = '#mushaf'; }); await p.waitForTimeout(1000); await back(); await p.waitForTimeout(1500); must(await old(), 'the update closed the mushaf');
    await p.evaluate(() => { location.hash = '#more'; }); await p.waitForTimeout(5000); must(!await old(), 'the new version did not open on the home screen');
    await mark(); await publish(); must(await old(), 'second update reloaded during use'); await back(); await p.waitForTimeout(5000); must(!await old(), 'the new version did not open on coming back');
    noErrs(errs); await ctx.close(); } finally { srv.close(); }
});

test('language: a first-time visitor can switch to English from the welcome card and from the top of the home screen', async (b, base) => {
  const { ctx } = await L.phone(b, {}); await ctx.addInitScript(() => { if (!sessionStorage.getItem('t1')) { sessionStorage.setItem('t1', '1'); localStorage.removeItem('qa_tour'); } });
  const { p, errs } = await L.open(ctx, base, '', 6000);
  const lang = () => p.evaluate(() => document.documentElement.lang);
  await p.click('#tourC [data-uil="en"]'); await p.waitForTimeout(6000);
  must(await lang() === 'en', 'the welcome card did not switch to English');
  must(await p.evaluate(() => !/[\u0600-\u06FF]/.test(document.querySelector('#tourC p').innerText)), 'the welcome card is not in English');
  await p.click('#tSkip'); await p.click('#langTop'); await p.waitForTimeout(5000);
  must(await lang() === 'ar', 'the top button did not go back to Arabic');
  must(/English/.test(await p.innerText('#langTop')), 'the top button is not labelled in English');
  await p.click('#langTop'); await p.waitForTimeout(5000); must(await lang() === 'en', 'the top button did not switch to English');
  await p.evaluate(() => { location.hash = '#mushaf'; }); await p.waitForTimeout(800);
  must(!await p.isVisible('#langTop'), 'the top button must show on the home screen only');
  noErrs(errs); await ctx.close();
});

test('language: English mode shows verse meanings and hadiths in English, and Arabic-only books are hidden', async (b, base) => {
  const AR = /[\u0621-\u064A]{2}/, { ctx } = await L.phone(b, { lang: 'en' }); const { p, errs } = await L.open(ctx, base, 'mushaf', 5000);
  await p.evaluate(() => document.querySelector('#v-mushaf [data-s="0"]').click()); await p.waitForTimeout(1500);
  await p.dblclick('#reader [data-g] >> nth=2'); await p.waitForTimeout(1500);
  const sh = await p.innerText('#shBody'); must(/In the name of Allah/.test(sh) && !AR.test(sh), 'verse window: ' + sh.slice(0, 120));
  must(!await p.isVisible('#shKind [data-k="ik"]'), 'Ibn Kathir (Arabic) still shown');
  for (const [h, sel] of [['hadith', '#v-hadith .hout'], ['qudsi', '#v-qudsi .hout'], ['riyad', '#rsOut'], ['riyad/nawawi', '#rsOut'], ['riyad/nawawi/7', '#rsOut'], ['more', '#v-more']]) {
    await p.evaluate(h => { document.querySelectorAll('.sheet.on').forEach(x => x.classList.remove('on')); location.hash = '#' + h; }, h); await p.waitForTimeout(2500);
    const t = await p.innerText(sel); must(t.length > 100 && !AR.test(t), h + ': ' + (t.match(/.{0,40}[\u0621-\u064A]{2}.{0,40}/) || [t.slice(0, 80)])[0]); }
  noErrs(errs); await ctx.close();
});

test('language: stories, adhkar, signs, funeral guide, names and word window are English, only the Quran stays Arabic', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' }); const { p, errs } = await L.open(ctx, base, 'home', 4000);
  const left = sel => p.evaluate(sel => { const o = [], w = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const e = n.parentElement; if (!/[\u0621-\u064A]{2}/.test(n.data) || e.closest('.qtext,.w,.jl,[lang="ar"],[data-noi18n],script,style') || !e.offsetParent) continue; o.push(n.data.trim().slice(0, 80)); } return o; }, sel);
  const go = async (h, act) => { await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForTimeout(2500); if (act) { await p.evaluate(act); await p.waitForTimeout(1800); } };
  const chk = async (name, sel, re) => { const t = await p.innerText(sel); must(re.test(t), name + ': no English text, ' + t.slice(0, 100)); const l = await left(sel); must(!l.length, name + ' has Arabic: ' + l.slice(0, 3).join(' | ')); };
  await go('prophets', () => [...document.querySelectorAll('#v-prophets button,#v-prophets a')].find(x => /Musa/.test(x.textContent)).click()); await chk('story', '#v-prophets', /Pharaoh/);
  await go('signs', () => document.querySelectorAll('[data-sg]')[2].click()); await chk('sign', '#v-signs', /Hour/);
  await go('janaza/rules'); await chk('funeral guide', '#v-janaza', /martyr/i);
  await go('tasbih'); await chk('tasbih', '#v-tasbih', /Allah/);
  await go('ruqya'); await chk('ruqya', '#v-ruqya', /Allah/);
  // the window of a word: meaning of its verse and its grammar in English
  await go('mushaf', () => document.querySelector('#v-mushaf [data-s="0"]').click()); await p.dblclick('#reader [data-g] >> nth=2'); await p.waitForTimeout(1500);
  await p.evaluate(() => document.querySelectorAll('#shAyah .wtap')[0].click()); await p.waitForSelector('#wmBody .irl'); await chk('word window', '#wmSh', /genitive|nominative/);
  noErrs(errs); await ctx.close();
});

/* ---------------- a user from another country, in English ---------------- */
test('data: every place has an English name, and no two regions of a country look the same', () => {
  const J = f => JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/geo', f), 'utf8')), AR = /[\u0600-\u06FF]/, bad = [], nm = x => Array.isArray(x) ? x[0] : x;
  const E = J('en/index.json'); J('index.json').forEach(c => { if (!E[c[0]] || AR.test(E[c[0]])) bad.push('country ' + c[0]); });
  for (const f of fs.readdirSync(path.join(L.ROOT, 'data/geo')).filter(f => /^[A-Z]{2}\.json$/.test(f))) {
    const A = J(f), B = J('en/' + f); if (A.length !== B.length) { bad.push(f + ' regions'); continue; }
    for (const N of [A.map(x => x[0]), B.map(x => x[0])]) if (new Set(N).size !== N.length) bad.push(f + ' same name: ' + N.find((n, i) => N.indexOf(n) !== i));
    A.forEach((s, i) => { if (!B[i][0] || AR.test(B[i][0]) || s[3].length !== B[i][1].length) return bad.push(f + ' ' + s[0]);
      s[3].forEach((c, j) => { const e = B[i][1][j], n = nm(e); if (!n || AR.test(n) || ((c[3] || []).length !== (Array.isArray(e) ? e[1].length : 0)) || (Array.isArray(e) && e[1].some(d => !d || AR.test(d)))) bad.push(f + ' ' + s[0] + ' / ' + c[0]); }); });
  }
  must(!bad.length, bad.length + ': ' + bad.slice(0, 5).join(' | '));
});

test('language: a user in Kazakhstan picks a city in English, sees it in English, and in Arabic after switching', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en', tz: 'Asia/Almaty' }), { p, errs } = await L.open(ctx, base, 'prayer', 4000), AR = /[\u0621-\u064A]/;
  const opts = s => p.evaluate(s => [...document.querySelectorAll(s + ' option')].map(o => o.textContent), s), clean = async w => { for (const s of ['#lcC', '#lcS', '#lcT', '#lcD', '#locDlg']) { const t = s === '#locDlg' ? [await p.innerText(s)] : await opts(s); must(t.length && !t.some(x => AR.test(x)), `${w} ${s}: ` + t.find(x => AR.test(x))); } };
  await p.evaluate(() => [...document.querySelectorAll('.view.on button')].find(x => /country|location/i.test(x.textContent) && !/use my/i.test(x.textContent)).click()); await p.waitForFunction(() => document.querySelectorAll('#lcT option').length > 1); await clean('Egypt');
  await p.fill('#lcQ', 'kazakh'); await p.waitForFunction(() => [...document.querySelectorAll('#lcS option')].some(o => /Almaty/.test(o.textContent))); await clean('Kazakhstan');
  const S = await opts('#lcS'), al = S.filter(x => /^Almaty/.test(x)); must(al.length === 2 && al[0] !== al[1] && al.some(x => /city/.test(x)) && al.some(x => /region/.test(x)), 'Almaty: ' + al); must(S.join() === [...S].sort((a, b) => a.localeCompare(b, 'en')).join(), 'regions are not in alphabetical order');
  await p.selectOption('#lcS', { label: al.find(x => /city/.test(x)) }); await clean('Almaty'); await p.click('#lcOk'); await sleep(1000);
  const v = await p.innerText('#v-prayer'); must(/Almaty/.test(v) && /Kazakhstan/.test(v), 'the city is not shown in English'); must(!/[\d\u0660-\u0669] ?د/.test(v) && /0 min/.test(v), 'the minutes of «Adjust times» are not in English');
  await p.evaluate(() => document.querySelector('[data-adj="f"][data-v="1"]').click()); must(/\+1 min/.test(await p.innerText('#prX')), 'minutes after a change');
  await p.evaluate(() => { const d = document.querySelector('#ptAdR'); window.__g = [...d.querySelectorAll('optgroup')].map(o => o.label).join(); }); must(!AR.test(await p.evaluate(() => __g)), 'countries of the adhan list are in Arabic');
  await p.evaluate(() => localStorage.setItem('qa_uil', '"ar"')); await p.reload(); await p.waitForFunction(() => /ألماتي/.test(document.querySelector('#v-prayer').innerText), null, { timeout: 15e3 });
  noErrs(errs); await ctx.close();
});

test('language: phone notifications are in English', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' }); await ctx.addInitScript(() => { window.__n = []; ServiceWorkerRegistration.prototype.showNotification = function (t, o) { __n.push([t, (o || {}).body, (o || {}).lang]); return Promise.resolve(); }; });
  const { p, errs } = await L.open(ctx, base, 'more', 4000);
  await p.evaluate(async () => { const s = ServiceWorkerRegistration.prototype.showNotification; for (const [t, b] of [['حان موعد صلاة الفجر', 'Almaty'], ['وردك من القرآن', 'بقي ورد اليوم، افتح التطبيق وأكمله 🤍'], ['📖 سورة الكهف', 'اليوم الجمعة، اقرأ سورة الكهف'], ['🌿 آية اليوم', ''], ['تذكير بالصيام', '']]) await s.call({}, t, { body: b }); });
  const N = await p.evaluate(() => __n); must(N.length === 5 && !/[\u0621-\u064A]/.test(JSON.stringify(N)) && /Fajr/.test(N[0][0]), JSON.stringify(N)); noErrs(errs); await ctx.close();
});

// Presses the buttons of every screen in English mode, and of the windows they open, and looks for interface text left in Arabic: lists, hints and labels too.
// Quran, hadith and other Arabic content is recognised by its container or its vowel marks.
const LEFT = () => {
  const R = [], AR = /[\u0621-\u064A]/, V = /[\u064B-\u065F\u0670\u0671\u06D6-\u06ED]/, S = '.qtext,.ayt,.qa,.hzq,.w,.jl,.hw,.irl,.ay,.mpl,.tdq,.sgtx,.pass>:not(.ph),[lang="ar"],script,style,textarea,.mrh,[data-uil]';
  const vis = e => /^OPT/.test(e.tagName) ? !!e.closest('select').getClientRects().length : e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const add = (t, e) => { t = t.trim(); if (AR.test(t) && !V.test(t) && !e.closest(S) && vis(e) && !/e\.g\.|Type a word|اللغة · Language/.test(t)) R.push(t.slice(0, 90)); };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (AR.test(n.data)) add(n.data, n.parentElement);
  document.querySelectorAll('[placeholder],[title],[aria-label],[data-l],optgroup[label]').forEach(e => ['placeholder', 'title', 'aria-label', 'data-l', 'label'].forEach(a => { const v = e.getAttribute(a); if (v && !/^بسم الله/.test(v)) add(v, e); }));
  return R;
};
const NEXT = ([scope, ns]) => {
  const root = document.querySelector(scope); if (!root) return null; const D = (window.__done = window.__done || {})[ns] = window.__done[ns] || { keys: {}, kinds: {} };
  for (const e of root.querySelectorAll('button,summary,.chip,[role=tab],[role=button],select,label,a[href^="#"]')) {
    if (!e.getClientRects().length || e.disabled || e.dataset.uil || /delete|clear|reset|erase|العربية/i.test(e.textContent)) continue;
    const kind = e.tagName + '.' + String(e.className || '').replace(/\b(on|sel|s\d)\b/g, '').trim() + Object.keys(e.dataset).join(), key = kind + (e.id || '') + e.textContent.trim().slice(0, 40);
    if (D.keys[key]) continue; D.keys[key] = 1; if (!e.id && (D.kinds[kind] = (D.kinds[kind] || 0) + 1) > 4) continue;
    if (e.tagName === 'SELECT') { if (e.options.length > 1) { e.selectedIndex = 1; e.dispatchEvent(new Event('change', { bubbles: true })); } } else e.click();
    return (e.id || e.textContent.trim().slice(0, 25)) || '?';
  }
  return null;
};
for (let q = 0; q < 8; q++) test(`language: no Arabic is left in English after pressing the buttons, screens ${q + 1} of 8`, async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en', tz: 'Asia/Almaty' }); await ctx.addInitScript(() => { if (!localStorage.qa_pray) localStorage.setItem('qa_pray', JSON.stringify({ meth: 'mwl', asr: 1, loc: ['Almaty', 43.25, 76.95], adh: 0, on: { f: 1, d: 1, a: 1, m: 1, i: 1 }, night: 0 })); });
  const { p, errs } = await L.open(ctx, base, 'more', 4000), OV = '.sheet.on,dialog[open],[role=dialog].on,.b9sh.on', left = new Map(); let clicks = 0;
  const rec = async at => { for (const t of await p.evaluate(LEFT).catch(() => [])) if (!left.has(t)) left.set(t, at); };
  const next = (sc, ns) => p.evaluate(NEXT, [sc, ns]).catch(() => '?'), over = () => p.evaluate(OV => { const l = document.querySelectorAll(OV), e = l[l.length - 1]; if (!e) return null; if (!e.id) e.id = 'ovx'; return '#' + e.id; }, OV).catch(() => null);
  const reset = async v => { await p.evaluate(v => { document.querySelectorAll('.sheet.on,[role=dialog].on,.b9sh.on').forEach(x => x.classList.remove('on')); document.querySelectorAll('dialog[open]').forEach(x => x.close()); location.hash = '#' + v; }, v).catch(() => {}); await sleep(400); };
  const scopes = VIEWS.filter((v, i) => i % 8 === q).map(v => [v, '#v-' + v]); if (q === 0) scopes.unshift(['more', 'header'], ['mushaf', 'header']); const seen = {};
  for (const [v, sc] of scopes) {
    await reset(v); await sleep(500); await rec(v); const T = Date.now();
    while (Date.now() - T < 12e3) {
      const l = await next(sc, v + sc); if (l === null) break; clicks++; await sleep(180); await rec(v + ' > ' + l);
      const ov = await over(); if (ov) { if (!seen[ov]) await sleep(600); await rec(v + ' > ' + l + ' ' + ov); seen[ov] = seen[ov] || 0; while (seen[ov] < 40 && Date.now() - T < 25e3) { const m = await next(ov, ov); if (m === null) break; seen[ov]++; clicks++; await sleep(180); await rec(v + ' > ' + l + ' ' + ov + ' > ' + m); if (await over() !== ov) break; } }
      if (await p.evaluate(([v, OV]) => !location.hash.startsWith('#' + v) || !!document.querySelector(OV), [v, OV]).catch(() => true)) await reset(v);
    }
  }
  must(clicks > 20, 'only ' + clicks + ' buttons were pressed'); must(!left.size, left.size + ' left: ' + [...left].slice(0, 12).map(([t, at]) => `«${t}» in ${at}`).join(' | ')); await ctx.close();
});

test('language: the topic line above the reader has no Arabic letters in English, whatever the topic', async () => {
  const src = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8').match(/const thClean=.*/)[0], clean = new Function('EN', src + ';return thClean')(true), m = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/enx.json'), 'utf8'));
  const T = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/x/topics.json'), 'utf8')).n.map(t => m.x[t[0]]).filter(Boolean), bad = T.map(t => clean(t)).filter(t => !t || /[\u0621-\u064A]/.test(t));
  must(T.length > 500 && !bad.length, `${T.length} topics, ${bad.length} bad: ` + bad.slice(0, 5).join(' | '));
});

test('verse of the day: opening the app after its time sends the notification, in both languages', async (b, base) => {
  for (const lang of ['en', 'ar']) {
    const { ctx } = await L.phone(b, { lang }); await ctx.addInitScript(() => { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); localStorage.setItem('qa_ayN', '{"on":1,"t":"00:00"}'); window.__n = []; ServiceWorkerRegistration.prototype.showNotification = function (t, o) { __n.push([t, o.body]); return Promise.resolve(); }; });
    const { p, errs } = await L.open(ctx, base, 'more', 2000); await p.evaluate(() => navigator.serviceWorker.register('sw.js')); await p.waitForFunction(() => __n.length, null, { timeout: 15e3 });
    const n = await p.evaluate(() => __n[0]); must(lang === 'en' ? !/[\u0621-\u064A]/.test(n.join()) && /Verse of the day/.test(n[0]) && n[1].length > 20 : /آية اليوم/.test(n[0]) && /سورة/.test(n[1]), lang + ': ' + n); noErrs(errs, lang); await ctx.close();
  }
});

test('language: the Android app is told the language, and its own texts follow it', async (b, base) => {
  const got = {};
  for (const lang of ['en', 'ar']) { const { ctx } = await L.phone(b, { lang }); await ctx.addInitScript(() => localStorage.setItem('qa_pray', JSON.stringify({ meth: 'mwl', asr: 1, loc: ['X', 43.25, 76.95], adh: 0, on: { f: 1 }, night: 0 }))); const { p } = await L.open(ctx, base, 'prayer', 3000); got[lang] = await p.evaluate(() => __t.twa()); await ctx.close(); }
  must(got.en.en === 1 && !('en' in got.ar), 'language sent to the Android app: ' + JSON.stringify([got.en.en, got.ar.en]));
  const J = path.join(L.ROOT, 'android/app/src/main/java/io/github/walid2666/quran'), T = fs.readFileSync(path.join(J, 'Texts.java'), 'utf8');
  for (const f of fs.readdirSync(J).filter(f => f !== 'Texts.java')) fs.readFileSync(path.join(J, f), 'utf8').split('\n').forEach((l, i) => { if (/"[^"]*[\u0621-\u064A][^"]*"/.test(l) && !/Pattern\.compile|contains\(|\uFD3F|﴿/.test(l)) throw new Error(`${f}:${i + 1} has a fixed Arabic text: put it in Texts.java`); });
  const S = JSON.parse('[' + T.match(/SURAHS = \{([\s\S]*?)\};/)[1] + ']'); must(JSON.stringify(S) === JSON.stringify(JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/en.json'), 'utf8')).s), 'surah names differ from the app');
});

test('language: how long ago a surah was read in prayer is in English', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' }); const { p, errs } = await L.open(ctx, base, 'salah', 4000);
  const r = await p.evaluate(() => ['19 آية · آخر مرة اليوم', '5 آية · آخر مرة قبل 1 يوم', '5 آية · آخر مرة قبل 12 يوم', '5 آية · لم تُسجَّل بعد'].map(t => __t.trS(t)));
  must(r.join('|') === '19 verses · last read today|5 verses · last read 1 day ago|5 verses · last read 12 days ago|5 verses · not recorded yet', r.join('|')); noErrs(errs); await ctx.close();
});

test('profile city: one choice with the prayer place, a typed city is found, and the widgets get it by themselves', async (b, base) => {
  const pray = p => p.evaluate(() => JSON.parse(localStorage.getItem('qa_pray') || '{}').loc || null);
  /* typed by hand in the old Profile box, in either language; an unknown one is left for the person to choose */
  for (const [prof, tz, la, lo, lang] of [[{ city: 'القاهرة', country: 'مصر' }, 'Africa/Cairo', 30.06, 31.25], [{ city: 'الاسكندريه' }, 'Africa/Cairo', 31.2, 29.9], [{ city: 'Jeddah', country: 'Saudi Arabia' }, 'Asia/Riyadh', 21.5, 39.2, 'en'], [{ city: 'دبي', country: 'الإمارات' }, 'Asia/Dubai', 25.1, 55.3], [{ city: 'مدينة لا وجود لها', country: 'مصر' }, 'Africa/Cairo', null]]) {
    const { ctx } = await L.phone(b, { tz, lang }); await ctx.addInitScript(o => { localStorage.setItem('qa_prof', JSON.stringify(o)); }, prof);
    const { p, errs } = await L.open(ctx, base, 'profile', 6000), l = await pray(p);
    must(la === null ? !l : l && Math.abs(l[1] - la) < .4 && Math.abs(l[2] - lo) < .4, prof.city + ' gave ' + JSON.stringify(l));
    if (la !== null) must((await p.evaluate(() => document.querySelector('#pfCityN').textContent)).includes(l[0]), 'the Profile does not show ' + l[0]);
    noErrs(errs); await ctx.close();
  }
  /* chosen in the Profile, inside the Android app: it is sent quietly after the tap, once, and what was typed elsewhere in the Profile stays */
  const { ctx } = await L.phone(b, {}); const p = await ctx.newPage(), errs = L.watch(p), q = s => `${base}index.html?twa=1&w=1&s=${s[0]}&t=${s[1]}#profile`;
  const st = () => p.evaluate(() => ({ S: JSON.parse(localStorage.getItem('qa_twaS') || '""'), Q: JSON.parse(localStorage.getItem('qa_twaQ') || '""') }));
  await p.goto(q([0, 1])); await sleep(5000); await p.fill('#pfnick', 'أبو أحمد'); await p.click('#pfPlace [data-loc="pick"]'); await p.waitForFunction(() => document.querySelector('#lcS').options.length > 5);
  await p.click('#lcOk'); await sleep(2500); const l = await pray(p); must(l, 'the city was not saved');
  must(await p.evaluate(() => document.querySelector('#pfnick').value) === 'أبو أحمد', 'choosing the city lost what was typed'); must((await p.evaluate(() => document.querySelector('#pfWhere').textContent)).includes(l[0]), 'the city is not shown');
  let x = await st(); must(x.Q && !x.S, 'the widgets did not get the city ' + JSON.stringify(x)); must(JSON.parse(Buffer.from(x.Q, 'base64url').toString()).la === l[1], 'another place was sent');
  const x0Q = x.Q;
  /* same opening again (a reload) changes nothing; after a reinstall the app holds nothing and gets it again at the first tap */
  await p.goto(q([1, 2])); await p.reload(); await sleep(4000); must((await st()).Q === x.Q, 'a normal opening forgot what was sent');
  await p.evaluate(() => localStorage.setItem('qa_twaS', '"old"')); await p.goto(q([0, 3])); await p.reload(); await sleep(4000); x = await st(); must(!x.Q && !x.S, 'after a reinstall ' + JSON.stringify(x));
  await p.click('#pfnick'); await sleep(2000); must((await st()).Q, 'not sent again after a reinstall');
  must(await p.evaluate(async () => { let n = 0; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (/[?&]twa=/.test(r.url)) n++; return n; }) === 0, 'every opening saved another copy of the app');
  /* the adhan already on: a tap updates it too. An older Android app is never sent anything by itself */
  await p.evaluate(() => localStorage.setItem('qa_twaS', '"old"')); await p.goto(q([2, 4])); await p.reload(); await sleep(4000); await p.click('#pfnick'); await sleep(2000); must((await st()).S.length > 9, 'the adhan was not updated');
  await p.evaluate(() => { localStorage.setItem('qa_twaS', '""'); localStorage.setItem('qa_twaQ', '""'); }); await p.goto(base + 'index.html?twa=1#profile'); await p.reload(); await sleep(4000); await p.click('#pfnick'); await sleep(2000); x = await st(); must(!x.S && !x.Q, 'an older app was sent something');
  must(/الودجت/.test(await p.evaluate(() => { location.hash = '#prayer'; return new Promise(ok => setTimeout(() => ok(document.querySelector('#twaCard').textContent), 600)); })), 'the older app is not told how the widgets get the city');
  /* a tap on a widget without a city: the city already chosen is offered, and with none the list opens by itself */
  const w = n => `${base}index.html?twa=1&w=1&s=0&t=${n}&city=1#prayer`; await p.goto(w(5)); await sleep(3000); await p.reload(); await p.waitForSelector('#cityAsk', { timeout: 15e3 });
  must((await p.evaluate(() => document.querySelector('#cityAsk').textContent)).includes(l[0]), 'the chosen city is not offered'); await p.click('#caOk'); await sleep(500); must((await st()).Q === x0Q && !await p.$('#cityAsk'), 'the city was not handed over'); await p.reload(); await sleep(4000); must(!await p.$('#cityAsk'), 'asked again after the answer');
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('qa_pray')); o.loc = null; localStorage.setItem('qa_pray', JSON.stringify(o)); }); await p.goto(w(6)); await p.waitForSelector('#locDlg.on', { timeout: 15e3 });
  noErrs(errs.filter(e => !/quranapp|intent/.test(e))); await ctx.close();
});

test('updates: the Android app is told of a newer version on Google Play, on the home screen only', async (b, base) => {
  must(JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/play.json'), 'utf8')).code >= 9, 'data/play.json');
  const live = 9, fake = (ctx, c) => ctx.route(/data\/play\.json/, r => r.fulfill({ status: 200, contentType: 'application/json', body: `{"code":${c()}}` }));
  const app = ctx => ctx.addInitScript(() => { const m = window.matchMedia.bind(window); window.matchMedia = s => /display-mode: browser/.test(s) ? { matches: false, addEventListener() {}, addListener() {} } : m(s); });
  const run = async (q, o = {}) => {
    const { ctx } = await L.phone(b, { lang: o.lang });
    await fake(ctx, () => live); if (!o.browser) await app(ctx);
    const p = await ctx.newPage(), errs = L.watch(p); await p.goto(`${base}index.html?${q}#${o.at || 'more'}`); await sleep(o.wait || 9000); return { ctx, p, errs };
  }, on = p => p.evaluate(() => !!document.querySelector('#updAsk'));
  /* silent: up to date, a normal browser, an old copy from outside Google Play */
  for (const [why, q, o] of [['up to date', 'twa=1&w=1&s=0&t=1&v=9&u=0'], ['already installed', 'twa=1&w=1&s=0&t=1&v=10&u=10'], ['a browser', 'x=1'], ['not from Google Play', 'twa=1', { browser: 1 }]]) { const { ctx, p } = await run(q, o); must(!await on(p), 'the message came: ' + why); await ctx.close(); }
  /* older copies are compared with the version live on Google Play */
  { const { ctx, p } = await run('twa=1'); must(await on(p) === live > 7, 'version 7'); await ctx.close(); }
  { const { ctx, p } = await run('twa=1&w=1&s=0&t=1'); must(await on(p) === live > 8, 'version 8'); await ctx.close(); }
  /* not over another screen; it waits for the home screen, leads to Google Play, and «Later» keeps it away until three days pass or a newer one comes */
  const { ctx, p, errs } = await run('twa=1&w=1&s=0&t=1&v=9&u=10', { at: 'mushaf' }); must(!await on(p), 'it came over the mushaf');
  await p.evaluate(() => { location.hash = '#more'; }); await p.waitForSelector('#updAsk', { timeout: 8000 });
  const h = await p.getAttribute('#upOk', 'href'); must(/^intent:\/\/details\?id=com\.nilenation\.aldhikr#Intent;scheme=market;package=com\.android\.vending;.*;end$/.test(h), 'wrong link ' + h);
  await p.click('#upNo'); must(!await on(p), 'Later did not close it'); await p.reload(); await sleep(9000); must(!await on(p), 'it came back at once');
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('qa_upd')); o[1] -= 4 * 864e5; localStorage.setItem('qa_upd', JSON.stringify(o)); }); await p.reload(); await p.waitForSelector('#updAsk', { timeout: 15e3 });
  await p.click('#upNo'); await p.goto(base + 'index.html?twa=1&w=1&s=0&t=2&v=9&u=11#more'); await p.waitForSelector('#updAsk', { timeout: 15e3 });
  noErrs(errs); await ctx.close();
  /* a version approved later: a phone that already holds the app and the old number is told at the FIRST opening, and one where the app stayed open is told on coming back */
  await Promise.all([['', 8], ['&v=9&u=0', 9]].flatMap(([q, mine]) => ['opened', 'left open'].map(async how => { const { ctx } = await L.phone(b, {}); let num = mine; await fake(ctx, () => num); await app(ctx); await ctx.addInitScript(() => { window.__swTest = 1; });
    let p = await ctx.newPage(); const u = `${base}index.html?twa=1&w=1&s=0&t=1${q}#more`; await p.goto(u); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30e3 }); await sleep(3000); await p.reload(); await sleep(8000); must(!await on(p), 'told too early ' + mine);
    num = mine + 1; if (how === 'opened') { await p.close(); p = await ctx.newPage(); await p.goto(u); } else await p.evaluate(() => { const D = Date.now; Date.now = () => D() + 12e4; document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForSelector('#updAsk', { timeout: 30e3 }); await ctx.close(); })));
  const e = await run('twa=1&w=1&s=0&t=1&v=9&u=10', { lang: 'en' }); must(await on(e.p) && !/[\u0600-\u06ff]/.test(await e.p.evaluate(() => document.querySelector('#updAsk').innerText)), 'Arabic in the English message'); await e.ctx.close();
});

test('language: English stays after reopening the app', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'profile');
  await p.evaluate(() => document.querySelector('[data-uil="en"]').click()); await p.waitForTimeout(3000);
  await p.reload(); await p.waitForTimeout(5000);
  must(await p.evaluate(() => document.documentElement.lang === 'en' && /Home|Mushaf|Prayer/.test(document.querySelector('#nav').innerText)), 'English was not kept');
  noErrs(errs); await ctx.close();
});

/* ---------------- batch 12: inheritance, hadith, funeral guide, radio ---------------- */
test('inheritance: known cases give the known shares', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mirath', 4000);
  const bad = await p.evaluate(() => [
    [{ hus: 1, fa: 1, mo: 1 }, 'hus 1/2 mo 1/6 fa 1/3'], [{ wif: 1, fa: 1, mo: 1 }, 'wif 1/4 mo 1/4 fa 1/2'],
    [{ wif: 1, dau: 2, fa: 1, mo: 1 }, 'wif 1/9 dau 16/27 mo 4/27 fa 4/27'], [{ hus: 1, fs: 2 }, 'hus 3/7 fs 4/7'],
    [{ dau: 1, sd: 1, fs: 1 }, 'dau 1/2 sd 1/6 fs 1/3'], [{ mo: 1, dau: 1 }, 'mo 1/4 dau 3/4'], [{ son: 2, dau: 3 }, 'son 4/7 dau 3/7'],
    [{ hus: 1, mo: 1, mb: 2, fb: 1 }, 'hus 1/2 mo 1/6 mb 2/9 fb 1/9'], [{ gf: 1, fb: 6 }, 'gf 1/6 fb 5/6'], [{ fa: 1, mo: 1, fb: 2 }, 'mo 1/6 fa 5/6'],
    [{ wif: 1, mo: 1, dau: 1 }, 'wif 1/8 mo 7/32 dau 21/32'], [{ wif: 1, fn: 1, fu: 1 }, 'wif 1/4 fn 3/4']
  ].filter(([h, e]) => mrCalc(h).rows.map(r => r.k + ' ' + r.s.join('/')).sort().join() !== e.match(/\w+ \S+/g).sort().join()).map(x => JSON.stringify(x[0])));
  must(!bad.length, 'wrong shares: ' + bad.join(' '));
  await p.evaluate(() => { for (const k of ['fa', 'mo']) document.querySelector(`[data-mrt="${k}"]`).click(); document.querySelector('[data-mri="son"]').click(); });
  await p.fill('[data-mrm="est"]', '٦٠٠٠'); await p.waitForTimeout(300);
  const t = await p.evaluate(() => { document.querySelectorAll('#mrRes details').forEach(d => d.open = true); return document.querySelector('#mrRes').innerText; });
  must(/١٬?'?[^\d]?٠٠٠/.test(t) && t.includes('سورة النساء'), 'amounts or evidence missing');
  noErrs(errs); await ctx.close();
});
test('hadith: today, Nawawi, Riyad chapter, explanation and search; Back steps back', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'more', 4000);
  const go = async h => { await p.evaluate(h => { location.hash = h; }, h); await p.waitForTimeout(1200); return p.evaluate(() => document.querySelector('#rsOut').innerText); };
  must(await p.evaluate(() => !!document.querySelector('#tdCard a[href="#riyad"]')), 'no hadith of the day on the home card');
  must(/الشرح المبسّط/.test(await go('#riyad')), 'today has no explanation');
  must(/الشرح المبسّط/.test(await go('#riyad/nawawi/42')), 'Nawawi 42 has no explanation');
  await go('#riyad/book/0'); must(/باب الصبر/.test(await go('#riyad/bab/2')), 'chapter did not open');
  await p.evaluate(() => document.querySelector('#rsOut [data-rso]').click()); await p.waitForTimeout(1500);
  must(await p.evaluate(() => document.querySelector('#hsheet').classList.contains('on') && document.querySelector('#hBody').innerText.length > 200), 'explanation sheet did not open');
  await p.goBack(); await p.waitForTimeout(600);
  must(await p.evaluate(() => !document.querySelector('#hsheet').classList.contains('on') && location.hash === '#riyad/bab/2'), 'Back did not close the sheet only');
  await p.goBack(); await p.waitForTimeout(600); must(await p.evaluate(() => location.hash === '#riyad/book/0'), 'Back did not return to the book');
  await go('#riyad/book'); await p.fill('#rsQ', 'المسلم أخو المسلم'); await p.evaluate(() => document.querySelector('#rsF button').click()); await p.waitForTimeout(2500);
  must(await p.evaluate(() => document.querySelectorAll('#rsL .rsH mark').length > 0), 'search found nothing');
  noErrs(errs); await ctx.close();
});
test('hadith: HadeethEnc conditions: the source with each hadith, the full text and explanation as published, and no lock', async (b, base) => {
  const SRC = 'Source: HadeethEnc.com', rd = f => JSON.parse(fs.readFileSync(path.join(L.ROOT, f), 'utf8')), flat = s => s.replace(/\s+/g, ' ').trim();
  for (const [lang, dir] of [['ar', 'data/h'], ['en', 'data/en/h']]) {
    const I = rd(dir + '/index.json'), at = I.h.findIndex(h => h[3].includes('\n')) < 0 ? 0 : I.h.findIndex(h => h[3].includes('\n'));
    must(I.info.includes('(v' + I.version + ')'), lang + ': version'); I.h.forEach((h, i) => { if (i % 100 === 0) must(rd(`${dir}/d/${i / 100}.json`)[h[0]], lang + ': no explanation for ' + h[0]); });
    const { ctx } = await L.phone(b, { lang }); await ctx.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__cp = t; } } }); });
    const { p, errs } = await L.open(ctx, base, 'hadith', 4000); await p.waitForSelector('#v-hadith .hrow');
    must(await p.evaluate(s => [...document.querySelectorAll('#v-hadith .hrow')].every(r => r.textContent.includes(s)), SRC), lang + ': a hadith in the list has no source');
    for (const i of [0, at, I.h.length - 1]) { const h = I.h[i], d = rd(`${dir}/d/${Math.floor(i / 100)}.json`)[h[0]];
      await p.fill('#v-hadith .hq', h[1]); await p.waitForSelector(`#v-hadith [data-h="${h[0]}"]`); await p.evaluate(id => document.querySelector(`#v-hadith [data-h="${id}"]`).click(), h[0]); await p.waitForSelector('#hBody .src');
      const t = flat(await p.evaluate(() => document.querySelector('#hBody').textContent));
      for (const x of [h[2], h[3], ...d.slice(0, 5)]) if (!/^[.…\s]*$/.test(x)) must(t.includes(flat(x)), lang + ' ' + h[0] + ': not complete: ' + x.slice(0, 60));
      must(t.includes(SRC), lang + ' ' + h[0] + ': no source'); await p.evaluate(() => document.querySelector('#hCopy').click()); await sleep(100); must((await p.evaluate(() => window.__cp)).startsWith(h[2]) && (await p.evaluate(() => window.__cp)).includes(SRC), lang + ': copied without its source');
      await p.evaluate(() => document.querySelector('#hClose').click()); await sleep(400); }
    await p.evaluate(() => { location.hash = '#riyad'; }); await p.waitForSelector('#rsOut .hsr'); must((await p.textContent('#rsOut')).includes(lang === 'ar' ? 'التخريج' : 'Sources'), lang + ': the daily hadith is not complete');
    await p.evaluate(() => document.querySelector('#rsOut [data-rsc]').click()); await sleep(100); must((await p.evaluate(() => window.__cp)).includes(SRC), lang + ': daily hadith copied without its source');
    await p.evaluate(() => { location.hash = '#riyad/nawawi/7'; }); await sleep(1200); must((await p.textContent('#rsOut')).includes(SRC), lang + ': Nawawi has no source');
    noErrs(errs); await ctx.close(); }
  const ids = new Set(rd('data/h/index.json').h.map(h => h[0])); must(rd('data/rs/index.json').d.every(x => ids.has(String(x[2]))) && rd('data/rs/nw.json').every(x => ids.has(String(x[3]))), 'a daily hadith is no longer in the encyclopedia');
});
test('funeral guide: eight parts, steps can be ticked, duas have sources', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'janaza', 4000);
  for (let i = 1; i <= 8; i++) { await p.evaluate(i => { location.hash = '#janaza/' + i; }, i); await p.waitForTimeout(250); must(await p.evaluate(() => document.querySelectorAll('#jnOut .jnL label').length >= 4), 'part ' + i + ' is empty'); }
  await p.evaluate(() => { location.hash = '#janaza/3'; }); await p.waitForTimeout(300);
  await p.evaluate(() => document.querySelector('[data-jnk]').click()); await p.reload(); await p.waitForTimeout(4000);
  must(await p.evaluate(() => document.querySelector('[data-jnk]').checked), 'tick was not kept');
  await p.evaluate(() => { location.hash = '#janaza/duas'; }); await p.waitForTimeout(300);
  must(await p.evaluate(() => { const d = [...document.querySelectorAll('#jnOut .hjdua')]; return d.length >= 10 && d.every(x => x.querySelector('small').textContent.length > 8); }), 'a dua has no source');
  noErrs(errs); await ctx.close();
});
test('radio: every station has its country, a stream the service worker leaves alone', () => {
  const R = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')), sw = fs.readFileSync(path.join(L.ROOT, 'sw.js'), 'utf8');
  const re = new RegExp(sw.match(/live radio[\s\S]*?if\(\/(.*?)\/\.test\(u\.hostname\)\)return/)[1]);
  must(R.s.length >= 10 && new Set(R.s.map(s => s.id)).size === R.s.length, 'station list');
  R.s.forEach(s => { must(R.c[s.c] && R.c[s.c][1] && R.c[s.c][2], s.id + ' has no country'); must(s.d && s.x, s.id + ' has no short description'); must(s.u.length && [...s.u, ...(s.lo ? [s.lo] : [])].every(u => /^https:/.test(u) && re.test(new URL(u).hostname)), s.id + ' stream host missing in sw.js or not https'); });
});
test('radio: plays with the country shown, goes on across screens, gives way to recitation, stops', async (b, base) => {
  const { ctx, audio } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'radio', 4000);
  const mp3 = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')).s.find(s => !/m3u8/.test(s.u[0]));
  const click = q => p.evaluate(q => document.querySelector(q).click(), q);
  await click(`[data-rdp="${mp3.id}"]`); await p.waitForTimeout(1500);
  must(audio.includes(mp3.u[0]), 'the stream was not requested');
  await p.evaluate(() => { location.hash = '#adhkar'; }); await p.waitForTimeout(800);
  const bar = () => p.evaluate(() => { const m = document.querySelector('#radMini'); return m.hidden ? '' : m.innerText; });
  must(await p.evaluate(() => /أوقف/.test(document.querySelector('#rdmP').getAttribute('aria-label'))) && /مصر|السعودية/.test(await bar()), 'radio bar or country missing: ' + await bar());
  await p.evaluate(() => { const a = new Audio('https://everyayah.com/data/x/001001.mp3'); a.play().catch(() => {}); }); await p.waitForTimeout(500);
  must(/متوقفة/.test(await bar()), 'radio did not give way to recitation');
  await click('#rdmP'); await p.waitForTimeout(500); must(!/متوقفة/.test(await bar()), 'radio did not start again');
  await click('#rdmX'); await p.waitForTimeout(300); must(await bar() === '', 'radio did not stop');
  noErrs(errs); await ctx.close();
});

/* ---------------- batch 13: a tapped box goes to its result ---------------- */
// Distance (px) between the bottom of the header and the top of the result, once scrolling stops.
async function landed(p, sel) {
  let prev = null;
  for (let i = 0; i < 50; i++) { await sleep(150);
    const y = await p.evaluate(s => { const e = document.querySelector(s); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom) : null; }, sel);
    if (y !== null && y === prev && y >= 0 && y < 40) return y; prev = y; }
  return prev;
}
test('jump: tapping a box goes straight to its result, in every screen that has boxes', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const cases = [
    ['hadith', '.hroots [data-c="1"], .hroots .chip:nth-child(4)', '#v-hadith .hsubs'], ['hadith', '.hsubs [data-s]:nth-child(3)', '#v-hadith .hsubs'], ['hadith', '.hroots [data-c=""]', '#v-hadith .hout'],
    ['qudsi', '[data-c="q40"]', '#v-qudsi .hout'], ['akhira', '[data-c="83"]', '#v-akhira .hout'], ['duas/quran', '[data-du="3"]', '#duL'],
    ['tafsir', '#tGo', '#tOut'], ['tafsir', '#tKind [data-k="s"]', '#tOut'], ['signs', '[data-sgg="1"]', '#sgOut .sgseg'], ['prophets', '#prTabs [data-t="l"]', '#prTabs'],
    ['pmap', '[data-pm="5"]', '#pmOut .pmw'], ['rmd', '[data-rd="9"]', '#rmOut .rmday+h3'], ['listen', '[data-r]:nth-child(6)', '#recs+.row'], ['sira', '[data-sip="2"]', '#sip2']];
  const fails = [];
  await Promise.all([0, 1, 2].map(async k => { let at = '', p, errs;
    for (const [v, box, res] of cases.filter((c, i) => ['hadith', 'qudsi', 'akhira', 'duas/quran', 'tafsir', 'signs', 'prophets', 'pmap', 'rmd', 'listen', 'sira'].indexOf(c[0]) % 3 === k)) {
      if (at !== v) { if (p) await p.close(); ({ p, errs } = await L.open(ctx, base, v, 4000)); at = v; }
      const ok = await p.evaluate(([v, q]) => { const e = document.querySelector('#v-' + v.split('/')[0]).querySelector(q); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, [v, box]);
      if (!ok) { fails.push(`${v}: no box ${box}`); continue; }
      const y = await landed(p, res), end = await p.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2), max = v === 'sira' || end ? 200 : 40; // a short page can only scroll to its end
      if (y === null || y < 0 || y >= max) fails.push(`${v} ${box}: result is ${y}px from the header`);
      if (errs.length) fails.push(`${v}: ${errs[0]}`);
    } await p.close(); }));
  must(!fails.length, fails.join(' | '));
  await ctx.close();
});
test('jump: hadith sub-topics stay in reach, the first hadith is on screen, a touch stops the jump', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'hadith', 4000);
  await p.evaluate(() => [...document.querySelectorAll('.hroots .chip')].find(x => /العقيدة/.test(x.textContent)).click()); await landed(p, '#v-hadith .hsubs');
  const vis = () => p.evaluate(() => { const r = document.querySelector('#v-hadith .hrow').getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 80; });
  must(await vis(), 'first hadith is not on screen after a topic');
  await p.evaluate(() => [...document.querySelectorAll('.hsubs .chip')].find(x => /الصحابة/.test(x.textContent)).click()); await sleep(1500);
  must(await vis(), 'first hadith is not on screen after a sub-topic');
  must(await p.evaluate(() => { const r = document.querySelector('.hsubs .on').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), 'chosen sub-topic is not visible in the row');
  await p.evaluate(() => document.querySelector('.hsTop').click());
  const y = await landed(p, '#v-hadith .hroots'); must(y >= 0 && y < 40, 'topics button did not go back up: ' + y);
  const y0 = await p.evaluate(() => { document.querySelector('.hroots .chip').click(); dispatchEvent(new Event('touchstart')); return scrollY; });
  await sleep(1500); must(await p.evaluate(() => scrollY) === y0, 'the page moved although the person was touching it');
  noErrs(errs); await ctx.close();
});

test('jump: a screen opens at its top; Back returns to the old place; opening an ayah still lands on it', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'more', 4000);
  const Y = () => p.evaluate(() => Math.round(scrollY)), bad = [];
  for (const v of ['duas', 'signs', 'rmd', 'names', 'mushaf', 'adhkar']) { await p.evaluate(() => scrollTo(0, 500)); await sleep(80); await p.evaluate(v => { location.hash = '#' + v; }, v); await sleep(900); if (await Y() > 5) bad.push(v + ' ' + await Y()); }
  must(!bad.length, 'opened in the middle: ' + bad.join(', '));
  await p.evaluate(() => { location.hash = '#duas/quran'; }); await sleep(900);
  await p.evaluate(() => document.querySelector('#duL [data-xo]').click()); await sleep(2500);
  const g = await p.evaluate(() => { const e = document.querySelector('#rPage .ay.flash') || document.querySelector('#rPage .ay'), r = e.getBoundingClientRect(); return [location.hash, r.top < innerHeight && r.bottom > 0, !document.querySelector('#reader').hidden]; });
  must(g[0] === '#mushaf' && g[1] && g[2], 'the ayah is not on screen: ' + g);
  await p.evaluate(() => { location.hash = '#names'; }); await sleep(900); await p.evaluate(() => scrollTo(0, 700)); await sleep(200);
  await p.evaluate(() => { location.hash = '#duas'; }); await sleep(900); await p.goBack(); await sleep(1200);
  must(await p.evaluate(() => location.hash) === '#names' && await Y() > 300, 'Back lost the old place: ' + await Y());
  noErrs(errs); await ctx.close();
});

test('radio bar: drags anywhere, resizes by handle and pinch, stays put, taps still work', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'radio', 4000);
  const play = async () => { await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 }); await p.evaluate(() => document.querySelector('[data-rdp="t-mix"]').click()); };
  await play(); await p.waitForTimeout(800);
  const cdp = await ctx.newCDPSession(p);
  const box = q => p.evaluate(q => { const r = document.querySelector(q || '#radMini').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, q);
  const inside = r => r.x >= 0 && r.y >= 0 && r.x + r.w <= 390 && r.y + r.h <= 844 - 60;
  const drag = async (from, to) => { // each argument: list of finger positions
    const pts = k => from.map((f, i) => ({ x: f[0] + (to[i][0] - f[0]) * k, y: f[1] + (to[i][1] - f[1]) * k, id: i }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(0) });
    for (let k = 1; k <= 8; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(k / 8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(500);
  };
  const a = await box(), sy = await p.evaluate(() => scrollY);
  await drag([[a.cx, a.cy]], [[a.cx, 300]]);
  const c = await box(); must(Math.abs(c.cy - 300) < 12, 'bar did not follow the finger: ' + c.cy);
  must(await p.evaluate(() => scrollY) === sy, 'the page scrolled while dragging');
  must(await p.evaluate(() => /أوقف/.test(document.querySelector('#rdmP').getAttribute('aria-label'))), 'dragging pressed a button');
  const z = await box('#rdmZ'); await drag([[z.cx, z.cy]], [[c.cx + (z.cx - c.cx) * 1.35, z.cy]]);
  const big = await box(); must(big.h > c.h * 1.15, `handle did not enlarge it (${c.h} to ${big.h})`); must(inside(big), 'big bar leaves the screen');
  await drag([[big.cx - 60, big.cy], [big.cx + 60, big.cy]], [[big.cx - 30, big.cy], [big.cx + 30, big.cy]]);
  const small = await box(); must(small.h < big.h * .75, `pinch did not shrink it (${big.h} to ${small.h})`);
  await drag([[small.cx, small.cy]], [[389, 843]]); must(inside(await box()), 'bar left the screen or covered the bottom buttons');
  const last = await box(); await p.reload(); await p.waitForTimeout(4000); await play(); await p.waitForTimeout(800);
  const again = await box(); must(Math.abs(again.cy - last.cy) < 6 && Math.abs(again.h - last.h) < 6, 'place or size was not kept');
  const pb = await box('#rdmP'); await p.touchscreen.tap(pb.cx, pb.cy); await p.waitForTimeout(400);
  must(/متوقفة/.test(await p.evaluate(() => document.querySelector('#radMini').innerText)), 'pause does not work after moving');
  await p.evaluate(() => document.querySelector('[data-rdb]').click()); must(await p.evaluate(() => !document.querySelector('#radMini').style.left), 'reset did not work');
  noErrs(errs); await ctx.close();
});

test('radio bar: never rests behind the bottom buttons, wherever it was left and however tall they get', async (b, base) => {
  for (const [seed, big] of [[null, 1], [{ x: .5, y: .99, z: 1 }, 0], [{ x: .9, y: .99, z: 1 }, 1], [{ x: .5, y: 1.4, z: 1.7 }, 0]]) {
    const { ctx } = await L.phone(b, {}); await ctx.addInitScript(o => { if (o) localStorage.setItem('qa_radBar', JSON.stringify(o)); }, seed);
    const { p, errs } = await L.open(ctx, base, 'radio', 3500); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 });
    await p.evaluate(() => document.querySelector('[data-rdp="t-mix"]').click()); await p.waitForTimeout(500);
    if (big) await p.evaluate(() => document.documentElement.classList.add('bigui')); // the «larger text» button zooms the page
    const clear = async when => { await p.waitForTimeout(300); const g = await p.evaluate(() => document.querySelector('#bnav').getBoundingClientRect().top - document.querySelector('#radMini').getBoundingClientRect().bottom); must(g >= 4, `${when}, start ${JSON.stringify(seed)}, larger text ${big}: ${g}px above the buttons`); };
    await clear('at first');
    await p.evaluate(() => { document.querySelector('#bnav').style.paddingTop = '44px'; }); await clear('taller buttons');
    await p.evaluate(() => { document.querySelector('#bnav').style.paddingTop = ''; document.documentElement.classList.add('fsr'); document.body.classList.add('ptOn'); }); await p.waitForTimeout(300);
    await p.evaluate(() => { document.documentElement.classList.remove('fsr'); dispatchEvent(new Event('resize')); }); await p.waitForTimeout(300);
    await p.evaluate(() => document.body.classList.remove('ptOn')); await clear('buttons hidden, then back');
    await p.evaluate(() => { document.querySelectorAll('#bnav a span').forEach(e => { e.style.fontSize = '24px'; }); }); await clear('bigger text');
    noErrs(errs); await ctx.close();
  }
});

// Radio extras: fake stations' servers, so that each feature is checked without the network.
async function radioPhone(b, seed = {}) {
  const { ctx, audio } = await L.phone(b, {}); const seen = [];
  await ctx.addInitScript(o => { if (sessionStorage.getItem('__rs')) return; sessionStorage.setItem('__rs', '1'); for (const k in o) localStorage.setItem('qa_' + k, JSON.stringify(o[k])); }, seed);
  await ctx.addInitScript(() => { window.__sh = []; Object.defineProperty(navigator, 'share', { value: async d => { window.__sh.push(d); }, configurable: true }); });
  const mp3 = fs.readFileSync(path.join(__dirname, 'fixtures', 'tone.mp3')), H = { 'access-control-allow-origin': '*' };
  await ctx.route(/mp3islam\.com|zeno\.fm|kwikmotion\.com|starzplayarabia\.com/, r => { const u = r.request().url(); seen.push(u);
    if (/nowplaying/.test(u)) return r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ now_playing: { song: { text: 'Mahmoud Khalil Al-Hussary - Maryam' } } }) });
    if (/m3u8/.test(u)) return r.fulfill({ status: 200, headers: H, contentType: 'application/vnd.apple.mpegurl', body: '#EXTM3U\n#EXT-X-TARGETDURATION:5\n' });
    if (/metadata\/subscribe/.test(u)) return r.fulfill({ status: 200, headers: H, contentType: 'text/event-stream', body: 'data:' + JSON.stringify({ streamTitle: /oobq2gpmaqmuv/.test(u) ? 'Saud Al-Shuraim - At-Taghabun - التغابن' : /qcvd55b6mp8uv/.test(u) ? '067-1-Surat Al Molk' : ' - ' }) + '\n\n' });
    if (/w1ucgdzcg1euv$/.test(u) && !/metadata/.test(u)) return r.fulfill({ status: 404, headers: H, body: '' });
    return r.fulfill({ status: 200, headers: H, contentType: 'audio/mpeg', body: mp3 }); });
  return { ctx, audio, seen };
}
const noSplash = p => p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 });
test('radio: a shared link opens its station, sharing gives that link, on-air marks, what is playing, data saver', async (b, base) => {
  const { ctx, audio, seen } = await radioPhone(b);
  const { p, errs } = await L.open(ctx, base, 'radio/refaat', 4000); await noSplash(p);
  must(/محمد رفعت/.test(await p.innerText('.rdSd')), 'shared station is not shown first');
  await p.click('.rdSd .btn'); await p.waitForFunction(() => /الحصري/.test(document.querySelector('#rdNow').innerText), null, { timeout: 8000 });
  must(/محمود خليل الحصري · سورة مريم/.test(await p.innerText('#rdNow')), 'now playing is not shown in Arabic');
  await p.evaluate(() => document.querySelector('[data-rdsh="settat"]').click());
  const sh = await p.evaluate(() => window.__sh[0]); must(/#radio\/settat$/.test(sh.url) && /المغرب/.test(sh.text), 'share link: ' + JSON.stringify(sh));
  await p.evaluate(() => document.querySelector('[data-rid="settat"]').scrollIntoView({ block: 'center' }));
  await p.waitForFunction(() => /لا تبث/.test(document.querySelector('[data-rid="settat"] .rdS').textContent) && /^تبث/.test(document.querySelector('[data-rid="casablanca"] .rdS').textContent), null, { timeout: 15000 });
  await p.evaluate(() => { scrollTo(0, 0); document.querySelector('#rdSv').click(); }); audio.length = seen.length = 0;
  await p.evaluate(() => document.querySelector('[data-rdp="r-maher"]').click()); await p.waitForTimeout(1200);
  must(seen.some(u => /listen\/maher/.test(u)) && !audio.some(u => /radio\/maher/.test(u)), 'data saver did not use the lighter stream');
  await p.evaluate(() => document.querySelector('[data-rdg="r"]').click()); must(await p.evaluate(() => { const r = [...document.querySelectorAll('#rdL [data-rid]')]; return r.length > 100 && r.every(e => /^r-/.test(e.dataset.rid)); }), 'reciters button does not show the reciters only');
  noErrs(errs); await ctx.close();
});
test('radio: a tapped station gets the whole connection, a silent address is left quickly and the good one remembered', async (b, base) => {
  const { ctx } = await radioPhone(b), mp3 = fs.readFileSync(path.join(__dirname, 'fixtures', 'tone.mp3')), H = { 'access-control-allow-origin': '*' };
  const S = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')).s.find(s => s.id === 'mareth'), ask = []; let hang = true;
  await ctx.route(/qurango\.net|workers\.dev/, () => {}); /* background checks that never end */
  await ctx.route(u => S.u.includes(u.href), r => { ask.push([S.u.indexOf(r.request().url()), Date.now()]); if (hang && r.request().url() === S.u[0]) return; r.fulfill({ status: 200, headers: H, contentType: 'audio/mpeg', body: mp3 }); });
  const { p, errs } = await L.open(ctx, base, 'radio', 4000); await noSplash(p);
  const live = new Set(), bg = r => /qurango\.net|workers\.dev/.test(r.url()); p.on('request', r => bg(r) && live.add(r)); p.on('requestfailed', r => live.delete(r)); p.on('requestfinished', r => live.delete(r));
  await p.click('[data-rdg="r"]'); await p.waitForTimeout(1500); must(live.size > 2, 'no background checks to stop: ' + live.size);
  const playing = () => p.waitForFunction(() => /بث مباشر الآن/.test(document.querySelector('#rdNow').innerText), null, { timeout: 12000 });
  await p.evaluate(() => document.querySelector('[data-rdg=""]').click()); ask.length = 0; const t0 = Date.now();
  await p.evaluate(() => document.querySelector('[data-rdp="mareth"]').click()); await p.waitForTimeout(1500);
  must(live.size === 0, live.size + ' background checks still share the connection with the sound');
  await playing(); const got = ask.find(a => a[0] === 1); must(got && got[1] - t0 < 8000, 'the silent address was kept too long: ' + JSON.stringify(ask));
  await p.click('#rdmP'); await p.waitForTimeout(400); ask.length = 0; await p.click('#rdmP'); await playing();
  must(ask[0][0] === 1, 'the address that worked was not tried first');
  noErrs(errs); await ctx.close();
});
test('update: new data shows on the first opening after an update, saved copy still works offline', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p } = await L.open(ctx, base, 'more', 3000);
  await p.evaluate(async () => { const old = await (await fetch('data/radio.json')).json(); old.s = old.s.slice(0, 31).map(({ d, x, ...s }) => s); delete old.sn;
    const c = await caches.open('quran-data'); await c.put(new URL('data/radio.json', location.href).href, new Response(JSON.stringify(old), { headers: { 'content-type': 'application/json' } }));
    await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
  const q = await ctx.newPage(); await q.goto(base + 'index.html#radio'); await q.waitForSelector('#rdL [data-rid]', { state: 'attached', timeout: 20000 });
  const all = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')).s.length;
  const n = await q.evaluate(() => [document.querySelectorAll('#rdL [data-rid]').length, document.querySelectorAll('#rdL .rdDs').length]);
  must(n[0] === all && n[1] === all, `the old station list is still shown: ${n} of ${all}`);
  await ctx.setOffline(true); must(await q.evaluate(() => fetch('data/radio.json').then(r => r.json()).then(j => j.s.length)) === all, 'saved copy is not used offline');
  await ctx.close();
});
test('home: the radio button stays in the main icons whatever is used most, and opens the stations', async (b, base) => {
  const hmUse = { qibla: 9, tafsir: 8, adhkar: 7, tasbih: 6, khatma: 5, duas: 4, mp: 3, zakat: 3, riyad: 3, quiz: 3 };
  const { ctx } = await radioPhone(b, { hmUse }); const { p, errs } = await L.open(ctx, base, 'more', 4000); await noSplash(p);
  const go = await p.evaluate(() => [...document.querySelectorAll('.hmTop [data-go]')].map(e => e.dataset.go));
  must(go.length === 8 && go[0] === 'radio' && go[1] === 'qibla' && new Set(go).size === 8, 'main icons: ' + go);
  await p.click('.hmTop [data-go="radio"]'); await p.waitForSelector('#v-radio.on #rdL [data-rid]', { state: 'attached', timeout: 10000 });
  noErrs(errs); await ctx.close();
});
test('radio: every row says what is on now, from the station itself or its published schedule, and nothing when unknown', async (b, base) => {
  const { ctx } = await radioPhone(b); const p = await ctx.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({ time: new Date('2026-12-24T12:40:00Z') }); await p.goto(base + 'index.html#radio'); await p.clock.runFor(6000);
  await p.waitForSelector('#rdL [data-rid]', { state: 'attached', timeout: 20000 });
  const row = async id => { await p.evaluate(i => document.querySelector(`[data-rid="${i}"]`).scrollIntoView({ block: 'center' }), id); for (let i = 0; i < 20; i++) { await p.clock.runFor(500); await p.waitForTimeout(60); } return p.evaluate(i => { const e = document.querySelector(`[data-rid="${i}"] .rdNp`); return e ? e.innerText.trim() : null; }, id); };
  let s = await row('doha'); must(/حسب جدول الإذاعة: في رحاب التفسير$/.test(s), 'Doha at 15:40 Thursday local time: ' + s);
  s = await row('abudhabi'); must(/حسب جدول الإذاعة: وقف الإمارات$/.test(s), 'Abu Dhabi at 16:40 Thursday local time: ' + s);
  s = await row('refaat'); must(/يُذاع الآن: محمود خليل الحصري · سورة مريم$/.test(s), 'station that announces its programme: ' + s);
  must(await row('cairo') === null && await row('sharjah') === null, 'a station that announces nothing has a line');
  s = await row('casablanca'); must(/يُذاع الآن: سعود الشريم · سورة التغابن$/.test(s), 'reciter and surah in Arabic, once: ' + s);
  s = await row('sabratha'); must(/يُذاع الآن: سورة الملك$/.test(s), 'surah name: ' + s); must(await row('mareth') === '', 'an empty title is shown');
  await p.evaluate(() => document.querySelector('[data-rdg="np"]').click()); await p.clock.runFor(500);
  const n = await p.evaluate(() => document.querySelectorAll('#rdL [data-rid]').length), all = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')).s.filter(s => s.sc || s.np).length; must(n === all && n > 10, 'the button shows ' + n + ' of ' + all);
  for (const [d, why] of [['2026-12-29T14:35:00Z', 'two programmes at one time'], ['2027-02-08T09:00:00Z', 'schedule has expired']]) { await p.clock.setSystemTime(new Date(d)); await p.clock.runFor(40000); s = await row('doha'); must(s === '', why + ', but shown: ' + s); }
  noErrs(errs); await ctx.close();
});
test('radio: the title reader takes the title out of a channel, only from its own server, and the rows show surah or lesson', async (b, base) => {
  const http = require('http'), W = await import(require('url').pathToFileURL(path.join(L.ROOT, 'relay/src/index.js')).href), text = Buffer.from("StreamTitle='Maher - Al-Fath';StreamUrl='';"), box = Buffer.alloc(Math.ceil(text.length / 16) * 16); text.copy(box);
  const srv = http.createServer((q, r) => { if (q.headers['icy-metadata'] !== '1') { r.writeHead(200); return r.end('x'); } r.writeHead(200, { 'icy-metaint': '1000' }); r.write(Buffer.alloc(700, 65)); setTimeout(() => { r.write(Buffer.concat([Buffer.alloc(300, 65), Buffer.from([box.length / 16]), box.subarray(0, 9)])); setTimeout(() => r.write(Buffer.concat([box.subarray(9), Buffer.alloc(5000, 66)])), 30); }, 30); });
  await new Promise(k => srv.listen(0, k)); const t = await W.title('http://127.0.0.1:' + srv.address().port + '/'); srv.closeAllConnections(); srv.close(); must(t === 'Maher - Al-Fath', 'title read: ' + t);
  const real = globalThis.fetch, asked = []; globalThis.fetch = async u => { asked.push(String(u)); return new Response('', { status: 404 }); };
  try { for (const u of ['/now/maher', '/now/..%2f..%2fx', '/now/https://example.com/', '/']) await W.default.fetch(new Request('https://x.dev' + u)); } finally { globalThis.fetch = real; }
  must(asked.length === 2 && asked.every(u => /^https:\/\/(backup\.)?qurango\.net\/radio\/maher$/.test(u)), 'asked other servers: ' + asked);
  const T = { maher: 'Maher Al-Muaiqly - Al-Fath', mahmoud_khalil_alhussary: 'x - 011', khalifa_altunaiji: 'Khalifah At-Tonaeijy - Hood', 'saheh-bokharee': 'www.alssunnah.com - كتاب التفسير - قراءة من كتاب صحيح الامام البخاري', 'saheh-muslim': '015sa7e7moslm_khajj', 'Surah_Al-Mulk': 'Abdulrasheed Soufi -  عبدالرشيد صوفي - 067 - Al-Mulk ( Dominion ) سورة الملك' };
  const { ctx } = await radioPhone(b); const H = { 'access-control-allow-origin': '*' };
  await ctx.route(/qurango\.net/, r => r.fulfill({ status: 200, headers: H, contentType: 'audio/mpeg', body: fs.readFileSync(path.join(__dirname, 'fixtures', 'tone.mp3')) }));
  await ctx.route(/reader\.workers\.dev/, r => r.fulfill({ status: 200, headers: H, contentType: 'application/json', body: JSON.stringify({ t: T[r.request().url().split('/').pop()] || '' }) }));
  await ctx.route(/data\/radio\.json/, r => { const d = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')); d.rl = 'https://reader.workers.dev/now/'; r.fulfill({ json: d }); });
  const { p, errs } = await L.open(ctx, base, 'radio', 4000); await noSplash(p);
  for (const [id, w] of [['r-maher', 'سورة الفتح'], ['r-mahmoud_khalil_alhussary', 'سورة هود'], ['r-khalifa_altunaiji', 'سورة هود'], ['t-saheh-bokharee', 'كتاب التفسير · قراءة من كتاب صحيح الامام البخاري'], ['t-Surah_Al-Mulk', 'عبد الرشيد صوفي · سورة الملك'], ['t-saheh-muslim', '']]) {
    await p.evaluate(i => document.querySelector(`[data-rid="${i}"]`).scrollIntoView({ block: 'center' }), id); await p.waitForTimeout(1500);
    const s = await p.evaluate(i => document.querySelector(`[data-rid="${i}"] .rdNp`).innerText.trim(), id); must(s === (w && '🎙 يُذاع الآن: ' + w), id + ': ' + s); }
  noErrs(errs); await ctx.close();
});
test('radio alarm: rings at the set time and before Fajr, night screen opens and closes with Back', async (b, base) => {
  const pray = { meth: 'egypt', asr: 1, loc: ['القاهرة', 30.0444, 31.2357], adh: 0, on: { f: 0, d: 0, a: 0, m: 0, i: 0 }, night: 0 };
  const { ctx } = await radioPhone(b, { pray });
  const p = await ctx.newPage(); const errs = L.watch(p);
  await p.clock.install({ time: new Date('2026-12-24T00:00:00Z') }); await p.goto(base + 'index.html#radio'); await p.clock.runFor(9000);
  await p.waitForSelector('#rdA details', { state: 'attached' });
  await p.evaluate(() => { document.querySelector('.rdA').open = true; document.querySelector('[data-ram="t"]').click(); const h = document.querySelector('#raH'); h.value = '02:10'; document.querySelector('#raS').value = 'refaat'; document.querySelector('[data-raon="1"]').click(); });
  must(/محمد رفعت/.test(await p.innerText('.rdA summary')), 'alarm was not saved');
  await p.evaluate(() => { location.hash = '#radio/night'; }); await p.clock.runFor(1500);
  must(await p.evaluate(() => !document.querySelector('#raNt').hidden), 'night screen did not open');
  const st = () => p.evaluate(() => { const m = document.querySelector('#radMini'); return m.hidden ? '' : m.innerText; });
  await p.clock.runFor(5 * 60e3); must(await st() === '', 'rang too early');
  await p.clock.runFor(5 * 60e3); must(/محمد رفعت/.test(await st()), 'did not ring at its time');
  await p.evaluate(() => { document.querySelector('#raNs').click(); history.back(); }); await p.waitForTimeout(400); await p.clock.runFor(500);
  must(await p.evaluate(() => document.querySelector('#raNt').hidden), 'Back did not close the night screen'); must(/متوقفة/.test(await st()), 'stop did not work');
  await p.evaluate(() => { document.querySelector('#rdmX').click(); document.querySelector('.rdA').open = true; document.querySelector('[data-ram="f"]').click(); document.querySelector('#raB').value = '10'; document.querySelector('[data-raon="1"]').click(); });
  const [at, fajr] = await p.evaluate(() => [JSON.parse(localStorage.getItem('qa_radAl')).at, +window.PRX.tt(0).f]); must(Math.abs(fajr - 10 * 60e3 - at) < 1000, 'not 10 minutes before Fajr');
  noErrs(errs); await ctx.close();
});

/* ---------------- splash ---------------- */
// The splash is one picture with a real loading bar: it stays while the mushaf text loads and leaves as soon as loading ends.
test('splash: the bar follows the loading and the app opens when it ends', async (b, base) => {
  const { ctx } = await L.phone(b); let go; const held = new Promise(r => { go = r; });
  await ctx.route(/data\/quran\.json/, async r => { await held; await r.continue(); });
  await ctx.addInitScript(() => { localStorage.setItem('qa_splv', '2'); localStorage.setItem('qa_splash', '7'); }); // a phone that had an old design saved
  const p = await ctx.newPage(); const errs = L.watch(p);
  await p.goto(base + 'index.html#more', { waitUntil: 'commit' }); await p.waitForSelector('#splash.zmn img.on');
  await p.waitForTimeout(6000);
  const st = await p.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), t = r('#splash .zt'); return { v: +document.querySelector('#splash .zbar').getAttribute('aria-valuenow'), txt: document.querySelector('#splash .zbar b').textContent, inside: t.left >= 0 && t.right <= innerWidth && r('#splash .zbar b').bottom <= innerHeight, saved: localStorage.getItem('qa_splash') }; });
  must(st.v >= 10 && st.v < 80, 'the bar must wait for the mushaf text: ' + st.v); must(st.txt === 'جارٍ التحميل…' && st.inside, JSON.stringify(st)); must(st.saved === '-2', 'old saved design was not replaced');
  const t0 = Date.now(); go(); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 8000 });
  must(Date.now() - t0 < 5000, 'the app opened late: ' + (Date.now() - t0)); must(await p.evaluate(() => document.querySelector('#v-more').offsetHeight > 200), 'home is empty');
  noErrs(errs); await ctx.close();
});
test('splash: the bar never shows without the picture, and the status bar matches', async (b, base) => {
  for (const [skin, after] of [['night', 'rgb(36, 33, 27)'], ['madina', 'rgb(17, 105, 77)']]) {
    const { ctx } = await L.phone(b, { skin }); await ctx.route(/splash\.webp/, () => {}); // the big picture has not arrived yet
    const p = await ctx.newPage(); await p.goto(base + 'index.html#more', { waitUntil: 'commit' }); await p.waitForSelector('#splash .zbar');
    const bar = () => p.evaluate(() => document.querySelector('meta[name=theme-color]').content);
    must(/^url\("data:image\/webp/.test(await p.evaluate(() => getComputedStyle(document.querySelector('#splash .zfrm'), '::before').backgroundImage)), 'no picture behind the bar');
    must(await bar() === '#0e1a2b', 'status bar during the splash: ' + await bar());
    await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 8000 });
    must(await bar() === after, skin + ' status bar: ' + await bar());
    await p.evaluate(() => { document.documentElement.dataset.skin = 'kaaba'; }); await p.waitForTimeout(50); must(await bar() === 'rgb(28, 28, 28)', 'status bar did not follow the theme: ' + await bar());
    await ctx.close();
  }
});
// The picture leaves in one of several ways (splash-exit.js). Phones that can't draw them get the plain fade.
test('splash: every way out opens the app, and the plain fade is there without WebGL', async (b, base) => {
  const { chromium } = require('playwright'), gpu = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const { ctx } = await L.phone(gpu, { size: [320, 568] }), { p, errs } = await L.open(ctx, base, 'more', 500);
    await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 });
    const n = await p.evaluate(() => SplashExit.STYLES.length); must(n >= 11, 'ways: ' + n);
    for (let i = 0; i < n; i++) {
      const r = await p.evaluate(async i => { const e = document.createElement('div'); e.id = 'splash'; document.body.appendChild(e); splShow(e, -2, true); const m = e.querySelector('img'); if (!m.complete) await new Promise(ok => { m.onload = ok; });
        SplashExit.prepare(i); let half = 0; const ok = await SplashExit.run(e, () => half++); const hid = getComputedStyle(e).display === 'none'; e.remove(); return [SplashExit.STYLES[i].name, ok, half, hid, document.querySelectorAll('body>canvas[aria-hidden]').length].join(); }, i);
      must(/^\w+,true,[01],true,0$/.test(r), r);
    }
    noErrs(errs); await ctx.close();
  } finally { await gpu.close(); }
  const { ctx } = await L.phone(b); await ctx.addInitScript(() => { HTMLCanvasElement.prototype.getContext = (g => function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); })(HTMLCanvasElement.prototype.getContext); });
  const { p, errs } = await L.open(ctx, base, 'more', 500); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 });
  noErrs(errs); await ctx.close();
});
test('splash: a failed start shows its message instead of staying on the picture', async (b, base) => {
  const { ctx } = await L.phone(b); await ctx.route(/data\/quran\.json/, r => r.abort()); const p = await ctx.newPage();
  await p.goto(base + 'index.html'); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 8000 });
  must(/حدثت مشكلة/.test(await p.textContent('#boot')), 'no error message'); await ctx.close();
});
test('splash: Settings previews the main picture and keeps another choice', async (b, base) => {
  const { ctx, p, errs } = await (async () => { const { ctx } = await L.phone(b); return { ctx, ...(await L.open(ctx, base, 'more', 500)) }; })(); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 20000 });
  must(await p.evaluate(() => { __t.renderSpl(); return document.querySelector('#splList .on').dataset.sp === '-2'; }), 'main picture is not the chosen one');
  await p.evaluate(() => document.querySelector('#splList [data-sp="-2"]').click()); must(await p.evaluate(() => !!document.querySelector('#splash.zmn')), 'no preview');
  await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 6000 });
  await p.evaluate(() => { document.querySelector('#splList [data-sp="3"]').click(); document.querySelector('#splash').remove(); sessionStorage.removeItem('qa_spl'); });
  await p.reload(); await p.waitForSelector('#splash .zbar'); must(await p.evaluate(() => !document.querySelector('#splash.zmn') && !!document.querySelector('#splash h2')), 'the chosen design did not show');
  await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 8000 }); noErrs(errs); await ctx.close();
});

/* ---------------- seasons ---------------- */
// Ramadan and Eid themes follow the Hijri date by themselves. Opens the app on a given day (Cairo noon).
async function onDay(b, base, day, seed = {}, hash = 'more') {
  const { ctx } = await L.phone(b, { skin: 'madina' });
  await ctx.addInitScript(o => { if (sessionStorage.getItem('__seed')) return; sessionStorage.setItem('__seed', '1'); for (const k in o) localStorage.setItem('qa_' + k, JSON.stringify(o[k])); }, seed);
  const p = await ctx.newPage(); const errs = L.watch(p);
  await p.clock.install({ time: new Date(day + 'T10:00:00Z') });
  await p.goto(base + 'index.html#' + hash);
  const splash = await p.evaluate(() => { const e = document.querySelector('#splash'); return e.classList.contains('zmn') ? 'main' : e.querySelector('h2').textContent; });
  await p.waitForFunction(() => !document.querySelector('#boot')); await p.clock.runFor(9000);
  const look = () => p.evaluate(() => ({ season: document.documentElement.dataset.season || '', skin: document.documentElement.dataset.skin, cards: document.querySelectorAll('.seaBar').length, text: (document.querySelector('#v-more .seaBar') || {}).innerText || '' }));
  return { ctx, p, errs, splash, look };
}
test('seasons: right Hijri days turn the themes on and off', async (b, base) => {
  const { ctx, p, errs } = await onDay(b, base, '2026-12-23');
  const got = await p.evaluate(() => ['2027-02-07', '2027-02-08', '2027-03-08', '2027-03-09', '2027-03-11', '2027-03-12', '2027-05-15', '2027-05-16', '2027-05-19', '2027-05-20'].map(d => (seaNow(new Date(d + 'T10:00:00Z')) || { k: '-' }).k).join(' '));
  must(got === '- ramadan ramadan fitr fitr - - adha adha -', 'season days: ' + got);
  must(await p.evaluate(() => SEAI.ramadan.concat(SEAI.fitr, SEAI.adha).join() === SPL.map((x, i) => i).slice(SPLN).join()), 'splash list and season list differ');
  // every ayah on the season splash screens must match the mushaf text
  const q = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/quran.json'), 'utf8')).s;
  const say = await p.evaluate(() => SPL.slice(SPLN).map(x => [x[6], x[7]]));
  const clean = t => t.normalize('NFC').replace(/[\u06D6-\u06DB]/g, '').replace(/\s+/g, ' ').trim();
  say.forEach(([t, s]) => { const all = clean(q.find(x => 'سورة ' + x[0] === s)[2].join(' ')); must(all.includes(clean(t.replace(/﴿[^﴾]*﴾/g, ' '))), 'ayah differs from the mushaf: ' + s); });
  noErrs(errs); await ctx.close();
});
test('seasons: nothing changes on an ordinary day', async (b, base) => {
  const { ctx, errs, splash, look } = await onDay(b, base, '2026-12-23'); const v = await look();
  must(!v.season && !v.cards && splash === 'main', JSON.stringify([v, splash])); noErrs(errs); await ctx.close();
});
for (const [day, k, t] of [['2027-02-12', 'ramadan', /رمضان مبارك/], ['2027-03-09', 'fitr', /عيد فطر مبارك/], ['2027-05-16', 'adha', /عيد أضحى مبارك/]])
  test(`seasons: ${k} opens with its splash, colours and card`, async (b, base) => {
    const { ctx, p, errs, splash, look } = await onDay(b, base, day, { splash: 3 }); let v = await look();
    must(v.season === k && v.cards === 2 && t.test(splash) && t.test(v.text), JSON.stringify([v, splash]));
    if (k === 'ramadan') must(/اليوم ٥ من رمضان/.test(v.text), 'day number: ' + v.text);
    must(v.skin === 'madina', 'the saved colour was changed');
    await p.evaluate(() => document.querySelector('#skinList [data-k="coffee"]').click()); v = await look();
    must(!v.season && v.skin === 'coffee' && v.cards === 2, 'picking a colour should win: ' + JSON.stringify(v));
    await p.evaluate(() => document.querySelector('#setSea').click()); v = await look();
    must(!v.season && !v.cards, 'switching off should remove the theme');
    noErrs(errs); await ctx.close();
  });
test('seasons: Hijri day fix moves the start, and the season ends while the app is open', async (b, base) => {
  let x = await onDay(b, base, '2027-02-07', { hAdj: 1 }); must((await x.look()).season === 'ramadan', '+1 day should start Ramadan a day early'); await x.ctx.close();
  x = await onDay(b, base, '2027-02-08', { hAdj: -1 }); must(!(await x.look()).season, '-1 day should delay Ramadan'); await x.ctx.close();
  x = await onDay(b, base, '2027-03-11'); must((await x.look()).season === 'fitr', 'third day of Eid');
  await x.p.clock.fastForward(13 * 3600e3); await x.p.clock.runFor(61000);
  const v = await x.look(); must(!v.season && !v.cards, 'the theme stayed after Eid: ' + JSON.stringify(v)); await x.ctx.close();
});
test('seasons: preview from Settings starts and ends', async (b, base) => {
  const { ctx, p, errs, look } = await onDay(b, base, '2026-12-23');
  for (const k of ['ramadan', 'fitr', 'adha']) {
    await p.evaluate(k => document.querySelector(`[data-seapv="${k}"]`).click(), k); const v = await look();
    must(v.season === k && v.cards === 2 && await p.evaluate(() => !!document.querySelector('#splash .zsea')), k + ' preview: ' + JSON.stringify(v));
    await p.evaluate(() => document.querySelector('#splash').remove());
  }
  await p.evaluate(() => document.querySelector('#seaPv').click()); const v = await look();
  must(!v.season && !v.cards, 'preview did not end'); noErrs(errs); await ctx.close();
});

test('store: privacy policy is linked from Sources and rights in both languages and names what is sent online', async (b, base) => {
  const pol = fs.readFileSync(path.join(L.ROOT, 'privacy.html'), 'utf8');
  for (const w of ['OpenStreetMap', 'Overpass', 'Nominatim', 'Open-Meteo', 'الميكروفون', 'Microphone', 'support@nilenation.com', 'privacy@nilenation.com', 'info@nilenation.com', 'https://nilenation.com/', 'https://nilenation.com/en/', 'سياسة الخصوصية', 'Privacy Policy']) must(pol.includes(w), 'privacy.html lacks ' + w);
  for (const lang of ['ar', 'en']) {
    const { ctx } = await L.phone(b, { lang }); const { p, errs } = await L.open(ctx, base, 'credits', 4000);
    const a = await p.evaluate(() => { const x = document.querySelector('#credPriv a'); return x && [x.getAttribute('href'), x.textContent]; });
    must(a && a[0] === 'privacy.html' && (lang === 'en' ? /policy/.test(a[1]) : /السياسة/.test(a[1])), lang + ': ' + JSON.stringify(a));
    const mails = await p.evaluate(() => ['#credCon', '#setCon'].map(s => [...document.querySelectorAll(s + ' a[href^="mailto:"]')].map(x => x.getAttribute('href')).join()));
    const site = await p.evaluate(() => ['#credCon', '#setCon'].map(s => { const x = document.querySelector(s + ' .nnSite'); return x && [x.href, x.target, x.textContent].join(); }));
    must(site.every(x => x === `https://nilenation.com/${lang === 'en' ? 'en/' : ''},_blank,nilenation.com`), lang + ' official website: ' + JSON.stringify(site));
    must(mails.every(m => m === 'mailto:support@nilenation.com,mailto:privacy@nilenation.com,mailto:info@nilenation.com'), lang + ' contact emails: ' + JSON.stringify(mails));
    if (lang === 'en') { const ar = await p.evaluate(() => ['#credCon', '#setCon'].map(s => document.querySelector(s).textContent).join().match(/[\u0600-\u06FF]+/)); must(!ar, 'contact lines not in English: ' + ar); }
    const r = await p.request.get(base + 'privacy.html'); must(r.ok(), 'privacy.html not served');
    noErrs(errs); await ctx.close();
  }
});

/* ---------------- design and wording audit ---------------- */
test('audit: no broken letters in the data, surah and book names are spelled right', () => {
  const bad = [], walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (f.endsWith('.json') && fs.readFileSync(f, 'utf8').includes('\uFFFD')) bad.push(f); });
  walk(path.join(L.ROOT, 'data')); must(!bad.length, 'broken letters in ' + bad.slice(0, 5).join(', '));
  const n = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/quran.json'), 'utf8')).s.map(s => s[0]);
  must(n[13] === 'إبراهيم' && n[75] === 'الإنسان' && n[81] === 'الانفطار' && n[83] === 'الانشقاق', [n[13], n[75], n[81], n[83]].join(' '));
  must(!/(الوحى|النبى|المغازى|التمنى|الأضاحى|المهدى| فى )/.test(fs.readFileSync(path.join(L.ROOT, 'data/k/index.json'), 'utf8')), 'book titles');
});
test('audit: counted nouns, tafsir headings and Quran marks, map names, page buttons', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'map', 5000);
  const html = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8'), src = html.slice(html.indexOf('const CNW='), html.indexOf("const AD='")) + "const ar=n=>String(n).replace(/\\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]),fmt=ar,WD=0,esc=s=>s.replace(/</g,'&lt;');";
  const c = await p.evaluate(src => new Function(src + "return [cn(1, 'aya'), cn(2, 'aya'), cn(2, 'day', 1), cn(7, 'aya'), cn(11, 'hadith'), cn(100, 'hadith'), cn(103, 'aya'), cn(286, 'aya')].join('|')")(), src);
  must(c === 'آية واحدة|آيتان|يومين|٧ آيات|١١ حديثًا|١٠٠ حديث|١٠٣ آيات|٢٨٦ آية', c);
  const t = await p.evaluate(src => { const d = document.createElement('div'); d.innerHTML = new Function('t', src + 'return tfx(t)')('تسمية السورة\n\n• سميت <b>\n\n[التفسير]\n\nقال ﴿ٱلرَّحۡمَٰنِ﴾ نص'); return [[...d.querySelectorAll('.tfh')].map(x => x.textContent.trim()).join(), d.querySelector('.qm').textContent.length > 5, d.textContent.includes('<b>') && !d.textContent.includes('[')]; }, src);
  must(t[0] === 'تسمية السورة,التفسير' && t[1] && t[2], JSON.stringify(t));
  const m = await p.evaluate(() => { const g = document.querySelectorAll('.mapsvg [data-bab]').length, x = [...document.querySelectorAll('.mapleg [data-bab]')]; x[2].click(); return [g, x.length, x.some(e => /…/.test(e.textContent)), !!document.querySelector('.mapleg .on') && !!document.querySelector('.ttree')]; });
  must(m[0] === m[1] && !m[2] && m[3], 'topics map ' + JSON.stringify(m));
  await p.evaluate(() => { location.hash = '#pmap'; }); await p.waitForSelector('#pmOut svg text.sea');
  const s = await p.evaluate(() => [...document.querySelectorAll('[data-pm]')].map((_, i) => { document.querySelectorAll('[data-pm]')[i].click(); const v = document.querySelector('.pmw svg'), q = v.viewBox.baseVal; return [...v.querySelectorAll('.sea')].filter(e => { const r = e.getBBox(); return r.x < q.x - 1 || r.x + r.width > q.x + q.width + 1 || r.y < q.y - 1 || r.y + r.height > q.y + q.height + 1; }).map(e => i + e.textContent); }).flat());
  must(!s.length, 'sea names cut: ' + s.join(', '));
  await p.evaluate(() => { location.hash = '#mp/50'; }); await p.waitForSelector('#mpN');
  must(await p.evaluate(() => document.querySelector('#mpN').getBoundingClientRect().x < document.querySelector('#mpPv').getBoundingClientRect().x), 'next page should be on the left');
  await p.click('#mpN'); await p.waitForFunction(() => /51/.test(location.hash) || document.querySelector('#mpSel').value === '51' || /٥١/.test(document.querySelector('#mpSel').selectedOptions[0].textContent), null, { timeout: 8000 });
  noErrs(errs); await ctx.close();
});
test('audit: settings have no stray titles and big tick boxes; search stays on one line; Hijri fix on its own line', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'search', 5000);
  must(await p.evaluate(() => { const B = document.querySelector('#skinDlg .shbody'); return ![...B.children].some(e => e.matches('h3.seth')); }), 'stray settings title');
  const y = await p.evaluate(() => { const r = e => e.getBoundingClientRect(), f = document.querySelector('#sForm'), m = f.querySelector('.btn:last-of-type'), c = r(document.querySelector('#exact')); return [Math.abs(r(document.querySelector('#q')).y + r(document.querySelector('#q')).height / 2 - r(m).y - r(m).height / 2), c.width]; });
  must(y[0] < 8 && y[1] >= 20, 'search row ' + y);
  await p.evaluate(() => { location.hash = '#hijri'; }); await p.waitForSelector('[data-hadj]');
  must(await p.evaluate(() => !document.querySelector('[data-hadj]').closest('p') && document.querySelector('[data-hadj]').parentElement.matches('.row')), 'Hijri fix is inside the note');
  must(await p.evaluate(() => document.querySelector('#hjOut input[type=checkbox]').getBoundingClientRect().width >= 22), 'tick box size');
  noErrs(errs); await ctx.close();
});
test('audit: English shows ayah numbers in a ring', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' }); const { p, errs } = await L.open(ctx, base, 'tafsir', 6000);
  must(await p.evaluate(() => { const n = document.querySelector('#v-tafsir .num .ayc'); return n && n.textContent === '1' && !n.parentElement.textContent.includes('۝'); }), 'ayah ring');
  must(/286 verses/.test(await p.evaluate(async () => { location.hash = '#mushaf'; await new Promise(r => setTimeout(r, 1500)); return document.querySelector('#idx').innerText; })), 'verse counts in English');
  noErrs(errs); await ctx.close();
});

test('prophets: 25 names are equal squares in straight rows and columns, names fit, on every width and text size', async (b, base) => {
  for (const [lang, uz, big] of [['ar'], ['en'], ['ar', 1.2], ['en', 0, 1]]) {
    const { ctx } = await L.phone(b, { lang });
    await ctx.addInitScript(([uz, big]) => { if (uz) localStorage.setItem('qa_uz', String(uz)); if (big) localStorage.setItem('qa_big', '1'); }, [uz, big]);
    const { p, errs } = await L.open(ctx, base, 'prophets', 4000);
    if (big) must(await p.evaluate(() => document.documentElement.classList.contains('bigui')), 'big mode is on');
    if (uz) must(await p.evaluate(() => document.documentElement.hasAttribute('data-uz')), 'text size is on');
    for (const w of [320, 360, 390, 820]) {
      await p.setViewportSize({ width: w, height: 844 }); await sleep(400);
      const bad = await p.evaluate(() => {
        const bs = [...document.querySelectorAll('#prOut .prGrid [data-pr]')], R = bs.map(e => e.getBoundingClientRect()), n = Math.abs, out = [];
        if (bs.length !== 25) return ['count ' + bs.length];
        R.forEach((r, i) => {
          const t = bs[i].querySelector('span').getBoundingClientRect(), name = bs[i].textContent;
          if (n(r.width - r.height) > 1 || n(r.width - R[0].width) > 1) out.push(name + ' size ' + r.width + 'x' + r.height);
          if (n(r.left - R[i % 5].left) > 1 || n(r.top - R[i - i % 5].top) > 1) out.push(name + ' out of line');
          if (t.left < r.left || t.right > r.right || t.top < r.top || t.bottom > r.bottom) out.push(name + ' text outside ' + Math.round(t.width) + '/' + Math.round(r.width));
        });
        return out;
      });
      must(!bad.length, `${lang} uz${uz || 1} big${big || 0} ${w}px: ` + bad.slice(0, 4).join(', '));
    }
    noErrs(errs); await ctx.close();
  }
});

test('prophets: squares wear the chosen theme with a star, names stay readable in every theme', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'prophets', 4000);
  const skins = [...new Set([...fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8').matchAll(/:root\[data-skin=(\w+)\]\{color-scheme/g)].map(m => m[1]))];
  must(skins.length > 15, 'themes found ' + skins.length);
  const r = await p.evaluate(async skins => {
    await document.fonts.ready;
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const lum = x => { c.fillStyle = x; c.fillRect(0, 0, 1, 1); const d = [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * d[0] + .7152 * d[1] + .0722 * d[2]; };
    const con = (a, b) => { a = lum(a); b = lum(b); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); };
    const bad = [], looks = new Set(), bs = [...document.querySelectorAll('.prGrid .chip')]; bs.forEach(e => { e.style.transition = 'none'; });
    if (![...document.fonts].some(f => /PrN/.test(f.family) && f.status === 'loaded')) bad.push('names font not loaded');
    for (const k of skins) {
      document.documentElement.dataset.skin = k; document.documentElement.dataset.theme = /^(madina|kaaba)$/.test(k) ? 'light' : 'dark';
      for (const e of [bs[0], bs[1]]) {
        const s = getComputedStyle(e), bg = s.backgroundImage.replace(/url\("[^"]*"\)/, '');
        if (bg === s.backgroundImage) bad.push(k + ': no star');
        if (e === bs[1]) looks.add(bg);
        for (const col of bg.match(/(?:rgba?|color)\([^)]*\)/g)) { const v = con(s.color, col); if (v < 4.5) bad.push(k + ' ' + e.textContent + ' contrast ' + v.toFixed(1)); }
      }
    }
    return { bad, looks: looks.size };
  }, skins);
  must(!r.bad.length, r.bad.slice(0, 8).join(', ')); must(r.looks === skins.length, 'themes with their own colour ' + r.looks);
  noErrs(errs); await ctx.close();
});

test('radio: six equal raised blocks, and a pink favourites block that appears with the first star and holds the stations', async (b, base) => {
  for (const [lang, w, big] of [['ar', 390], ['ar', 320], ['en', 360], ['ar', 412, 1], ['en', 820]]) {
    const { ctx } = await L.phone(b, { lang, size: [w, 844] }); if (big) await ctx.addInitScript(() => localStorage.setItem('qa_big', '1'));
    const { p, errs } = await L.open(ctx, base, 'radio', 4000), at = `${lang} ${w}: `;
    const G = () => p.evaluate(() => [...document.querySelectorAll('#rdG [data-rdg]')].map(e => { const r = e.getBoundingClientRect(), R = document.createRange(); R.selectNodeContents(e); const t = R.getBoundingClientRect(); return { k: e.dataset.rdg, w: r.width, h: r.height, x: r.left, y: r.top, n: e.querySelector('span').textContent, ok: e.scrollWidth <= e.clientWidth && t.top >= r.top && t.bottom <= r.bottom }; }));
    let g = await G(); must(g.length === 6 && !g.some(x => x.k === 'fav'), at + 'blocks before any star: ' + g.map(x => x.k));
    must(g.every((x, i) => Math.abs(x.w - g[0].w) < 1 && Math.abs(x.h - g[0].h) < 1 && Math.abs(x.x - g[i % 3].x) < 1 && Math.abs(x.y - g[i - i % 3].y) < 1 && x.ok), at + 'blocks not equal or text outside: ' + JSON.stringify(g));
    const star = i => p.evaluate(async i => { const q = [...document.querySelectorAll('#rdL .rdF[data-rdf]')][i], id = q.dataset.rdf; q.scrollIntoView({ block: 'center', behavior: 'instant' }); await new Promise(r => setTimeout(r, 300)); const y = q.getBoundingClientRect().top; q.click(); const n = document.querySelector(`#rdL [data-rdf="${id}"]`); return { id, moved: n ? Math.abs(n.getBoundingClientRect().top - y) : 0 }; }, i);
    const a = await star(5); must(a.moved < 3, at + 'the list jumped by ' + a.moved); const c = await star(8); g = await G();
    const f = g[6]; must(g.length === 7 && f.k === 'fav' && /[2٢]/.test(f.n) && f.ok && f.w > g[0].w * 2.9, at + 'favourites block: ' + JSON.stringify(f));
    must(await p.evaluate(() => { const s = getComputedStyle(document.querySelector('.rdFv')); return /216, 72, 127/.test(s.backgroundImage) && s.color === 'rgb(255, 255, 255)'; }), at + 'favourites block is not pink');
    await p.evaluate(() => { const q = document.querySelector('#rdQ'); q.value = 'zzz'; q.oninput(); document.querySelector('[data-rdg=fav]').click(); });
    const ids = () => p.evaluate(() => [...document.querySelectorAll('#rdL [data-rid]')].map(e => e.dataset.rid).join());
    must(await ids() === [a.id, c.id].join(), at + 'stations inside: ' + await ids());
    await p.reload(); await p.waitForSelector('#rdG .rdFv', { state: 'attached', timeout: 20000 });
    await p.evaluate(() => document.querySelector('[data-rdg=fav]').click()); await star(0); must(await ids() === c.id, at + 'after one star is removed: ' + await ids());
    await star(0); g = await G(); must(g.length === 6 && (await ids()).split(',').length > 100, at + 'the empty block stayed');
    noErrs(errs); await ctx.close();
  }
});

test('radio: the playing station stands out above the page, the rest lie flat, and it comes down when stopped', async (b, base) => {
  const { ctx } = await radioPhone(b); const { p, errs } = await L.open(ctx, base, 'radio', 4000); await noSplash(p);
  const id = await p.evaluate(() => { const e = document.querySelectorAll('#rdL .rdP[data-rdp]')[2]; e.click(); return e.dataset.rdp; }); await sleep(1500);
  const S = () => p.evaluate(() => [...document.querySelectorAll('#rdL .rdR')].map(e => { const r = e.getBoundingClientRect(); return { id: e.dataset.rid, up: getComputedStyle(e).boxShadow !== 'none', w: r.width, y: r.top, b: r.bottom, l: r.left, r: r.right }; }));
  let s = await S(); must(s.filter(x => x.up).map(x => x.id).join() === id, 'raised: ' + s.filter(x => x.up).map(x => x.id));
  must(s[2].w > s[1].w && s[2].y - s[1].b >= 8 && s[3].y - s[2].b >= 16 && s[2].l >= 0 && s[2].r <= 390, 'raised card place: ' + JSON.stringify(s.slice(1, 4)));
  await p.evaluate(() => document.querySelector('#rdmX').click()); await sleep(400); s = await S(); must(!s.some(x => x.up), 'still raised after stop');
  noErrs(errs); await ctx.close();
});

test('radio: taps on the same spot of a station pause, then stop, then play; a pause it did not ask for plays again', async (b, base) => {
  const { ctx } = await radioPhone(b); const { p, errs } = await L.open(ctx, base, 'radio', 4000); await noSplash(p);
  const S = () => p.evaluate(() => { const e = document.querySelector('#rdL .rdP[data-rdp="t-mix"]'), r = e.getBoundingClientRect(); return { l: e.getAttribute('aria-label').split(' ')[0] + (/مؤقتًا/.test(e.getAttribute('aria-label')) ? '~' : ''), st: document.querySelector('#radMini').hidden ? 'off' : document.querySelector('#rdmT .rdD').className.replace('rdD ', ''), bar: !document.querySelector('#radMini').hidden, y: r.top + r.height / 2, x: r.left + r.width / 2 }; });
  await p.evaluate(() => document.querySelector('#rdL .rdP[data-rdp="t-mix"]').scrollIntoView({ block: 'center', behavior: 'instant' })); await sleep(1500);
  for (let i = 0; i < 2; i++) { await p.evaluate(() => scrollBy({ top: document.querySelector('#rdL .rdP[data-rdp="t-mix"]').getBoundingClientRect().top - 400, behavior: 'instant' })); await sleep(800); }
  let s = await S(); const at = [s.x, s.y], tap = async () => { await p.touchscreen.tap(...at); await sleep(1500); s = await S(); must(Math.abs(s.y - at[1]) < 20, 'the button moved from under the finger: ' + at[1] + ' ' + JSON.stringify(s)); };
  must(s.l === 'شغّل', 'before: ' + JSON.stringify(s));
  for (let i = 0; i < 2; i++) {
    await tap(); must(s.l === 'أوقف~' && /on|wait/.test(s.st) && s.bar, 'play: ' + JSON.stringify(s));
    await tap(); must(s.l === 'أوقف' && s.st === 'pause' && s.bar, 'pause: ' + JSON.stringify(s));
    await tap(); must(s.l === 'شغّل' && s.st === 'off' && !s.bar, 'stop: ' + JSON.stringify(s));
  }
  await tap(); await p.evaluate(() => document.querySelector('#rdmP').click()); await p.evaluate(() => document.querySelector('#rdmP').click()); await sleep(800); s = await S(); must(/on|wait/.test(s.st), 'the bar must pause and go on: ' + JSON.stringify(s));
  await p.evaluate(() => { new Audio('https://everyayah.com/data/x/001001.mp3').play().catch(() => {}); }); await sleep(500); s = await S(); must(s.st === 'pause' && s.l === 'شغّل', 'paused by recitation: ' + JSON.stringify(s));
  await tap(); must(/on|wait/.test(s.st), 'did not play again: ' + JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#rdmX').click()); await sleep(300); await p.evaluate(() => scrollBy({ top: document.querySelector('#rdL .rdP[data-rdp="t-mix"]').getBoundingClientRect().top - 690, behavior: 'instant' })); await sleep(900);
  s = await S(); await p.touchscreen.tap(s.x, s.y); await sleep(1500); s = await S();
  must(await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.rdP[data-rdp="t-mix"]'), [s.x, s.y]), 'the bar covers the button: ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});

for (const [lang, big] of [['ar', 0], ['en', 1]]) test(`radio: a station held with the finger is dragged up or down, the order is kept, and plain taps and scrolling still work (${lang})`, async (b, base) => {
  const { ctx } = await L.phone(b, { lang }); if (big) await ctx.addInitScript(() => localStorage.setItem('qa_big', '1'));
  const { p, errs } = await L.open(ctx, base, 'radio', 4000), at = lang + ': '; await noSplash(p); const cdp = await ctx.newCDPSession(p);
  const ids = (g = 0) => p.evaluate(g => [...document.querySelectorAll('#rdL .rdG')[g].children].map(e => e.dataset.rid), g);
  const show = id => p.evaluate(async id => { const e = document.querySelector(`#rdL [data-rid="${id}"]`); for (let i = 0; i < 3; i++) { e.scrollIntoView({ block: 'center', behavior: 'instant' }); await new Promise(r => setTimeout(r, 200)); } const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; }, id);
  const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const move = async (x, a, z, n = 8) => { for (let k = 1; k <= n; k++) { await T('touchMove', x, a + (z - a) * k / n); await sleep(25); } };
  const state = () => p.evaluate(() => document.querySelector('#radMini').hidden), shot = n => process.env.SHOT && p.screenshot({ path: `${process.env.SHOT}/${lang}-${n}.png` });
  const o = await ids(), swap = (l, i, j) => { l = l.slice(); l.splice(j, 0, l.splice(i, 1)[0]); return l.join(); };
  let c = await show(o[3]), y0 = await p.evaluate(() => scrollY);
  await T('touchStart', c.x, c.y); await move(c.x, c.y, c.y - 200, 5); await T('touchEnd'); await sleep(500);
  must((await ids()).join() === o.join() && await p.evaluate(() => scrollY) > y0 + 60, at + 'a quick swipe did not just scroll');
  c = await show(o[3]); y0 = await p.evaluate(() => scrollY);
  await T('touchStart', c.x, c.y); await sleep(600); await move(c.x, c.y, c.y - c.h * 1.2); await shot('drag');
  await p.evaluate(() => window.dispatchEvent(new Event('online'))); await T('touchEnd'); await sleep(400);
  let n = await ids(); must(n.join() === swap(o, 3, 2) || n.join() === swap(o, 3, 1), at + 'dragged up: ' + n.slice(0, 6)); must(await state(), at + 'dragging started the station');
  must(!await p.evaluate(() => document.querySelector('.sorting,.drg,.rdMv')), at + 'the row stayed lifted');
  c = await show(n[0]); await T('touchStart', c.x, c.y); await sleep(600); await move(c.x, c.y, 835); await sleep(1500); await T('touchEnd'); await sleep(400);
  let m = await ids(); must(m.indexOf(n[0]) >= 5 && m.length === n.length, at + 'the list did not run at the edge, it went to place ' + m.indexOf(n[0]));
  await p.reload(); await p.waitForSelector('#rdL .rdR', { state: 'attached', timeout: 20000 }); await noSplash(p); must((await ids()).join() === m.join(), at + 'the order was lost');
  const R = await ids(3), q = R[20]; c = await show(q); await T('touchStart', c.x, c.y); await sleep(600); await T('touchEnd'); await sleep(300); must(await state(), at + 'holding started the station');
  await shot('buttons'); const bt = await p.evaluate(() => [...document.querySelectorAll('.rdMv button')].map(e => ({ t: e.textContent, ok: e.scrollWidth <= e.clientWidth && e.offsetHeight >= 44 })));
  must(bt.length === 4 && bt.every(x => x.ok && (lang === 'ar' || !/[\u0600-\u06ff]/.test(x.t))), at + 'move buttons: ' + JSON.stringify(bt));
  const press = async k => { const r = await p.evaluate(async k => { let r, y; do { y = r && r.top; await new Promise(f => setTimeout(f, 150)); r = document.querySelector(`[data-rdu=${k}]`).getBoundingClientRect(); } while (r.top !== y); return [r.left + r.width / 2, r.top + r.height / 2]; }, k); await p.touchscreen.tap(...r); await sleep(250); };
  await press('up'); must((await ids(3)).indexOf(q) === 19, at + 'up button'); await press('dn'); await press('dn'); must((await ids(3)).indexOf(q) === 21, at + 'down button');
  await press('top'); must((await ids(3))[0] === q, at + 'first button'); await shot('top'); await press('ok'); await shot('ok'); must(!await p.evaluate(() => document.querySelector('.rdMv')), at + 'done button');
  must((await ids()).join() === m.join(), at + 'another list changed');
  c = await show(q); await p.touchscreen.tap(c.x - 20, c.y); await sleep(500); must(!await state(), at + 'a plain tap does not play'); await p.evaluate(() => document.querySelector('#rdmX').click());
  await p.evaluate(() => document.querySelector('[data-rdo]').click()); must((await ids()).join() === o.join() && !await p.evaluate(() => document.querySelector('[data-rdo]')), at + 'the original order did not come back');
  await p.evaluate(i => i.forEach(x => document.querySelector(`#rdL [data-rdf="${x}"]`).click()), [o[1], o[4], R[2]]); await p.evaluate(() => document.querySelector('[data-rdg=fav]').click()); await sleep(900);
  c = await show(R[2]); await T('touchStart', c.x, c.y); await sleep(600); await move(c.x, c.y, c.y - 500, 12); await T('touchEnd'); await sleep(300);
  must((await ids()).join() === [R[2], o[1], o[4]].join(), at + 'favourites: ' + await ids());
  noErrs(errs); await ctx.close();
});
test('radio: a station added to the app later finds its place in an order the user made before', async (b, base) => {
  const s = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/radio.json'), 'utf8')).s.map(x => x.id), ord = s.slice().reverse().filter(x => x !== s[1]); ord.push('gone');
  const { ctx } = await radioPhone(b, { radOrd: ord }); const { p, errs } = await L.open(ctx, base, 'radio', 4000);
  const g = await p.evaluate(() => [...document.querySelectorAll('#rdL [data-rid]')].map(e => e.dataset.rid));
  must(g.length === s.length && g.indexOf(s[1]) === g.indexOf(s[0]) + 1 && !g.includes('gone'), `${g.length} of ${s.length}, new one at ${g.indexOf(s[1])}, its neighbour at ${g.indexOf(s[0])}`); noErrs(errs); await ctx.close();
});

test('home: the greeting is the salam at every hour, in both languages, with and without a name', async (b, base) => {
  for (const lang of ['ar', 'en']) for (const hour of ['08', '21']) for (const name of ['', 'وليد', 'Walid']) {
    const at = `${lang} ${hour}:00 "${name}": `; const { ctx } = await L.phone(b, { lang });
    await ctx.clock.install({ time: new Date(`2026-11-10T${hour}:00:00+02:00`) });
    await ctx.addInitScript(n => { if (n) localStorage.setItem('qa_prof', JSON.stringify({ name: n, nick: n })); }, name);
    const { p, errs } = await L.open(ctx, base, 'more', 2500);
    const want = lang === 'ar' ? 'السلام عليكم' + (name ? ' يا ' + name : '') : 'As-salamu alaykum' + (name ? ', ' + name : '');
    const r = await p.evaluate(() => ({ h: document.querySelector('#homeTop .hello').textContent, g: document.querySelector('#greet').textContent }));
    must(r.h === want + ' 🤍', at + 'home says ' + r.h); if (name) must(r.g === want + ' 🌙', at + 'the other greeting says ' + r.g);
    if (process.env.SHOT && name && hour === '21') await p.screenshot({ path: `${process.env.SHOT}/${lang}-${name === 'Walid' ? 'w' : 'a'}.png` });
    noErrs(errs, at); await ctx.close();
  }
});

/* ---------------- premium share cards ---------------- */
const PCK = ['night', 'manuscript', 'kiswa', 'zellij', 'marble', 'iznik', 'dawn', 'glass'];
test('share cards: locked ones only preview, cannot be saved or shared, and the free cards work as before', async (b, base) => {
  for (const lang of ['ar', 'en']) {
    const { ctx } = await L.phone(b, { lang, size: [lang === 'en' ? 320 : 390, 780] }); const { p, errs } = await L.open(ctx, base, 'tadabbur', 4000);
    const tap = s => p.evaluate(s => document.querySelector(s).click(), s), S = () => p.evaluate(() => { const i = document.querySelector('#dlgBody > img'); return { w: i && i.naturalWidth, h: i && i.naturalHeight, save: document.querySelector('#imgSave').offsetWidth > 0, share: document.querySelector('#imgShare').offsetWidth > 0, on: document.querySelector('.pcS .on').dataset.pc, locks: document.querySelectorAll('.pcS .pxK').length, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
    await tap('#tdShare'); await p.waitForSelector('#dlgBody > img'); let s = await S(); must(s.w === 1080 && s.save && s.share && s.on === '' && s.locks === 8 && !s.wide, 'free card ' + JSON.stringify(s));
    for (const k of PCK) { await tap(`[data-pc=${k}]`); await p.waitForSelector('#dlgBody > img'); s = await S(); must(s.w === 540 && s.h === 675 && !s.save && !s.share && s.on === k && !s.wide, k + ' ' + JSON.stringify(s)); }
    await tap('[data-pcz=s]'); await p.waitForSelector('#dlgBody > img'); s = await S(); must(s.h === 960 && !s.save, 'status size ' + JSON.stringify(s));
    const dl = []; p.on('download', d => dl.push(d)); await tap('#imgSave'); await sleep(400); must(!dl.length, 'a locked card was saved');
    if (lang === 'en') { const left = await p.evaluate(() => (document.querySelector('#dlg').textContent.match(/[ء-ي]+/g) || []).join(' ')); must(!left, 'Arabic left in English: ' + left); }
    await tap('[data-pc=""]'); await p.waitForSelector('#dlgBody > img'); s = await S(); must(s.w === 1080 && s.save && s.share, 'back to the free cards ' + JSON.stringify(s));
    await tap('[data-pc=night]'); await tap('#imgClose'); await sleep(400); await tap('#tdShare'); await p.waitForSelector('#dlgBody > img'); s = await S(); must(s.on === '' && s.save, 'opens again on the free cards ' + JSON.stringify(s));
    noErrs(errs); await ctx.close();
  }
});
test('share cards: unlocked, saved and shared as a full-size jpg in both sizes, and the last design is remembered', async (b, base) => {
  const { ctx } = await L.phone(b, {}); await ctx.addInitScript(() => { localStorage.setItem('qa_pxOwn', '1'); window.__sh = []; navigator.canShare = () => true; navigator.share = async o => { const f = o.files[0], i = await createImageBitmap(f); __sh.push([f.name, f.type, i.width, i.height, o.text]); }; });
  const { p, errs } = await L.open(ctx, base, 'tadabbur', 4000); const tap = s => p.evaluate(s => document.querySelector(s).click(), s);
  await tap('#tdShare'); must(!await p.$('.pcS .pxK'), 'locks shown to an owner');
  for (const [z, h] of [['p', 1350], ['s', 1920]]) { await tap('[data-pc=marble]'); await tap('#pcOk'); await tap(`[data-pcz=${z}]`); await p.waitForSelector('#dlgBody > img'); await tap('#imgShare'); await sleep(500);
    const r = (await p.evaluate(() => __sh)).pop(); must(r && r[0] === 'ayah.jpg' && r[1] === 'image/jpeg' && r[2] === 1080 && r[3] === h && /﴿/.test(r[4]), z + ' shared ' + JSON.stringify(r)); }
  const [d] = await Promise.all([p.waitForEvent('download'), tap('#imgSave')]); must(/^ayah-\d+-\d+\.jpg$/.test(d.suggestedFilename()), d.suggestedFilename());
  await tap('#imgClose'); await sleep(400); await p.evaluate(() => { location.hash = '#mushaf'; }); await sleep(800); await tap('#aShare'); await p.waitForSelector('#dlgBody > img');
  must(await p.evaluate(() => document.querySelector('.pcS .on').dataset.pc) === 'marble', 'last design not remembered'); noErrs(errs); await ctx.close();
});
test('share cards: every design has its pictures, and the longest and shortest ayat fit inside with every word kept', async (b, base) => {
  const miss = []; for (const k of PCK) for (const e of ['p', 's', 't']) if (!fs.existsSync(path.join(L.ROOT, `px/c/${k}-${e}.webp`))) miss.push(k + e); must(!miss.length, miss.join());
  const { ctx } = await L.phone(b, {}); const { p, errs } = await L.open(ctx, base, 'more', 4000);
  const bad = await p.evaluate(async () => { await __t.pc.font(); const o = [], n = [...Array(6236).keys()].map(g => [__t.ws.text(g).length, g]).sort((a, b) => b[0] - a[0]).map(x => x[1]), G = n.slice(0, 12).concat(n.slice(3000, 3006), n.slice(-6));
    for (const k of __t.pc.keys) for (const z of ['p', 's']) for (const g of G) { const r = __t.pc.fit(k, z, g), t = r.L.join(' '); if (r.L.length * r.lh > r.bh + 1 || r.fz < 26 || r.w > 900 || t.split('\u00A0')[0] !== __t.ws.text(g)) o.push([k, z, g, r.fz, r.L.length, Math.round(r.w)].join()); } return o; });
  must(!bad.length, bad.slice(0, 6).join(' | ')); noErrs(errs); await ctx.close();
});

/* ---------------- premium themes ---------------- */
const PXK = ['qadr', 'rawda', 'zellij', 'kiswa', 'hamra', 'shuruq', 'waha', 'qamariya', 'sadaf', 'usturlab', 'zumurrud', 'fayruz', 'billawr', 'yaqut', 'makhtut', 'majarra', 'fidda', 'ward'];
test('premium: every file the eighteen themes need exists', () => {
  const css = fs.readFileSync(path.join(L.ROOT, 'px/px.css'), 'utf8'), miss = [];
  for (const m of css.matchAll(/url\((?!["']?data:)([^)]+)\)/g)) if (!fs.existsSync(path.join(L.ROOT, 'px', m[1]))) miss.push(m[1]);
  for (const k of PXK) { if (!css.includes(`data-px=${k}]`)) miss.push('css ' + k); for (const e of ['', '-en']) if (!fs.existsSync(path.join(L.ROOT, `px/s/${k}${e}.webp`))) miss.push(k + e); }
  must(!miss.length, miss.join(', '));
  const seen = {}; for (const k of PXK) for (const e of ['', '-en']) { const h = fs.readFileSync(path.join(L.ROOT, `px/s/${k}${e}.webp`)).toString('base64'); must(!seen[h], `the preview of ${k}${e} is the same picture as ${seen[h]}`); seen[h] = k + e; }
});
test('premium: each theme opens every screen, fits narrow and wide phones, and loads its own icons', async (b, base) => {
  const q = PXK.slice(), fails = [];
  await Promise.all([0, 1, 2].map(async () => {
    for (let k; (k = q.shift());) {
      const { ctx } = await L.phone(b, { size: [q.length % 2 ? 320 : 412, 780] }); await ctx.addInitScript(k => { localStorage.setItem('qa_px', JSON.stringify(k)); localStorage.setItem('qa_pxOwn', '1'); }, k);
      const { p, errs } = await L.open(ctx, base, 'more', 5000);
      if (!await p.evaluate(k => [...document.fonts].some(f => f.family.replace(/"/g, '') === 'PxI ' + k && f.status === 'loaded'), k)) fails.push(k + ': icons not loaded');
      for (const v of VIEWS) {
        errs.length = 0; await p.evaluate(v => { location.hash = '#' + v; }, v); await p.waitForTimeout(400);
        const r = await p.evaluate(() => { const o = []; if (document.documentElement.scrollWidth > innerWidth + 1) o.push('wider than the screen');
          const hd = document.querySelector('header'), B = [...hd.querySelectorAll('.top > *')].filter(x => x.getClientRects().length), g = document.createRange(); g.selectNodeContents(B[0]);
          const t = g.getBoundingClientRect(); if (B.slice(1).some(x => { const R = x.getBoundingClientRect(); return R.left < t.right - 1 && R.right > t.left + 1; })) o.push('a header button covers the app name'); return o; });
        r.concat(errs).forEach(x => fails.push(`${k} ${v}: ${x}`));
      }
      await ctx.close();
    }
  }));
  must(!fails.length, fails.length + ' problems: ' + fails.slice(0, 8).join(' | '));
});
test('premium: unlocked, chosen in the Profile, stays after reopening, goes back; a regular colour turns it off', async (b, base) => {
  const { ctx } = await L.phone(b, { skin: 'madina' }); await ctx.addInitScript(() => localStorage.setItem('qa_pxOwn', '1')); let { p, errs } = await L.open(ctx, base, 'profile', 4000);
  const S = () => p.evaluate(() => { const d = document.documentElement; return { px: d.dataset.px || '', theme: d.dataset.theme, skin: d.dataset.skin, on: [...document.querySelectorAll('.pxC.on')].map(x => x.dataset.px).join(), off: document.querySelector('#pxOff').hidden, n: document.querySelectorAll('.pxC').length }; });
  let s = await S(); must(s.n === 18 && s.px === '' && s.off, 'start ' + JSON.stringify(s));
  await p.evaluate(() => { document.querySelector('.pxC[data-px=kiswa]').click(); document.querySelector('#pvBar .pvOk').click(); }); await sleep(500); s = await S(); must(s.px === 'kiswa' && s.theme === 'dark' && s.on === 'kiswa' && !s.off, 'chosen ' + JSON.stringify(s));
  await p.reload(); await sleep(4000); s = await S(); must(s.px === 'kiswa' && s.theme === 'dark', 'after reopening ' + JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#pxOff').click()); await sleep(300); s = await S(); must(s.px === '' && s.theme === 'light' && s.skin === 'madina' && s.on === '', 'back ' + JSON.stringify(s));
  await p.evaluate(() => { document.querySelector('.pxC[data-px=waha]').click(); document.querySelector('#skinList [data-k=othmani]').click(); }); await sleep(300); s = await S(); must(s.px === '' && s.skin === 'othmani' && s.theme === 'dark', 'regular colour ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});

test('premium: all eighteen are locked; a tap only previews, and the preview ends by its button or by closing the app', async (b, base) => {
  const { ctx } = await L.phone(b, { skin: 'madina' }); await ctx.addInitScript(() => { if (!localStorage.getItem('qa_px')) localStorage.setItem('qa_px', '"sadaf"'); });
  const { p, errs } = await L.open(ctx, base, 'profile', 4000);
  const S = () => p.evaluate(() => ({ px: document.documentElement.dataset.px || '', theme: document.documentElement.dataset.theme, saved: localStorage.getItem('qa_px'), pill: !!document.querySelector('#pvBar'), locks: [...document.querySelectorAll('.pxC .pxK')].filter(x => x.getClientRects().length).length }));
  let s = await S(); must(s.locks === 18 && s.px === '' && !s.pill, 'a saved theme must not open while locked ' + JSON.stringify(s));
  const tap = k => p.evaluate(k => document.querySelector(`.pxC[data-px=${k}]`).click(), k);
  await tap('kiswa'); await sleep(500); s = await S(); must(s.px === 'kiswa' && s.pill && s.locks === 18 && s.saved === '"sadaf"', 'preview ' + JSON.stringify(s));
  const bar = await p.evaluate(() => document.querySelector('meta[name=theme-color]').content); must(bar === 'rgb(42, 33, 23)', 'the status bar takes the header colour of the theme: ' + bar);
  await p.evaluate(() => { location.hash = '#more'; }); await sleep(500); s = await S(); must(s.px === 'kiswa' && s.pill, 'preview on another screen ' + JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#pvBar .pvOk').click()); s = await S(); must(s.px === 'kiswa' && s.pill && s.saved === '"sadaf"', 'Apply opened a locked theme ' + JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#pvBar .pvNo').click()); await sleep(300); s = await S(); must(s.px === '' && !s.pill && s.theme === 'light', 'preview ended ' + JSON.stringify(s));
  await p.evaluate(() => { location.hash = '#profile'; }); await sleep(500); await tap('waha'); await sleep(300); await p.reload(); await sleep(4000); s = await S(); must(s.px === '' && !s.pill, 'after reopening ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});

/* Walid 2026-12-31: every premium thing shows a preview first, then Cancel (back to what was there) or Apply (kept). */
test('premium preview: Cancel puts back what was there and saves nothing, Apply keeps it: theme, screen, ornament, card, plan', async (b, base) => {
  for (const lang of ['ar', 'en']) { const { ctx } = await L.phone(b, { lang, skin: 'madina', size: [lang === 'en' ? 320 : 390, 780] });
    await ctx.addInitScript(() => { if (localStorage.getItem('qa_pxOwn')) return; localStorage.setItem('qa_pxOwn', '1'); localStorage.setItem('qa_px', '"sadaf"'); localStorage.setItem('qa_orn', '"dafira"'); localStorage.setItem('qa_mpP', '1'); });
    const { p, errs } = await L.open(ctx, base, 'profile', 4500), at = lang + ': ', G = k => p.evaluate(k => JSON.parse(localStorage.getItem('qa_' + k)), k), D = () => p.evaluate(() => { const d = document.documentElement.dataset; return [d.px || '', d.orn || ''].join(); }), tap = s => p.evaluate(s => document.querySelector(s).click(), s);
    const bar = async w => { const r = await p.evaluate(() => { const e = document.querySelector('#pvBar'), q = e.getBoundingClientRect(), B = [...e.querySelectorAll('button')].map(x => x.getBoundingClientRect()); return { t: e.textContent, ok: q.left >= 0 && q.right <= innerWidth && q.bottom <= innerHeight && B.length === 2 && B[0].top === B[1].top && B.every(x => x.height >= 44), n: document.querySelectorAll('#pvBar').length, top: document.elementFromPoint(B[1].left + B[1].width / 2, B[1].top + 20).closest('#pvBar') === e }; });
      must(r.ok && r.n === 1 && r.top && !/🔒/.test(r.t), at + w + ' bar ' + JSON.stringify(r)); must(lang === 'ar' ? /إلغاء.*تطبيق/.test(r.t) : /Cancel.*Apply/.test(r.t) && !/[ء-ي]/.test(r.t), at + w + ' words ' + r.t); };
    // theme
    await tap('[data-px=kiswa]'); await sleep(400); await bar('theme'); must(await D() === 'kiswa,dafira' && await G('px') === 'sadaf', at + 'theme preview'); must(await p.evaluate(() => document.querySelector('.pxC.on').dataset.px + document.querySelector('.pxC.pv').dataset.px) === 'sadafkiswa', at + 'marks');
    await tap('[data-px=waha]'); await sleep(200); await tap('#pvBar .pvNo'); await sleep(200); must(await D() === 'sadaf,dafira' && await G('px') === 'sadaf' && !await p.$('#pvBar'), at + 'theme cancelled ' + await D());
    await tap('[data-px=waha]'); await tap('#pvBar .pvOk'); must(await D() === 'waha,dafira' && await G('px') === 'waha' && !await p.$('#pvBar'), at + 'theme applied');
    // ornament: the page of the person does not move, and one preview ends the other
    await tap('[data-px=kiswa]'); await tap('[data-or=iznik]'); await p.waitForSelector('#mpW .mpl'); await sleep(500); await bar('ornament'); must(await D() === 'waha,iznik' && await G('orn') === 'dafira', at + 'ornament preview ' + await D());
    await tap('#pvBar .pvNo'); await sleep(900); must(await D() === 'waha,dafira' && await G('orn') === 'dafira' && await G('mpP') === 1 && await p.evaluate(() => location.hash) === '#profile', at + 'ornament cancelled');
    await tap('[data-or=iznik]'); await sleep(800); await tap('#pvBar .pvOk'); await sleep(900); must(await D() === 'waha,iznik' && await G('orn') === 'iznik' && await G('mpP') === 1 && await p.evaluate(() => location.hash) === '#profile', at + 'ornament applied');
    // opening screen: a touch on the picture itself does nothing
    await tap('[data-ps=bab]'); await sleep(400); await bar('screen'); await tap('#splash'); await sleep(1100); must(await p.$('#splash #pvBar') && !await G('pspl'), at + 'screen preview'); await tap('#pvBar .pvNo'); await sleep(1100); must(!await p.$('#splash') && !await G('pspl'), at + 'screen cancelled');
    await tap('[data-ps=bab]'); await sleep(200); await tap('#pvBar .pvOk'); await sleep(1100); must(!await p.$('#splash') && await G('pspl') === 'bab', at + 'screen applied');
    // share card
    await p.evaluate(() => { location.hash = '#tadabbur'; }); await sleep(500); await tap('#tdShare'); await p.waitForSelector('#dlgBody > img'); const C = () => p.evaluate(() => [document.querySelector('.pcS .on').dataset.pc, document.querySelector('#imgSave').offsetWidth > 0, document.querySelector('#pcOk').offsetWidth > 0, document.querySelector('#pcOk').textContent].join());
    await tap('[data-pc=marble]'); await p.waitForSelector('#dlgBody > img'); must((await C()).startsWith('marble,false,true,✓') && !await G('pcD'), at + 'card preview ' + await C()); await tap('#pcNo'); await p.waitForSelector('#dlgBody > img'); must((await C()).startsWith(',true,false') && !await G('pcD'), at + 'card cancelled ' + await C());
    await tap('[data-pc=marble]'); await tap('#pcOk'); await p.waitForSelector('#dlgBody > img'); must((await C()).startsWith('marble,true,false') && await G('pcD') === 'marble', at + 'card applied ' + await C()); await tap('#imgClose'); await sleep(400);
    // plan: a new one replaces the current one only by Apply
    await p.evaluate(() => { location.hash = '#plan'; }); await sleep(400); await tap('#hfGo'); must(!await G('hfP') && await p.isVisible('#hfDay'), at + 'plan preview'); await tap('[data-hf=done]'); must(!await G('hfP') && !await G('hifz'), at + 'a preview was worked on'); await tap('[data-hf=out]'); must(await p.isVisible('#hfGo') && !await G('hfP'), at + 'plan cancelled');
    await tap('#hfGo'); await tap('[data-hf=use]'); const a = JSON.stringify(await G('hfP')); must(a !== 'null' && !await p.$('#hfLock'), at + 'plan applied');
    await tap('[data-hf=new]'); await p.selectOption('#hfK', 's'); await tap('#hfGo'); await tap('[data-hf=out]'); must(JSON.stringify(await G('hfP')) === a, at + 'the current plan was lost'); await tap('#hfOld'); must(await p.isVisible('#hfDay') && !await p.$('#hfLock'), at + 'back to the current plan');
    await tap('[data-hf=new]'); await tap('#hfGo'); await tap('[data-hf=use]'); must(JSON.stringify(await G('hfP')) === a, at + 'replaced after the person said no'); await p.evaluate(() => { window.confirm = () => true; }); await tap('[data-hf=use]'); must((await G('hfP')).k === 's', at + 'the new plan did not replace the old one');
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), at + 'wider than the screen'); noErrs(errs, at); await ctx.close(); }
});
/* ---------------- premium opening screens and page ornaments ---------------- */
const PSK = ['haram', 'fajr', 'bab', 'cairo', 'gild', 'qamar', 'mihrab', 'fanous', 'sahra', 'aqsa', 'qurtuba', 'bahr', 'nur', 'qubba'], ORK = ['tazhib', 'mamluk', 'andalus', 'dafira', 'isfahan', 'kiswa', 'iznik', 'sadafi', 'zumurrud', 'lulu', 'rukham', 'saljuq', 'mughal', 'fidda'];
test('premium extras: every picture and ornament file exists', () => {
  const miss = []; for (const k of PSK) for (const f of [`${k}.webp`, `s/${k}.webp`]) if (!fs.existsSync(path.join(L.ROOT, 'px/o', f))) miss.push(f);
  for (const k of ORK) { if (!fs.existsSync(path.join(L.ROOT, `px/o/s/${k}.webp`))) miss.push('s/' + k); const c = fs.readFileSync(path.join(L.ROOT, `px/o/${k}.css`), 'utf8'); for (const v of ['--o1', '--o2', '--o3', '--o4', '--oF', '--oE', '--oG', '--oM']) if (!c.includes(v + ':')) miss.push(k + ' ' + v); }
  must(!miss.length, miss.join(', '));
});
test('premium extras: locked; a tap only previews, nothing is kept, a saved one does not open', async (b, base) => {
  const { ctx } = await L.phone(b, { skin: 'madina' }); await ctx.addInitScript(() => { if (!localStorage.getItem('qa_orn')) { localStorage.setItem('qa_orn', '"dafira"'); localStorage.setItem('qa_pspl', '"gild"'); } });
  const p = await ctx.newPage(); const errs = L.watch(p); await p.goto(base + 'index.html#profile', { waitUntil: 'commit' }); await p.waitForSelector('#splash.zmn img.on'); must(await p.evaluate(() => !document.querySelector('#splash.zpx')), 'a saved premium screen opened while locked');
  await p.waitForFunction(() => !document.querySelector('#splash') && document.querySelector('#pxOrn'), null, { timeout: 12000 });
  const S = () => p.evaluate(() => ({ orn: document.documentElement.dataset.orn || '', pill: !!document.querySelector('#pvBar'), locks: document.querySelectorAll('.pxE .pxK').length, saved: localStorage.getItem('qa_orn') + localStorage.getItem('qa_pspl') + localStorage.getItem('qa_splash') }));
  let s = await S(); must(s.locks === 28 && !s.orn && !s.pill, 'start ' + JSON.stringify(s)); const saved = s.saved;
  await p.evaluate(() => document.querySelector('[data-ps=bab]').click()); await p.waitForSelector('#splash.zpx img.on'); must(await p.evaluate(() => /مقفلة/.test(document.querySelector('#splash #pvBar').textContent)), 'the preview does not say it is locked');
  await p.evaluate(() => document.querySelector('#pvBar .pvOk').click()); must((await S()).saved === saved && await p.$('#splash #pvBar'), 'Apply kept a locked screen');
  await p.evaluate(() => document.querySelector('#pvBar .pvNo').click()); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 4000 });
  await p.evaluate(() => document.querySelector('[data-or=kiswa]').click()); await p.waitForSelector('#mpW .mpl'); s = await S(); must(s.orn === 'kiswa' && s.pill && s.saved === saved, 'preview ' + JSON.stringify(s));
  await p.evaluate(() => document.querySelector('#pvBar .pvOk').click()); must((await S()).saved === saved, 'Apply kept a locked ornament');
  await p.evaluate(() => document.querySelector('#pvBar .pvNo').click()); s = await S(); must(!s.orn && !s.pill && s.saved === saved, 'preview ended ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});
test('premium extras: unlocked, the screen opens the app, offline falls back to the main one, a regular choice switches it off', async (b, base) => {
  const { ctx } = await L.phone(b, { skin: 'madina' }); await ctx.addInitScript(() => localStorage.setItem('qa_pxOwn', '1')); const { p, errs } = await L.open(ctx, base, 'profile', 4000);
  await p.evaluate(() => { document.querySelector('[data-ps=cairo]').click(); document.querySelector('#pvBar .pvOk').click(); document.querySelector('#splash').remove(); document.querySelector('[data-or=isfahan]').click(); document.querySelector('#pvBar .pvOk').click(); sessionStorage.removeItem('qa_spl'); });
  await p.reload({ waitUntil: 'commit' }); await p.waitForSelector('#splash.zpx img.on'); const s = await p.evaluate(() => ({ src: document.querySelector('#splash img').getAttribute('src'), bar: !!document.querySelector('#splash .zbar'), orn: document.documentElement.dataset.orn, tc: document.querySelector('meta[name=theme-color]').content }));
  must(s.src === 'px/o/cairo.webp' && s.bar && s.orn === 'isfahan' && s.tc === '#17101a', JSON.stringify(s)); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 9000 }); noErrs(errs);
  await ctx.route(/px\/o\/cairo\.webp/, r => r.abort()); await p.evaluate(() => sessionStorage.removeItem('qa_spl')); await p.reload({ waitUntil: 'commit' }); await p.waitForSelector('#splash.zmn:not(.zpx) img.on'); await p.waitForFunction(() => !document.querySelector('#splash'), null, { timeout: 9000 });
  must(await p.evaluate(() => { __t.renderSpl(); document.querySelector('#splList [data-sp="-2"]').click(); return localStorage.getItem('qa_pspl') === '""' && !!document.querySelector('#splList [data-sp="-2"].on'); }), 'the regular choice did not switch the premium one off'); await ctx.close();
});
test('premium extras: the frame stays on the screen, off the words and off the buttons, and the lines keep their width', async (b, base) => {
  await Promise.all([[320, 640], [390, 844], [820, 1100], [900, 800]].map(async (size, i) => { const { ctx } = await L.phone(b, { size }); await ctx.addInitScript(() => localStorage.setItem('qa_pxOwn', '1')); const { p, errs } = await L.open(ctx, base, 'mp/50', 4000);
    const m = r => p.evaluate(r => { const W = document.querySelector(r), L = W.querySelector('#mpL,.mpLx'), B = W.getBoundingClientRect(), T = L.getBoundingClientRect(), c = getComputedStyle(W), px = v => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 0, out = px('--ow') - 4, top = px('--oh') - 5, bar = W.parentNode.querySelector('.mpbar'), nav = document.querySelector(r === '#mpW' ? '.mpnav' : '#rNext');
      return { w: T.width, left: B.left - out, right: innerWidth - B.right - out, gap: Math.min(T.left - B.left, B.right - T.right), img: c.borderImageSource.slice(0, 10), wide: document.documentElement.scrollWidth > innerWidth + 1, nav: nav && nav.offsetHeight ? nav.getBoundingClientRect().top - B.bottom - top : 9, bar: bar ? B.top + scrollY - top - bar.getBoundingClientRect().bottom - scrollY : 9 }; }, r);
    for (const r of ['#mpW', '#rPage']) { if (r === '#rPage') { await p.evaluate(() => { __t.orn(''); location.hash = '#mushaf'; }); await p.waitForTimeout(500); await p.evaluate(() => __t.openPage(49)); await p.waitForTimeout(1200); }
      const a = await m(r); for (const o of [ORK[i], ORK[i + 6], ORK[i + 10]]) { await p.evaluate(k => __t.orn(k), o); await p.waitForTimeout(700); const z = await m(r);
      must(z.img === 'url("data:' && z.left >= -.5 && z.right >= -.5 && z.gap >= 5 && !z.wide && z.nav >= 0 && z.bar >= -.5, `${size} ${r} ${JSON.stringify(z)}`); must(size[0] >= 600 ? z.w > a.w * .95 : z.w >= a.w - 1, `${size} ${r} ${o} lines got narrower ${a.w} ${z.w}`); } }
    noErrs(errs); await ctx.close(); }));
});

test('premium: the pictures in the Profile are half size, in two rows that scroll sideways, and the names fit', async (b, base) => {
  await Promise.all([['ar', 320], ['en', 390], ['ar', 820]].map(async ([lang, w]) => { const { ctx } = await L.phone(b, { lang, size: [w, 844] }); const { p, errs } = await L.open(ctx, base, 'profile', 4000);
    const r = await p.evaluate(() => ({ wide: document.documentElement.scrollWidth > innerWidth + 1, G: [...document.querySelectorAll('.pxG')].map(g => { const c = [...g.children], y = c.map(x => Math.round(x.getBoundingClientRect().top)); return { rows: new Set(y).size, w: Math.max(...c.map(x => x.offsetWidth)), cut: c.filter(x => { const n = x.querySelector('b'); return n.scrollWidth > n.clientWidth + 1; }).map(x => x.textContent), first: Math.min(...c.map(x => { const q = x.getBoundingClientRect(), h = g.getBoundingClientRect(); return document.dir === 'ltr' ? q.left - h.left : h.right - q.right; })) }; }) }));
    must(!r.wide && r.G.length === 3 && r.G.every(g => g.w <= 80 && !g.cut.length && (w >= 700 || (g.rows === 2 && g.first >= 10))), lang + w + ' ' + JSON.stringify(r)); noErrs(errs); await ctx.close(); }));
});

test('my mistakes: «صحّحني» saves the missed ayah, the hidden review counts right recitations and removes it after three', async (b, base) => {
  const { ctx } = await L.phone(b, {});
  const { p, errs } = await L.open(ctx, base, 'mp/604', 6000);
  const say = L => p.evaluate(L => { window.__say = L; }, L), D = () => p.evaluate(() => __t.ek.d), tap = s => p.evaluate(s => document.querySelector(s).click(), s);
  // Al-Falaq: ayah 3 has a wrong word, ayah 4 is left out between two recited ones, 1 2 5 are right
  await say(['قل أعوذ برب الفلق', 'من شر ما خلق', 'ومن شر قاسم إذا وقب', 'ومن شر حاسد إذا حسد']); await tap('#mpLv'); await sleep(3000); await tap('#lvX'); await sleep(600);
  let d = await D(), G = Object.keys(d).map(Number).sort((a, b) => a - b); const g0 = 6236 - 6 - 5;
  must(G.join() === [g0 + 2, g0 + 3].join(), 'saved ayat ' + JSON.stringify(d)); must(d[g0 + 2].w[2] === 'قاسم' && d[g0 + 2].k === 0, 'saved word ' + JSON.stringify(d[g0 + 2]));
  must(/أخطائي/.test(await p.textContent('#toast')), 'no word to the person about the saved ayat');
  must(!(await p.evaluate(() => __t.ek.due().length)), 'due on the same day');
  // three review days: pretend each time that the last days were earlier
  const back = n => p.evaluate(([g, n]) => { const d = JSON.parse(localStorage.qa_ekD); for (const k in d) if (+k !== g) delete d[k]; const e = d[g]; e.t -= n; e.d -= n; if (e.l) e.l -= n; localStorage.qa_ekD = JSON.stringify(d); }, [g0 + 2, n]);
  const review = async L => { await tap('#ekGo'); await sleep(300); must(await p.evaluate(() => getComputedStyle(document.querySelector('.ekx')).color === 'rgba(0, 0, 0, 0)'), 'the ayah is not hidden'); await say(L); await tap('#ekMic'); await sleep(3200); };
  await back(1); await p.goto(base + 'index.html#more'); await p.reload(); await sleep(4000);
  must(await p.isVisible('#tdEk'), 'no reminder on the home screen'); must(/الفلق/.test(await p.textContent('#tdEk')), 'the reminder does not name the ayah');
  await p.evaluate(() => { location.hash = '#errs'; }); await sleep(500);
  must(await p.evaluate(() => document.querySelectorAll('.ekc.due .ekt .bad').length === 1), 'the wrong word is not marked');
  await review(['بسم الله الرحمن الرحيم', 'ومن شر غاسق إذا وقب']); d = await D(); must(d[g0 + 2].k === 1, 'first right recitation ' + JSON.stringify(d));
  await tap('#ekNx'); await sleep(200); await tap('#ekFin'); await sleep(500); must(!(await p.$('#ekGo')), 'still due after a right recitation');
  await back(3); await p.reload(); await sleep(4000); await review(['ومن شر غاسق']); await tap('#ekMic'); await sleep(400);
  must(await p.isVisible('#ekY') && await p.isVisible('#ekNo'), 'an unfinished ayah must ask the person'); must((await D())[g0 + 2].k === 1, 'counted before the answer');
  await tap('#ekY'); await sleep(300); must((await D())[g0 + 2].k === 2, 'second right recitation');
  await p.goBack(); await sleep(500); must(await p.isVisible('.ekc'), 'back does not return to the list');
  await back(7); await p.reload(); await sleep(4000); await review(['ومن شر غاسق إذا وقب']);
  must(!Object.keys(await D()).length, 'not removed after three right recitations'); must(/أتقنتها/.test(await p.textContent('#ekOut')), 'no word that it was mastered');
  noErrs(errs); await ctx.close();
});
test('my mistakes: a mistake in the review starts the count again, long ayat are shortened, English has no Arabic labels, the notification comes once on the due day', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' });
  await ctx.addInitScript(() => { if (!localStorage.qa_ekD) { const n = new Date(), t = Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5); localStorage.qa_ekD = JSON.stringify({ 288: { w: { 40: 'كلمة' }, n: 1, t: t - 1, k: 0, l: 0, d: t }, 6224: { w: { 1: '' }, n: 2, t: t - 9, k: 2, l: t - 7, d: t } }); } });
  const { p, errs } = await L.open(ctx, base, 'errs', 5000); const tap = s => p.evaluate(s => document.querySelector(s).click(), s);
  must((await p.evaluate(() => document.querySelector('.ekt').textContent.split(' ').length)) < 30, 'a long ayah is shown whole');
  const ar = await p.evaluate(() => { const o = document.querySelector('#v-errs').cloneNode(true); o.querySelectorAll('[data-noi18n]').forEach(e => e.remove()); return (o.textContent.match(/[ء-ي]+/g) || []).join(' '); }); must(!ar, 'Arabic left in English: ' + ar);
  await tap('[data-ekr="6224"]'); await sleep(300); await tap('#ekShow'); await sleep(200); await tap('#ekNo'); await sleep(200);
  const e = await p.evaluate(() => __t.ek.d[6224]); must(e.k === 0 && e.n === 3 && e.d === e.t + 1, 'count not started again ' + JSON.stringify(e));
  // service worker part, run here with stand-ins
  const src = fs.readFileSync(path.join(L.ROOT, 'sw.js'), 'utf8'), H = [], shown = [], C = new Map(), day = Math.floor(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) / 864e5);
  const cache = { match: async k => { const v = C.get(k); return v == null ? undefined : { json: async () => JSON.parse(v), text: async () => v }; }, put: async (k, r) => C.set(k, await r.text()) };
  class Dt extends Date { getHours() { return 12; } }
  new Function('self', 'caches', 'Date', src)({ addEventListener: (t, f) => t === 'periodicsync' && H.push(f), registration: { showNotification: async (t, o) => shown.push(o.body) } }, { open: async () => cache }, Dt);
  const fire = async () => { const w = []; H.forEach(f => f({ tag: 'er-due', waitUntil: x => w.push(x) })); await Promise.all(w); };
  await fire(); must(!shown.length, 'notified with no list'); C.set('https://er-due.local/list', JSON.stringify({ en: 0, l: [[day + 1, 'ب']] })); await fire(); must(!shown.length, 'notified before the day');
  C.set('https://er-due.local/list', JSON.stringify({ en: 0, l: [[day, 'أ'], [day + 1, 'ب']] })); await fire(); await fire(); must(shown.length === 1 && shown[0] === 'أ', 'notifications: ' + shown.join('|'));
  noErrs(errs); await ctx.close();
});

/* ---------------- words of the day ---------------- */
test('words of the day: every word is in its verse, its meaning is word for word from the source, wrong answers differ', () => {
  const J = f => JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data', f), 'utf8')), W = J('x/wday.json'), FL = [];
  J('quran.json').s.forEach((s, i) => s[2].forEach((t, a) => FL.push([i + 1, a + 1, t])));
  const plain = t => t.replace(/[ٱأإآ]/g, 'ا').replace(/[^ء-غف-ي]/g, '');
  must(W.length === 350, 'words: ' + W.length);
  W.forEach((r, i) => { const [s, a, t] = FL[r[0]], w = t.split(' ').slice(r[1], r[1] + r[2]), at = `row ${i} (${s}:${a})`;
    must(w.length === r[2], at + ': word is not in the verse');
    const src = J(`t/g/${s}.json`)[a].split('\n\n').map(x => x.trim().match(/^﴿([^﴾]*)﴾: ([\s\S]*)$/)).filter(Boolean);
    must(src.some(m => m[2] === r[3] && plain(m[1]) === plain(w.join(''))), at + ': meaning is not the one in the source');
    must(J(`en/q/${s}.json`)[a - 1][0].replace(/\[\d+\]/g, '').toLowerCase().includes(r[4].toLowerCase()), at + ': English is not in the translation');
    const o = [i, r[5], r[6]]; must(new Set(o).size === 3 && o.every(x => W[x]) && new Set(o.map(x => W[x][3])).size === 3 && new Set(o.map(x => W[x][4])).size === 3, at + ': answers repeat'); });
  must(new Set(W.map(r => r[0] + '/' + r[1])).size === 350, 'a word appears twice');
});
test('words of the day: read, answer, missed words come back in the review, a new day brings new words, skipped days lose none', async (b, base) => {
  for (const lang of ['ar', 'en']) { const { ctx } = await L.phone(b, lang === 'en' ? { lang } : {}); const { p, errs } = await L.open(ctx, base, 'wday', 4000);
    const st = () => p.evaluate(() => JSON.parse(localStorage.qa_wday)), W = JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data/x/wday.json'), 'utf8'));
    const words = () => p.evaluate(() => [...document.querySelectorAll('#wdOut .wdC .wdM')].map(x => x.textContent)), mean = k => W[k][lang === 'en' ? 4 : 3];
    must(JSON.stringify(await words()) === JSON.stringify([0, 1, 2, 3, 4].map(mean)), lang + ': first five words');
    must(await p.evaluate(() => [...document.querySelectorAll('#wdOut .wdA')].every(x => x.querySelector('mark'))), 'word is not marked in its verse');
    if (lang === 'en') { await p.waitForFunction(() => [...document.querySelectorAll('.wdT')].every(x => !x.hidden)); must(await p.evaluate(() => { const c = document.querySelector('#wdOut').cloneNode(true); c.querySelectorAll('[lang=ar]').forEach(x => x.remove()); return !/[\u0621-\u064A]/.test(c.textContent); }), 'Arabic left in English mode'); }
    // answers n questions: right ones, except the first
    const quiz = async (n, miss) => { for (let i = 0; i < n; i++) { must(await p.evaluate(() => document.querySelectorAll('#wdOut [data-wa]').length) === 3, 'not three answers');
      const good = await p.evaluate(() => document.querySelector('#wdOut .wmw').textContent.trim()), k = await p.evaluate(([W, g]) => [...document.querySelectorAll('#wdOut [data-wa]')].map(x => +x.dataset.wa).find(k => window.__wq(W[k]) === g), [W, good]);
      const pick = i === 0 && miss ? await p.evaluate(k => [...document.querySelectorAll('#wdOut [data-wa]')].map(x => +x.dataset.wa).find(x => x !== k), k) : k;
      await p.click(`#wdOut [data-wa="${pick}"]`); must(await p.evaluate(k => document.querySelector('#wdOut .ok').dataset.wa === String(k), k), 'the right answer is not the green one'); await p.waitForTimeout(500);
      must(await p.evaluate(() => { const r = document.querySelector('#wdNx').getBoundingClientRect(), n = document.querySelector('#bnav').getBoundingClientRect(); return r.bottom <= n.top + 1; }), 'the next button is behind the bottom bar'); await p.click('#wdNx'); } };
    await p.evaluate(async () => { const q = await (await fetch('data/quran.json')).json(), F = [].concat(...q.s.map(s => s[2])); const n = t => t.replace(/[ٱأإآ]/g, 'ا').replace(/[^ء-غف-ي]/g, ''); window.__wq = r => { const w = n(F[r[0]].split(' ').slice(r[1], r[1] + r[2]).join('')), e = document.querySelector('#wdOut .wmw').textContent; return n(e) === w ? e.trim() : null; }; });
    await p.click('#wdGo'); await quiz(5, true);
    let s = await st(); must(s.q === 4 && Object.keys(s.s).length === 5 && Object.values(s.s).filter(x => !x).length === 1, lang + ': result ' + JSON.stringify(s));
    await p.click('#wdRv'); await quiz(5, false); s = await st(); must(s.q === 4 && Object.values(s.s).every(x => x === 1), lang + ': after the review ' + JSON.stringify(s));
    // the same day keeps the result, three days later the next five words come
    await p.reload(); await p.waitForTimeout(3500); must(await p.$('#wdRv') && !await p.$('#wdGo'), 'the result was not kept today');
    await p.evaluate(() => { const s = JSON.parse(localStorage.qa_wday); s.d -= 3; localStorage.qa_wday = JSON.stringify(s); }); await p.reload(); await p.waitForTimeout(3500);
    must(JSON.stringify(await words()) === JSON.stringify([5, 6, 7, 8, 9].map(mean)), lang + ': next five words');
    // opened but not answered: the same words wait
    await p.evaluate(() => { const s = JSON.parse(localStorage.qa_wday); s.d -= 1; localStorage.qa_wday = JSON.stringify(s); }); await p.reload(); await p.waitForTimeout(3500);
    must((await words())[0] === mean(5), lang + ': unanswered words were lost');
    await p.evaluate(() => { location.hash = '#more'; }); await p.waitForTimeout(800); must(await p.isVisible('.wyChip') && await p.evaluate(() => !!document.querySelector('#hmMain [data-go="wday"]')), 'not on the home screen');
    noErrs(errs); await ctx.close(); }
});

/* ---------------- ads ---------------- */
const AD_HOST = /googlesyndication\.com/;
const adOn = async (ctx, status) => { const asked = [];
  await ctx.addInitScript(() => { window.__ads = { on: 1, client: 'ca-pub-0000000000000000', slot: '1' }; });
  await ctx.route(AD_HOST, r => { asked.push(r.request().url()); return status === 'hang' ? null : status ? r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
    body: `{const i=document.querySelector('#adS ins');i.dataset.adStatus='${status}';i.textContent='AD'}` }) : r.abort(); });
  return asked; };
test('ads: switched off nothing is shown or asked for; the app says it has no ads only while that is true', async (b, base) => {
  const s = fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8'), on = /ADS=Object\.assign\(\{[^}]*(on|fs|rw):1/.test(s);
  const claims = /لا يعرض إعلانات|no advertising/.test(fs.readFileSync(path.join(L.ROOT, 'privacy.html'), 'utf8')) || s.includes('مجانًا دون إعلانات');
  must(!(on && claims), 'ads are on but privacy.html or the credits still say there are none');
  must((s.match(/class="adsbygoogle"/g) || []).length === 1, 'more than one ad place');
  if (on) return;
  const { ctx } = await L.phone(b); const asked = []; ctx.on('request', r => { if (AD_HOST.test(r.url())) asked.push(r.url()); });
  const { p, errs } = await L.open(ctx, base, 'more', 4000); await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForTimeout(800);
  must(!asked.length && !await p.isVisible('#adS'), 'something about ads is showing'); noErrs(errs); await ctx.close();
});
test('ads: only at the end of the home screen, never on another screen or while something plays, no empty box', async (b, base) => {
  { const { ctx } = await L.phone(b); const asked = await adOn(ctx, 'filled'); const { p, errs } = await L.open(ctx, base, 'mp', 4000);
    must(!asked.length, 'asked for an ad from the mushaf');
    await p.evaluate(() => { location.hash = '#more'; }); await p.waitForTimeout(1000); must(!asked.length, 'asked before the end of the home screen');
    await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForFunction(() => { const i = document.querySelector('#adS ins'); return i.dataset.adStatus === 'filled'; });
    must(await p.isVisible('#adS ins'), 'no ad on the home screen');
    must(await p.evaluate(() => window.adsbygoogle.requestNonPersonalizedAds === 1), 'personalized ads were asked for');
    must(await p.evaluate(() => { scrollTo(0, 1e6); const a = document.querySelector('#adS').getBoundingClientRect(), n = document.querySelector('#bnav').getBoundingClientRect(), g = [...document.querySelectorAll('#feats .hmG')].pop().getBoundingClientRect(); return a.bottom <= n.top && a.top - g.bottom >= 20; }), 'the ad touches the buttons or the bottom bar');
    for (const v of VIEWS.filter(v => v !== 'more')) { await p.evaluate(v => { location.hash = '#' + v; }, v); await p.waitForTimeout(120); must(!await p.isVisible('#adS'), 'ad on the screen ' + v); }
    await p.evaluate(() => { location.hash = '#more'; }); await p.waitForTimeout(500); must(await p.isVisible('#adS'), 'gone after coming back');
    await p.evaluate(() => { window.__t.play(0); }); await p.waitForTimeout(700); must(await p.evaluate(() => 'adq' in document.documentElement.dataset) && !await p.isVisible('#adS'), 'ad while the recitation plays');
    await p.evaluate(() => { const a = document.querySelector('#au'); a.pause(); }); await p.waitForTimeout(500);
    await p.evaluate(() => { location.hash = '#more'; }); await p.waitForTimeout(500); must(await p.isVisible('#adS'), 'gone after the recitation stopped');
    must(asked.length === 1, 'asked ' + asked.length + ' times'); noErrs(errs); await ctx.close(); }
  // hang: the ad server never answers. early: the end of the home screen is reached while the opening picture is still up
  for (const [st, early] of [['unfilled'], [null], ['hang'], ['unfilled', 1], [null, 1], ['filled', 1]]) { const { ctx } = await L.phone(b); const asked = await adOn(ctx, st);
    const { p } = await L.open(ctx, base, 'more', early ? 900 : 4000), why = ' (' + st + (early ? ', early' : '') + ')', gone = () => p.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 20000 });
    if (early) must(await p.evaluate(() => !!document.getElementById('splash')), 'the opening picture left too soon for this test'); else await gone();
    await p.evaluate(() => scrollTo(0, 1e6)); if (early) { await p.waitForTimeout(300); must(!asked.length, 'asked behind the opening picture' + why); await gone(); }
    await p.waitForFunction(f => { const x = document.querySelector('#adS'), i = x.querySelector('ins'); return f ? i.dataset.adStatus === 'filled' && x.getClientRects().length : !x.getClientRects().length; }, st === 'filled', { timeout: 12000 })
      .catch(() => { throw new Error((st === 'filled' ? 'no ad' : 'an empty ad box stays') + why); });
    must(asked.length === 1, 'asked ' + asked.length + ' times' + why); await ctx.close(); }
});

const fullAds = (ctx, o) => ctx.addInitScript(o => { window.__ads = o.ads; window.__go = []; window.__adGo = u => window.__go.push(u);
  if (sessionStorage.getItem('adSet')) return; sessionStorage.setItem('adSet', '1'); for (const k in o.ls) localStorage.setItem(k, JSON.stringify(o.ls[k])); }, o);
const OLD = () => Date.now() - 9 * 864e5;
test('ads: the full-screen ad comes only when another quiz round is chosen, not twice in six hours, never to premium, new or web users, nor over a sound', async (b, base) => {
  const again = async (o, before) => { const { ctx } = await L.phone(b); await fullAds(ctx, o); const { p, errs } = await L.open(ctx, base, 'quiz', 4000);
    if (before) await before(p);
    const play = async () => { for (let i = 0; i < 5; i++) { await p.waitForSelector('#qzOut .qo button'); await p.evaluate(() => document.querySelector('#qzOut .qo button').click()); await p.evaluate(() => document.querySelector('#qzGo').click()); }
      await p.waitForSelector('#qzPr'); const n = await p.evaluate(() => __go.length); await p.evaluate(() => document.querySelector('#qzPr').click()); await p.waitForSelector('#qzOut .qo button'); return n; };
    const early = await play(); const first = await p.evaluate(() => __go.slice()); await play(); const all = await p.evaluate(() => __go.length);
    noErrs(errs); return { p, ctx, early, first, all }; };
  const ads = { fs: 1 }, ls = { qa_twaA: 1, qa_adF: OLD() };
  { const r = await again({ ads, ls }); must(r.early === 0 && r.first.length === 1 && r.all === 1, 'the ad ' + JSON.stringify([r.early, r.first, r.all]));
    must(/^intent:\/\/ad\?k=full&l=ar#Intent;scheme=quranapp;package=com\.nilenation\.aldhikr;end$/.test(r.first[0]), r.first[0]);
    await r.p.evaluate(() => localStorage.setItem('qa_adT', '0')); for (const v of VIEWS) { await r.p.evaluate(v => { location.hash = '#' + v; }, v); await r.p.waitForTimeout(80); }
    must(await r.p.evaluate(() => __go.length) === 1, 'an ad while moving between the screens'); await r.ctx.close(); }
  for (const [why, o, before] of [['switched off', { ads: {}, ls }], ['premium', { ads, ls: { ...ls, qa_pxOwn: 1 } }], ['first days', { ads, ls: { qa_twaA: 1 } }], ['web page', { ads, ls: { qa_adF: OLD() } }],
    ['a sound', { ads, ls }, p => p.evaluate(() => { window.__t.play(0); }).then(() => p.waitForFunction(() => 'adq' in document.documentElement.dataset))]]) {
    const r = await again(o, before); must(r.all === 0, 'an ad shown: ' + why); await r.ctx.close(); }
});
test('ads: watching an ad opens one theme for a day, with its own code only, and it closes after the day', async (b, base) => {
  const { ctx } = await L.phone(b, { skin: 'madina' }); await fullAds(ctx, { ads: { rw: 1 }, ls: { qa_twaA: 1 } }); const { p, errs } = await L.open(ctx, base, 'profile', 4000);
  const S = () => p.evaluate(() => ({ px: document.documentElement.dataset.px || '', offer: !!document.querySelector('#pxAdB') && document.querySelector('#pxAdB').getClientRects().length > 0, locks: document.querySelectorAll('.pxC .pxK').length, day: localStorage.getItem('qa_pxDay') }));
  const back = async q => { await p.goto(`${base}index.html?twa=1&ads=1${q}#profile`); await p.reload(); await sleep(4000); };
  let s = await S(); must(!s.offer, 'offered before a theme was tapped');
  await p.evaluate(() => document.querySelector('.pxC[data-px=kiswa]').click()); await sleep(500); s = await S(); must(s.px === 'kiswa' && s.offer, 'no offer ' + JSON.stringify(s));
  must(await p.evaluate(() => { const a = document.querySelector('#pxAdB').getBoundingClientRect(), c = document.querySelector('#pvBar').getBoundingClientRect(); return a.bottom <= c.top && a.left >= 0 && a.right <= innerWidth; }), 'the two buttons touch');
  for (const v of ['mushaf', 'mp', 'adhkar', 'more']) { await p.evaluate(v => { location.hash = '#' + v; }, v); await sleep(300); must(!(await S()).offer, 'offered on ' + v); }
  await p.evaluate(() => { location.hash = '#profile'; }); await sleep(400); await p.evaluate(() => document.querySelector('#pxAdB').click());
  const u = await p.evaluate(() => __go[0]), n = (/^intent:\/\/ad\?k=rew&n=([a-z0-9]{6,32})&l=ar#/.exec(u) || [])[1]; must(n, 'address ' + u); must(!(await S()).day, 'opened before the ad was watched');
  await back('&adr=abcdef123'); s = await S(); must(!s.px && !s.day && s.locks === 18, 'opened with a wrong code');
  await p.goto(`${base}index.html?twa=1&ads=1&adr=${n}#profile`); await sleep(4500); s = await S(); must(s.px === 'kiswa' && s.day && s.locks === 17 && !s.offer, 'after the ad ' + JSON.stringify(s));
  must(!/adr=/.test(p.url()), 'the code stays in the address'); const day = s.day;
  await back('&adr=' + n); s = await S(); must(s.px === 'kiswa' && s.day === day, 'the same code worked twice');
  await p.evaluate(() => document.querySelector('.pxC[data-px=waha]').click()); await sleep(300); await p.evaluate(() => document.querySelector('#pvBar .pvNo').click()); await sleep(300); s = await S(); must(s.px === 'kiswa', 'the preview does not go back to the theme of the day ' + s.px);
  await p.evaluate(() => document.querySelector('#pxOff').click()); await back(''); s = await S(); must(!s.px, 'came back after the regular look was chosen');
  await p.evaluate(() => { document.querySelector('.pxC[data-px=kiswa]').click(); document.querySelector('#pvBar .pvOk').click(); }); await back(''); s = await S(); must(s.px === 'kiswa', 'cannot be put on again');
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('qa_pxDay')); d.u = Date.now() - 1; localStorage.setItem('qa_pxDay', JSON.stringify(d)); }); await back(''); s = await S(); must(!s.px && s.locks === 18, 'still open after the day');
  noErrs(errs); await ctx.close();
});

/* ---------------- admin / user switch ---------------- */
for (const lang of ['ar', 'en']) test(`admin: only the code opens the two buttons; admin opens everything, user locks premium again (${lang})`, async (b, base) => {
  const CODE = 'test-code-2345', H = require('crypto').pbkdf2Sync('testcode2345', 'quran-admin-v1', 200000, 32, 'sha256').toString('hex');
  const { ctx } = await L.phone(b, { lang }); await ctx.addInitScript(h => { window.__admh = h; }, H); const { p, errs } = await L.open(ctx, base, 'profile', 4000);
  const S = () => p.evaluate(() => ({ box: document.querySelectorAll('#admBox button').length, on: (document.querySelector('#admBox .on') || { dataset: {} }).dataset.adm || '', locks: document.querySelectorAll('.pxC .pxK').length, px: document.documentElement.dataset.px || '', own: pxOwn(), paid: pxPaid(), hash: location.hash }));
  let s = await S(); must(!s.box && !s.own && s.locks === 18, 'a normal user sees ' + JSON.stringify(s));
  for (let i = 0; i < 7; i++) await p.evaluate(() => document.querySelector('.pfcard h2').click());
  await p.fill('#admIn input', 'wrong'); await p.click('#admIn button'); await sleep(2500); s = await S(); must(!s.box && !s.own, 'a wrong code opened it');
  await p.fill('#admIn input', CODE.toUpperCase()); await p.click('#admIn button'); await sleep(6000); s = await S(); must(s.box === 2 && s.on === '1' && s.own && s.paid && !s.locks, 'after the code ' + JSON.stringify(s));
  const box = await p.evaluate(() => [...document.querySelectorAll('#admBox button')].map(x => { const r = x.getBoundingClientRect(); return [r.top, getComputedStyle(x).backgroundColor]; })); must(box[0][0] === box[1][0] && box[0][1] === 'rgb(245, 197, 24)' && box[1][1] === 'rgb(198, 40, 40)', 'buttons ' + JSON.stringify(box));
  if (lang === 'en') must(!/[\u0621-\u064a]/.test(await p.innerText('#admBox')), 'Arabic in the English box');
  await p.evaluate(() => { document.querySelector('.pxC[data-px=kiswa]').click(); document.querySelector('#pvBar .pvOk').click(); }); await sleep(500);
  await p.click('#admBox [data-adm="0"]'); await sleep(5000); s = await S(); must(s.box === 2 && s.on === '0' && !s.own && !s.paid && s.locks === 18 && !s.px, 'as a user ' + JSON.stringify(s));
  await p.click('#admBox [data-adm="1"]'); await sleep(5000); s = await S(); must(s.own && s.px === 'kiswa', 'admin again ' + JSON.stringify(s));
  noErrs(errs); await ctx.close();
});
test('admin: the link opens it and does not stay in the address, a wrong link does nothing, a backup never carries it', async (b, base) => {
  const H = require('crypto').pbkdf2Sync('testcode2345', 'quran-admin-v1', 200000, 32, 'sha256').toString('hex');
  const { ctx } = await L.phone(b); await ctx.addInitScript(h => { window.__admh = h; }, H); const { p, errs } = await L.open(ctx, base, 'admin=nope', 5000);
  const S = () => p.evaluate(() => ({ box: !!document.querySelector('#admBox'), own: pxOwn(), hash: location.hash }));
  let s = await S(); must(!s.box && !s.own && s.hash === '#profile', 'wrong link ' + JSON.stringify(s));
  await p.evaluate(() => { location.hash = 'admin=test-code-2345'; }); await sleep(7000); s = await S(); must(s.box && s.own && s.hash === '#profile', 'link ' + JSON.stringify(s));
  const d = await p.evaluate(async () => { let B = null; const o = URL.createObjectURL; URL.createObjectURL = x => { B = x; return o.call(URL, x); }; document.querySelector('#bkSave').click(); return Object.keys(JSON.parse(await B.text()).data); });
  must(d.length > 3 && !d.includes('qa_adm') && !d.includes('qa_pxOwn'), 'the backup carries it: ' + d.join());
  noErrs(errs); await ctx.close();
});

/* ---------------- memorization plan ---------------- */
test('plan: every ayah is given once and in order, the days are even, rest days stay empty, surah ends are kept', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'more', 4000);
  const r = await p.evaluate(() => { const H = __t.hf, n = new Date(), t = Math.floor(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / 864e5), out = [];
    const F = (k, d, off, x) => Object.assign({ k, s: 1, a: 1, b: 286, j: 29, f: 77, t: 113, r: 1, e: t + d - 1, off: off || [] }, x);
    [['juz 30', F('j', 90)], ['juz 1', F('j', 30, [5], { j: 0, r: 0 })], ['whole', F('q', 1095, [4, 5])], ['whole forward', F('q', 365, [], { r: 0 })], ['part', F('s', 10, [], { a: 5, b: 60 })], ['short', F('s', 30, [], { s: 111, a: 1, b: 4 })], ['one day', F('s', 1, [], { s: 66, a: 1, b: 30 })], ['surahs', F('r', 60, [0], { f: 48, t: 57, r: 0 })]].forEach(([name, f]) => {
      const P = H.make(f), o = H.ord(P), N = H.next(P, t, 0, 9999); let pos = 0, bad = '';
      N.forEach(([d, a, z]) => { if (a !== pos || z <= a) bad = 'gap at ' + d; pos = z; if (P.off.includes((d + 4) % 7) || d > P.e) bad = 'work on a rest day or after the end'; });
      if (pos !== o.length) bad = 'left ' + (o.length - pos); if (new Set(o).size !== o.length) bad = 'an ayah twice';
      const w = N.map(([, a, z]) => o.slice(a, z).reduce((x, g) => x + __t.ws.text(g).split(' ').length, 0)), avg = w.reduce((x, y) => x + y, 0) / w.length;
      N.forEach(([, a, z], i) => { if (z - a > 1 && w[i] > avg * 2.2) bad = 'a day of ' + w[i] + ' words, average ' + avg.toFixed(0); });
      if (bad) out.push(name + ': ' + bad); }); return out; });
  must(!r.length, r.join(' | '));
  must((await p.evaluate(() => { const o = __t.hf.ord(__t.hf.make({ k: 'j', j: 29, r: 1, e: 1, off: [] })); return [o[0], o[5], o[6], o.length]; })).join() === '6230,6235,6225,564', 'juz 30 does not start from An-Nas');
  noErrs(errs); await ctx.close();
});
test('plan: today’s part, the test, a missed day, rest day, reviews, weak places, undo, late date', async (b, base) => {
  const { ctx } = await L.phone(b); await ctx.addInitScript(() => localStorage.setItem('qa_pxOwn', '1'));
  const { p, errs } = await L.open(ctx, base, 'plan', 4500); const S = () => p.evaluate(() => JSON.parse(localStorage.qa_hfP || 'null')), tap = async s => { await p.click(s); await sleep(250); };
  const back = async n => { await p.evaluate(n => { const s = JSON.parse(localStorage.qa_hfP); s.s -= n; s.e -= n; if (s.D) s.D.d -= n; const l = {}; for (const k in s.log) l[k - n] = s.log[k]; s.log = l; localStorage.qa_hfP = JSON.stringify(s);
    const h = JSON.parse(localStorage.qa_hifz || '{}'); for (const g in h) h[g][1] -= n; localStorage.qa_hifz = JSON.stringify(h); const m = JSON.parse(localStorage.qa_hfM || '{}'); for (const g in m) { m[g].t -= n; if (m[g].l) m[g].l -= n; } localStorage.qa_hfM = JSON.stringify(m); }, n); await p.reload(); await sleep(4000); };
  await p.selectOption('#hfK', 's'); await p.selectOption('#hfS', '66'); await tap('[data-hfd="14"]'); must(await p.evaluate(() => document.querySelector('[data-hfd="14"]').classList.contains('on')), 'time not chosen');
  await tap('#hfGo'); must(!await S(), 'saved before Apply'); await tap('[data-hf=use]'); let s = await S(); must(s && s.pos === 0 && s.D.a === 0 && s.D.b > 0 && s.L.length === 1, 'started ' + JSON.stringify(s)); const g0 = s.L[0][0], n1 = s.D.b;
  // the test: first ayah missed, so the part is not finished
  await tap('[data-hf=test]'); must(await p.isVisible('#v-hifz #hzShow'), 'the test did not open');
  for (let i = 0; i < n1; i++) { await tap('#hzShow'); await tap(i ? '#hzY' : '#hzN'); } must(/مرة أخرى/.test(await p.textContent('#hzOut')), 'no word to test again'); await tap('#hzEnd'); await sleep(300);
  must(await p.isVisible('#hfDay'), 'Back does not return to the plan'); s = await S(); must(s.pos === 0 && !s.D.ok, 'finished in spite of a mistake');
  must((await p.textContent('#hfWeak')).includes('الملك') && await p.evaluate(g => __t.hf.m[g].n === 1, g0), 'the mistake is not in the weak places');
  await tap('[data-hf=test]'); for (let i = 0; i < n1; i++) { await tap('#hzShow'); await tap('#hzY'); } must(/أتممت ورد اليوم/.test(await p.textContent('#hzOut')), 'no word that the part is done'); await p.goBack(); await sleep(400);
  s = await S(); must(s.pos === n1 && s.D.ok && Object.values(s.log).join() === String(n1), 'part done ' + JSON.stringify(s));
  await tap('[data-hf=undo]'); s = await S(); must(s.pos === 0 && !Object.keys(s.log).length, 'undo'); await tap('[data-hf=done]'); s = await S(); must(s.pos === n1, 'done by hand');
  // two days without opening the app: the rest is divided again, nothing is lost, the reviews are due
  await back(3); await p.evaluate(() => { location.hash = '#more'; }); await sleep(400); must(await p.isVisible('#tdCard .hfT'), 'not on the home screen'); await p.evaluate(() => { location.hash = '#plan'; }); await sleep(400);
  s = await S(); must(s.D.a === n1 && s.D.b > n1 && !s.D.ok, 'part after a gap ' + JSON.stringify(s)); must(/فاتك يومان/.test(await p.textContent('#hfDay')), 'missed days: ' + await p.textContent('#hfDay')); must(await p.isVisible('[data-hf=rev]'), 'no review');
  await tap('[data-hf=rev]'); await tap('#hzShow'); await tap('#hzN'); await p.goBack(); await sleep(400); must(await p.isVisible('#hfDay'), 'leaving a test half way'); s = await S(); must(s.pos === n1 && !s.D.ok, 'a review must not finish the part');
  // rest day, and taking a part on it
  await p.evaluate(() => { const s = JSON.parse(localStorage.qa_hfP); s.off = [new Date().getDay()]; s.D = null; localStorage.qa_hfP = JSON.stringify(s); }); await p.reload(); await sleep(4000); must(!await p.$('#hfDay') && await p.isVisible('[data-hf=more]'), 'rest day'); await tap('[data-hf=more]'); must(await p.isVisible('#hfDay [data-hf=done]'), 'part on a rest day');
  // the date passes, then more time
  await back(30); must(await p.isVisible('[data-hfx="7"]'), 'no offer of more time'); await tap('[data-hfx="7"]'); s = await S(); must(s.pos === n1 && await p.evaluate(() => __t.hf.next(__t.hf.p, 0, 0, 1).length === 1), 'more time ' + JSON.stringify(s));
  // the end
  await p.evaluate(() => { const s = JSON.parse(localStorage.qa_hfP); s.pos = 30; s.D = null; localStorage.qa_hfP = JSON.stringify(s); }); await p.reload(); await sleep(4000); must(/أتممت خطتك/.test(await p.textContent('#hfOut')), 'no end');
  noErrs(errs); await ctx.close();
});
test('plan: listening goes three rounds over the part, surah after surah, then stops', async (b, base) => {
  const { ctx } = await L.phone(b); await ctx.addInitScript(() => localStorage.setItem('qa_pxOwn', '1')); const { p, errs } = await L.open(ctx, base, 'plan', 4500);
  await p.selectOption('#hfK', 'r'); await p.selectOption('#hfF', '112'); await p.click('[data-hfd="7"]'); await p.evaluate(() => { const e = document.querySelector('#hfE'); e.value = e.min; e.dispatchEvent(new Event('change', { bubbles: true })); }); await p.click('#hfGo'); await sleep(200); await p.click('[data-hf=use]'); await sleep(300);
  // An-Nas (6230..6235) then Al-Falaq (6225..6229); the short sound ends by itself between the steps, so the ends are fired by hand
  await p.evaluate(() => { HTMLMediaElement.prototype.play = function () { return Promise.resolve(); }; }); await p.click('[data-hf=play]'); await sleep(400);
  const seq = await p.evaluate(() => { const o = [__t.hf.g]; for (let i = 0; i < 60 && __t.hf.on; i++) { __t.hf.ended(); if (__t.hf.on && o[o.length - 1] !== __t.hf.g) o.push(__t.hf.g); } return o; });
  const one = [6230, 6231, 6232, 6233, 6234, 6235, 6225, 6226, 6227, 6228, 6229]; must(seq.join() === [...one, ...one, ...one].join(), 'order ' + seq.join()); noErrs(errs); await ctx.close();
});
test('plan: locked, it can only be previewed; nothing is saved; English has no Arabic labels; narrow phones', async (b, base) => {
  for (const lang of ['ar', 'en']) { const { ctx } = await L.phone(b, { size: [lang === 'en' ? 320 : 390, 780], ...(lang === 'en' ? { lang } : {}) }); const { p, errs } = await L.open(ctx, base, 'plan', 5000);
    const fit = async w => { const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); must(x <= 1, lang + ' ' + w + ': wider than the screen by ' + x);
      if (lang === 'en') { const ar = await p.evaluate(() => { const o = document.querySelector('#v-plan').cloneNode(true); o.querySelectorAll('[data-noi18n]').forEach(e => e.remove()); return (o.textContent.match(/[ء-ي]+/g) || []).join(' '); }); must(!ar, w + ', Arabic left in English: ' + ar); } };
    must(await p.isVisible('#hfLock'), 'no word that it is locked'); for (const k of ['s', 'r', 'q', 'j']) { await p.selectOption('#hfK', k); await sleep(250); await fit('choice ' + k); }
    await p.click('#hfGo'); await sleep(400); await fit('preview'); must(await p.isVisible('#hfDay') && await p.isVisible('#hfLock'), 'no preview');
    for (const k of ['done', 'test', 'use']) { await p.click(`[data-hf=${k}]`); await sleep(250); must(await p.isVisible('#hfDay [data-hf=done]') && !await p.$('#v-hifz.on'), k + ' works while locked'); }
    must(await p.evaluate(() => !localStorage.qa_hfP && !localStorage.qa_hifz), 'something was saved'); await p.evaluate(() => { location.hash = '#more'; }); await sleep(300); must(!await p.$('.hfT'), 'a preview shows on the home screen');
    await p.evaluate(() => { location.hash = '#plan'; }); await sleep(300); await p.click('[data-hf=out]'); await sleep(300); must(await p.isVisible('#hfGo'), 'the preview does not close');
    await p.evaluate(() => localStorage.setItem('qa_hfP', '{"L":[[0,6]]}')); await p.reload(); await sleep(4000); must(await p.isVisible('#hfGo'), 'a saved plan opens while locked'); noErrs(errs); await ctx.close(); }
});

/* ---------------- certificates ---------------- */
const ctOpen = async (b, base, init, opts, hash) => { const { ctx } = await L.phone(b, opts || {}); await ctx.addInitScript(o => { if (sessionStorage.getItem('__ct')) return; sessionStorage.setItem('__ct', '1'); Object.keys(o).forEach(k => localStorage.setItem('qa_' + k, JSON.stringify(o[k]))); }, init);
  await ctx.addInitScript(() => { window.__sent = []; navigator.canShare = () => true; navigator.share = async d => { window.__sent.push([d.files && d.files[0].name, d.files && d.files[0].type, d.files && d.files[0].size, d.text]); }; });
  return { ctx, ...(await L.open(ctx, base, hash, 4500)) }; };
const today = () => { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' })); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); };
test('certificates: finishing a khatma gives one, unticking a day takes it back; locked it is only a preview, open it is sent with the name', async (b, base) => {
  const t = today(), kh = { days: 2, start: t - 1, done: [0], time: '20:00' }, prof = { full: 'مريم أحمد' };
  for (const own of [0, 1]) { const { ctx, p, errs } = await ctOpen(b, base, { khatma: kh, prof, ...(own ? { pxOwn: 1 } : {}) }, {}, 'khatma');
    must(!await p.$('#khOut .ctGo'), 'a certificate before the end'); await p.click('#khDone'); await sleep(600);
    must(await p.evaluate(() => location.hash === '#khatm' && !!document.querySelector('#kmOut .ctGo')), 'no certificate on the khatm page');
    const ids = () => p.evaluate(() => Object.keys(__t.ct.d)); const [id] = await ids(); must((await ids()).length === 1 && (await p.evaluate(i => __t.ct.d[i].d, id)) === t, 'record');
    await p.evaluate(() => document.querySelector('#kmOut .ctGo').click()); await p.waitForSelector('.ctV'); must(await p.inputValue('#ctNm') === 'مريم أحمد', 'name not taken from the Profile');
    const w = await p.evaluate(async () => { const i = document.querySelector('.ctV'); await i.decode(); return i.naturalWidth; }); must(own ? w === 1654 : w < 1100, 'picture width ' + w);
    must(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'wider than the phone');
    await p.click('#ctShare'); await sleep(300); const sent = await p.evaluate(() => window.__sent);
    if (!own) must(!sent.length && /مقفلة/.test(await p.textContent('#toast')), 'sent while locked');
    else must(sent.length === 1 && sent[0][1] === 'image/jpeg' && sent[0][2] > 1e5 && sent[0][3].includes('مريم أحمد'), 'not sent: ' + JSON.stringify(sent));
    if (own) { const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#ctKeep')]); must(dl.suggestedFilename() === 'certificate-khatma.jpg', 'saved as ' + dl.suggestedFilename()); }
    await p.reload(); await p.waitForTimeout(3500); must((await ids()).join() === id, 'not kept after reopening');
    await p.evaluate(() => { location.hash = '#khatma'; }); await sleep(400); await p.evaluate(() => document.querySelector('[data-kd="1"]').click()); must(!(await ids()).length, 'kept after unticking'); noErrs(errs); await ctx.close(); }
});
test('certificates: a surah is earned by one perfect hidden test or by all its verses being firm, not with a hint or a mistake', async (b, base) => {
  const n = 6221; // Al-Ikhlas, 4 verses
  const { ctx, p, errs } = await ctOpen(b, base, {}, {}, 'certs'); const tap = s => p.evaluate(s => document.querySelector(s).click(), s), has = () => p.evaluate(() => !!__t.ct.d.s111);
  const run = async (hint, bad) => { await p.evaluate(() => { location.hash = '#certs'; }); await sleep(400); await p.selectOption('#ctSu', '111'); await tap('#ctTest'); await sleep(400);
    for (let i = 0; i < 4; i++) { if (hint && !i) await tap('#hzH'); await tap('#hzShow'); await tap(bad && !i ? '#hzN' : '#hzY'); } await sleep(100); };
  await run(1, 0); must(!await has(), 'given with a hint'); await tap('#hzEnd'); await sleep(300); await run(0, 1); must(!await has(), 'given with a mistake'); await tap('#hzEnd'); await sleep(300);
  await run(0, 0); must(await has() && /الإخلاص/.test(await p.textContent('#hzOut .ctGo')), 'not given after a perfect test'); noErrs(errs); await ctx.close();
  const hz = {}; for (let g = n; g < n + 4; g++) hz[g] = [4, 0]; for (let g = 0; g < 5; g++) hz[g] = [4, 0];
  const o = await ctOpen(b, base, { hifz: hz, kmC_kh100: 1 }, { lang: 'en', size: [320, 640] }, 'certs'); const d = await o.p.evaluate(() => __t.ct.d);
  must(d.s111 && !d.s0 && d.okh100 && d.okh100.d === 0, 'firm surah or old khatma: ' + JSON.stringify(d)); must(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'wider than a small phone');
  must(!/[\u0621-\u064A]/.test(await o.p.evaluate(() => document.querySelector('#v-certs').textContent)), 'Arabic left in English');
  await o.p.click('[data-ct="s111"]'); await o.p.waitForSelector('.ctV'); await o.p.click('#ctDel'); await o.p.click('#ctDel'); await sleep(400); must(!await o.p.$('[data-ct="s111"]') && await o.p.$('[data-ct="okh100"]'), 'not removed'); noErrs(o.errs); await o.ctx.close();
});

/* ---------------- usage numbers ---------------- */
test('usage: the server adds up names only, reads need the key, junk and other sites are refused', async () => {
  const { DatabaseSync } = require('node:sqlite'), W = await import(require('url').pathToFileURL(path.join(L.ROOT, 'relay/src/index.js')).href), db = new DatabaseSync(':memory:');
  const sql = { exec: (q, ...a) => { const r = db.prepare(q).all(...a); return { toArray: () => r }; } }, o = new W.Usage({ storage: { sql } });
  const env = { USAGE: { idFromName: x => x, get: () => ({ fetch: (u, i) => o.fetch(new Request(u, i)) }) } }, app = 'https://walid2666.github.io', today = new Date().toISOString().slice(0, 10);
  const post = async (b, origin = app) => { const r = await W.default.fetch(new Request('https://x/use', { method: 'POST', headers: { origin }, body: typeof b === 'string' ? b : JSON.stringify(b) }), env); return [r.status, await r.json()]; };
  const rows = () => Object.fromEntries(db.prepare('SELECT d, k, n FROM c').all().map(r => [r.d + ' ' + r.k, r.n]));
  must((await post({ d: today, k: ['day', 'v-radio', 'day'] }))[1].got === 2, 'not counted'); await post({ d: today, k: ['day', 'name:Ali', 5, "v-x'; DROP TABLE c"] });
  must(JSON.stringify(rows()) === JSON.stringify({ [today + ' day']: 2, [today + ' v-radio']: 1 }), JSON.stringify(rows()));
  must((await post({ d: today, k: ['day'] }, 'https://other.example'))[0] === 403, 'another site was counted'); must((await post('{'))[0] === 400, 'broken body');
  must((await post({ d: '2020-01-01', k: ['day'] }))[1].got === 0 && (await post({ d: '2999-01-01', k: ['day'] }))[1].got === 0, 'a wrong day was counted');
  for (let i = 0; i < 5; i++) await post({ d: today, k: Array.from({ length: 80 }, (_, j) => 'v-j' + (i * 80 + j)) }); must(Object.keys(rows()).length === 200, 'names are not limited');
  for (const h of [{}, { authorization: 'Bearer x' }]) must((await W.default.fetch(new Request('https://x/use', { headers: h }), env)).status === 403, 'read without the key');
  must(!/console\.|cf-connecting-ip|user-agent/i.test(fs.readFileSync(path.join(L.ROOT, 'relay/src/index.js'), 'utf8')), 'the server looks at who is asking');
});
test('usage: once a day per phone, nothing that identifies anyone, waits without internet, can be switched off', async (b, base) => {
  for (const w of ['أعداد الاستخدام', 'Usage numbers', 'Cloudflare']) must(fs.readFileSync(path.join(L.ROOT, 'privacy.html'), 'utf8').includes(w), 'privacy.html lacks ' + w);
  const { ctx } = await L.phone(b); let up = false; const got = [];
  await ctx.addInitScript(() => { window.__use = 'https://use.example/use'; });
  await ctx.route('https://use.example/**', r => { if (!up) return r.abort(); const q = r.request(), o = JSON.parse(q.postData()); must(Object.keys(o).join() === 'd,k', 'more was sent: ' + q.postData()); got.push(...o.k.map(k => o.d + ' ' + k));
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ got: o.k.length }) }); });
  const p = await ctx.newPage(), errs = L.watch(p), go = async h => { await p.evaluate(h => { location.hash = '#' + h; }, h); await sleep(300); };
  await p.goto(base + 'index.html?twa=1#more'); await sleep(5000); await go('radio'); await go('adhkar'); await go('radio'); await sleep(3500);
  must(!got.length && await p.evaluate(() => JSON.parse(localStorage.qa_use).q.length) === 9, 'not kept while the server is away');
  up = true; await p.reload(); await sleep(8000); const day = await p.evaluate(() => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); });
  const want = ['app', 'day', 'mo', 'new', 'newapp', 'v-adhkar', 'v-radio', 'wk', 'wkapp'].map(k => day + ' ' + k);
  must(JSON.stringify(got.slice().sort().filter(x => x !== day + ' v-more')) === JSON.stringify(want), 'sent ' + got.join()); must(!await p.evaluate(() => JSON.parse(localStorage.qa_use).q.length), 'left on the phone after sending');
  await p.reload(); await sleep(7000); must(got.length === want.length, 'counted twice: ' + got.slice(want.length));
  await go('credits'); must(await p.isChecked('#usSw'), 'the switch is off at first'); await p.click('#usSw'); await go('hadith'); await go('credits'); await sleep(4000);
  must(!await p.isChecked('#usSw') && !got.some(x => /hadith/.test(x)), 'counted while switched off'); noErrs(errs); await ctx.close();
  const o = await L.phone(b, { lang: 'en' }), e = await L.open(o.ctx, base, 'credits', 4000); must(!/[\u0600-\u06FF]/.test(await e.p.textContent('#credPriv')), 'Arabic left in English');
  must(await e.p.evaluate(() => localStorage.getItem('qa_use')) === null, 'counting outside the live address'); await o.ctx.close();
});

test('qa: with large text the app name stays clear of the buttons, and long messages keep a readable shape', async (b, base) => {
  for (const [lang, w] of [['ar', 360], ['ar', 412], ['en', 360], ['en', 412]]) for (const uz of ['1.2', '1big']) {
    const { ctx } = await L.phone(b, { lang: lang === 'en' ? 'en' : undefined, size: [w, 760] });
    await ctx.addInitScript(u => localStorage.setItem('qa_uz', u), uz === '1.2' ? '1.2' : '1');
    const { p } = await L.open(ctx, base, 'hijri', 2500), at = `${lang} ${w} ${uz}: `;
    if (uz === '1big') await p.evaluate(() => [...document.querySelectorAll('.top button')].find(x => /خط كبير|Big text/.test(x.textContent)).click());
    await sleep(700);
    const r = await p.evaluate(() => {
      const B = document.querySelector('.brand'), n = [...B.childNodes].find(x => x.nodeType === 3 && x.data.trim()), g = document.createRange(); g.selectNodeContents(n);
      const a = g.getBoundingClientRect(), hit = [...document.querySelectorAll('.top button,.top a')].some(e => { const c = e.getBoundingClientRect(); return c.width && c.left < a.right - 1 && c.right > a.left + 1; });
      const t = document.querySelector('.toast'), c = t.getBoundingClientRect(); return { hit, on: t.classList.contains('on'), rad: parseFloat(getComputedStyle(t).borderTopLeftRadius), w: c.width, h: c.height, l: c.left, r: innerWidth - c.right };
    });
    must(!r.hit, at + 'the app name is under a button');
    if (uz === '1big') must(r.on && r.rad < 40 && r.w > r.h * 1.8 && r.l >= 0 && r.r >= 0, at + 'message shape ' + JSON.stringify(r));
    await ctx.close();
  }
});

test('qa: tafsir comes back after the internet returns', async (b, base) => {
  const { ctx } = await L.phone(b); let down = true; await ctx.route(/data\/t\//, r => down ? r.abort() : r.fallback());
  const { p } = await L.open(ctx, base, 'tafsir', 2500); must(/تعذّر/.test(await p.innerText('#tOut')), 'the test did not cut the internet');
  down = false; await p.evaluate(() => { location.hash = '#more'; }); await sleep(300); await p.evaluate(() => { location.hash = '#tafsir'; });
  await sleep(1500); const t = await p.innerText('#tOut'); must(!/تعذّر/.test(t) && t.length > 400, 'still the error'); await ctx.close();
});

test('qa: English surah names are not translated as words, search finds them, and no Arabic is left', async (b, base) => {
  const { ctx } = await L.phone(b, { lang: 'en' }); await ctx.addInitScript(() => localStorage.setItem('qa_notes', JSON.stringify([{ day: 20800, g: 5, t: 'خاطرتي أنا' }])));
  const { p, errs } = await L.open(ctx, base, 'mushaf', 2500), txt = () => p.evaluate(() => document.querySelector('.view.on').innerText), find = async q => { await p.fill('#sFilter', q); await sleep(500); return txt(); };
  let t = await txt(); must(/Al-Fajr/.test(t) && /Ash-Sharh/.test(t) && /Al-Asr/.test(t) && !/\n(Fajr|Explanation|Asr|The Romans)\n/.test(t), 'a surah name was translated');
  for (const [q, n] of [['fajr', 'Al-Fajr'], ['الفجر', 'Al-Fajr'], ['rahman', 'Ar-Rahman']]) must((await find(q)).includes(n), 'not found: ' + q);
  must(!/Al-Fajr/.test(await find('rahman')), 'search shows every surah');
  const tr = s => p.evaluate(s => window.__t.trS(s), s);
  for (const [a, e] of [['من أول سورة البقرة', 'From the start of Surah Al-Baqarah'], ['→ الفهرس', '← Index'], ['١ آية', '1 verse'], ['سورة الفجر · آية ١', 'Surah Al-Fajr · Verse 1']]) must(await tr(a) === e, a + ' => ' + await tr(a));
  await p.evaluate(() => { location.hash = '#tadabbur'; }); await sleep(2000); t = await txt(); must(/خاطرتي أنا/.test(t) && !/افتح الآية|احذف/.test(t), 'notebook buttons are Arabic, or the note was changed');
  noErrs(errs); await ctx.close();
});

test('qa: English player labels, arrows, reciter name and tour step 2, in both languages', async (b, base) => {
  for (const lang of ['en', 'ar']) {
    const { ctx } = await L.phone(b, { lang }), en = lang === 'en';
    const { p, errs } = await L.open(ctx, base, 'mushaf', 3500);
    const lab = await p.evaluate(() => ['pPrev', 'pNext', 'pStop', 'pMore'].map(i => document.getElementById(i).dataset.l).join());
    must(lab === (en ? 'Previous,Next,Stop,More' : 'السابقة,التالية,إيقاف,المزيد'), 'player labels: ' + lab);
    await p.evaluate(() => document.querySelector('#v-mushaf [data-s="1"]').click()); await sleep(1500);
    const a = await p.evaluate(() => ['#rPrev', '#rNext'].map(s => document.querySelector(s).textContent.trim()));
    must(en ? /^←/.test(a[0]) && /→$/.test(a[1]) : /^→/.test(a[0]) && /←$/.test(a[1]), 'reader arrows: ' + a);
    const cut = await p.evaluate(() => { const W = document.querySelector('#reader .rsw'); if (!W) return null; const B = W.querySelector('b'); return [B.textContent, B.offsetHeight <= W.offsetHeight && B.scrollWidth <= B.clientWidth]; });
    must(en ? cut && cut[1] && /Husary/.test(cut[0]) : !cut, 'reciter name: ' + cut);
    await p.evaluate(() => { location.hash = '#mp/50'; }); await sleep(2000);
    const m = await p.evaluate(() => ['#mpPv', '#mpN'].map(s => { const e = document.querySelector(s); return [e.textContent, e.getBoundingClientRect().left]; }));
    must(en ? m[0][0] === '← Previous' && m[1][0] === 'Next →' && m[0][1] < m[1][1] : m[0][0] === '→ السابقة' && m[0][1] > m[1][1], 'page arrows: ' + m);
    await p.evaluate(() => { location.hash = '#help'; }); await sleep(500); await p.evaluate(() => document.querySelector('#hTour').click()); await sleep(1500);
    await p.evaluate(() => document.querySelector('#tNext').click()); await sleep(800);
    must(await p.evaluate(() => { const r = document.querySelector('#idxMode').getBoundingClientRect(), h = document.querySelector('header').getBoundingClientRect().bottom, c = document.querySelector('#tourC').getBoundingClientRect(); return r.top >= h - 2 && r.bottom < c.top; }), 'the buttons named in tour step 2 are not in view');
    noErrs(errs, lang); await ctx.close();
  }
});

test('qa: first GPS fix in Saudi Arabia uses Umm al-Qura, and a method picked by hand stays', async (b, base) => {
  const { ctx } = await L.phone(b, { tz: 'Asia/Riyadh' }); await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation({ latitude: 24.7136, longitude: 46.6753 });
  const { p } = await L.open(ctx, base, 'prayer', 2000), gps = async () => { await p.evaluate(() => [...document.querySelectorAll('.view.on button')].find(x => /موقعي/.test(x.textContent)).click()); await sleep(1200); return p.evaluate(() => JSON.parse(localStorage.qa_pray).meth); };
  must(await gps() === 'umm', 'method in Riyadh'); await p.evaluate(() => { PRX.PR.meth = 'mwl'; PRX.PR.loc = null; location.hash = '#more'; }); await sleep(300); await p.evaluate(() => { location.hash = '#prayer'; }); await sleep(800); must(await gps() === 'mwl', 'the chosen method was changed'); await ctx.close();
});

test('qa: Android setup screen stays alive while the phone asks for permissions', async () => {
  const m = fs.readFileSync(path.join(__dirname, '../android/app/src/main/AndroidManifest.xml'), 'utf8'), a = (m.match(/<activity[^>]*SyncActivity[^>]*>/) || [''])[0];
  must(a && !/noHistory/.test(a), 'with noHistory the answer never arrives, so exact alarms are never asked for');
});

test('smooth: long lists skip the rows outside the screen, then finish them while idle; no row is lost', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'more', 2500);
  for (const [h, sel, n] of [['mushaf', '#idx .sitem', 114], ['hadith', '.view.on .hrow', 100], ['radio', '#rdL .rdR', 100]]) {
    await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForFunction(([s, n]) => document.querySelectorAll(s).length >= n, [sel, n], { timeout: 15e3, polling: 30 });
    must(await p.evaluate(s => { const L = [...document.querySelectorAll(s + ':not(.cvw)')]; return L.length > 20 && getComputedStyle(L[L.length - 1]).contentVisibility === 'auto'; }, sel), h + ': every row is laid out at once');
    await p.waitForFunction(s => !document.querySelector(s + ':not(.cvw)'), sel, { timeout: 30e3 });
    must(await p.evaluate(s => { const L = [...document.querySelectorAll(s)], e = L[L.length - 1]; e.scrollIntoView(); return e.offsetHeight > 40 && e.innerText.trim().length > 2; }, sel), h + ': the last row is empty');
  }
  noErrs(errs); await ctx.close();
});

test('smooth: opening a surah goes straight to the printed page, and shows the plain text when the page cannot come', async (b, base) => {
  const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'mushaf', 2500);
  await p.evaluate(() => { window.__seen = []; new MutationObserver(() => { const P = document.querySelector('#rPage'); __seen.push(P.querySelector('.mpl') ? 'page' : P.querySelector('.ay') ? 'text' : ''); }).observe(document.querySelector('#rPage'), { childList: true }); });
  await p.tap('.sitem[data-s="2"]'); await p.waitForSelector('#rPage .mpl'); await sleep(700);
  const seen = await p.evaluate(() => __seen); must(!seen.includes('text') && seen.includes('page'), 'another script flashed first: ' + seen);
  await p.route(/fonts\/qpc2|data\/mq/, r => r.abort()); await p.evaluate(() => { __t.openPage(399, null, 'none'); }); await sleep(1500);
  must(await p.evaluate(() => { const P = document.querySelector('#rPage'); return P.querySelectorAll('.ay').length > 3 && !P.querySelector('.mpl') && P.innerText.length > 300; }), 'no text without the page');
  must(errs.every(e => /net::|Failed/.test(e)), errs.join(' | ')); await ctx.close();
});

/* ---------------- no page zoom, no browser menu on a long press ---------------- */
const fingers = async (cdp, p, x, y) => { const at = d => [{ x: x - d, y: y - d, id: 1 }, { x: x + d, y: y + d, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(20) });
  for (let d = 30; d <= 120; d += 10) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(d) }); await sleep(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(300); return p.evaluate(() => visualViewport.scale); };
// The test browser never opens a menu on a long press, so the event a phone sends is sent by hand. true: the browser's menu would show; pick: a long press could select the text.
const menu = (p, sel, pointerType) => p.evaluate(([s, pointerType]) => { const e = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); if (!e) return 'missing ' + s;
  return { menu: e.dispatchEvent(new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerType })), pick: getComputedStyle(e).userSelect !== 'none' }; }, [sel, pointerType || 'touch']);
test('fingers: the page never zooms, and a long press shows no browser menu and selects no word', async (b, base) => {
  await Promise.all([['more', 0], ['hadith', 0], ['azkar', 0], ['mp/293', 0], ['mushaf', 1]].map(async ([v, rd]) => { const { ctx } = await L.phone(b), { p } = await L.open(ctx, base, v, 4500), cdp = await ctx.newCDPSession(p);
    if (rd) { await p.evaluate(() => __t.openPage(292)); await sleep(2500); }
    const z = await fingers(cdp, p, 195, 450); must(z === 1, `${v}: zoomed to ${z}`); await ctx.close(); }));
  const { ctx } = await L.phone(b), { p, errs } = await L.open(ctx, base, '', 4500);
  const is = async (sel, want, type) => { const r = await menu(p, sel, type); must(r.menu === want && (type || r.pick === want), sel + ': ' + JSON.stringify(r)); };
  await is('.view.on a[href]', false); await is('header .brand', false); await is('header .brand', true, 'mouse');
  for (const v of ['hadith', 'azkar', 'tafsir', 'names']) { await p.evaluate(v => { location.hash = '#' + v; }, v); await sleep(1200); await is('.view.on p', false); }
  await p.evaluate(() => { location.hash = '#hadith'; }); await sleep(1200); await is('.view.on .hq', true);
  await p.evaluate(() => { document.querySelector('#dlg').classList.add('on'); document.querySelector('#dlgBody').innerHTML = '<img src="icon-192.png">'; }); must((await menu(p, '#dlgBody img')).menu, 'a picture made to be saved lost its menu');
  noErrs(errs); await ctx.close();
});
// The margins grow with large text, so the check is how much of its own width a line fills (it was about a sixth less).
test('mushaf: with large text the printed page still fills its width', async (b, base) => {
  await Promise.all([292, 0].map(async pg => { const { ctx } = await L.phone(b); const { p, errs } = await L.open(ctx, base, 'mushaf', 4500);
    await p.evaluate(n => __t.openPage(n), pg); await sleep(2500);
    const m = () => p.evaluate(() => { const l = [...document.querySelectorAll('#rPage .mpl')]; return { fill: Math.max(...l.map(x => [...x.children].reduce((a, c) => a + c.getBoundingClientRect().width, 0) / x.getBoundingClientRect().width)), over: l.filter(x => x.scrollWidth > x.clientWidth + 1).length, wide: document.documentElement.scrollWidth - innerWidth }; });
    const a = await m(); await p.evaluate(() => { document.querySelector('#bigBtn').click(); dispatchEvent(new Event('resize')); }); await sleep(1000); const z = await m();
    must(z.fill > a.fill * .94 && !z.over && z.wide < 2, `page ${pg + 1}: ${JSON.stringify(a)} then ${JSON.stringify(z)}`); if (process.env.SHOW) console.log(pg, a.fill, z.fill); noErrs(errs); await ctx.close(); }));
});

test('copy: tafsir, adhkar, duas and stories have a copy button that gives the text alone, and copying a dhikr does not count it', async (b, base) => {
  await Promise.all(['ar', 'en'].map(async lang => { const { ctx } = await L.phone(b, { lang });
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { window.__c = t; } } })); const { p, errs } = await L.open(ctx, base, 'more', 4500);
    const word = lang === 'en' ? 'Copy' : 'نسخ';
    for (const [v, open] of [['tafsir'], ['adhkar'], ['duas/arafa'], ['khatm'], ['ruqya'], ['hajj', '.hjtabs .chip:last-child'], ['janaza/2'], ['prophets'], ['kids/q/1'], ['sira'], ['signs', '[data-sg]']]) {
      await p.evaluate(v => { location.hash = '#' + v; }, v); await sleep(1300); if (open) { await p.evaluate(q => document.querySelector(q).click(), open); await sleep(600); }
      const r = await p.evaluate(async () => { const B = [...document.querySelectorAll('.view.on [data-cpx]')].filter(x => x.getClientRects().length); if (!B[0]) return null; window.__c = ''; const n = localStorage.length, l = B[0].textContent; B[0].click(); await new Promise(r => setTimeout(r, 100)); return { t: __c, l, counted: localStorage.length - n, wide: document.documentElement.scrollWidth - innerWidth }; });
      must(r, `${lang} ${v}: no copy button`); must(r.t.length > 30 && !/📋|▶|🔊|undefined/.test(r.t) && r.l.includes(word) && !r.counted && r.wide < 2, `${lang} ${v}: ${JSON.stringify(r).slice(0, 300)}`); }
    await p.evaluate(() => { location.hash = '#mushaf'; }); await sleep(500); await p.evaluate(() => { __t.openPage(1); }); await sleep(2000);
    await p.evaluate(() => document.querySelector('#rPage .ay').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))); await sleep(1300);
    const t = await p.evaluate(() => { document.querySelector('#aCopyT').click(); return __c; }); must(t.startsWith('الٓمٓ ﴿') && t.length > 80, lang + ' tafsir window: ' + t.slice(0, 200));
    noErrs(errs, lang); await ctx.close(); }));
});

/* ---------------- duas by occasion ---------------- */
test('duas: every hadith text is in the book it names, word for word, and every chapter of the adhkar is in a section', () => {
  const J = f => JSON.parse(fs.readFileSync(path.join(L.ROOT, 'data', f), 'utf8')), bad = [], num = s => +s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  const N = t => t.replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/[^\u0621-\u064a]+/g, ' ').trim();
  const book = {}, load = b => book[b] || (book[b] = fs.readdirSync(path.join(L.ROOT, 'data/k', b)).flatMap(f => J('k/' + b + '/' + f)).map(x => [x[0], ' ' + N(x[1]) + ' ']));
  const B = { البخاري: 'bukhari', مسلم: 'muslim', 'أبو داود': 'abudawud', الترمذي: 'tirmidhi', النسائي: 'nasai', 'ابن ماجه': 'ibnmajah' };
  const G = J('x/adiya.json').g, AZ = J('x/azkar.json').c, seen = new Set(); let checked = 0;
  for (const g of G) { if (!g.t || !g.x || !g.d || !g.y || (g.n && !g.o)) bad.push(g.k + ': a name or note is missing');
    for (const x of g.L) {
      if (x.q && !(x.q[0] >= 0 && x.q[1] >= x.q[0] && x.q[1] < 6236)) bad.push(g.k + ': ayah ' + x.q);
      if (x.a) { if (!AZ[x.a[0]] || (x.a.length > 1 && !AZ[x.a[0]][1][x.a[1]])) bad.push(g.k + ': adhkar ' + x.a); seen.add(x.a[0]); }
      if (!x.t) continue; if (!x.m || !x.s || !x.z || (x.w && !x.x)) bad.push(g.k + ': no source or English: ' + x.t.slice(0, 40));
      const m = /^رواه (البخاري|مسلم|أبو داود|الترمذي|النسائي|ابن ماجه)(?: \(([٠-٩]+)\))?/.exec(x.s); if (!m) continue; checked++;
      if (!load(B[m[1]]).some(([n, t]) => (!m[2] || n === num(m[2])) && t.includes(' ' + N(x.t) + ' '))) bad.push(`${g.k}: not found in ${x.s}: ${x.t.slice(0, 50)}`); } }
  AZ.forEach((c, i) => { if (!seen.has(i)) bad.push('chapter left out: ' + c[0]); });
  must(checked > 60, 'only ' + checked + ' texts were checked'); must(!bad.length, bad.length + ': ' + bad.slice(0, 5).join(' | '));
});

test('duas: every section opens with its duas and sources, search finds duas and sections, and today\'s occasion comes first', async (b, base) => {
  await Promise.all(['ar', 'en'].map(async lang => { const { ctx } = await L.phone(b, { lang }), { p, errs } = await L.open(ctx, base, 'duas', 3500);
    const keys = await p.evaluate(() => [...document.querySelectorAll('#duG a')].map(a => a.getAttribute('href'))); must(keys.length === 25, 'sections: ' + keys.length);
    for (const k of keys) { await p.evaluate(k => { location.hash = k; }, k); await sleep(300);
      const r = await p.evaluate(() => { const V = document.querySelector('#v-duas'), D = [...V.querySelectorAll('.dua')], left = [], w = document.createTreeWalker(V, 4); let n;
        while ((n = w.nextNode())) if (/[\u0621-\u064A]{2}/.test(n.data) && !n.parentElement.closest('.qtext,.azq,[lang=ar]')) left.push(n.data.trim().slice(0, 60));
        return { n: D.length, src: D.filter(d => !d.querySelector('small,.ref')).length, bad: /undefined|NaN|\[object/.test(V.innerText), wide: document.documentElement.scrollWidth - innerWidth, y: scrollY, left }; });
      must(r.n > 3 && !r.src && !r.bad && r.wide < 2 && r.y === 0 && (lang === 'ar' || !r.left.length), `${lang} ${k}: ${JSON.stringify(r).slice(0, 300)}`); }
    await p.evaluate(() => { location.hash = '#duas'; }); await sleep(400);
    const find = async q => { await p.fill('#duQ', q); await sleep(250); return p.evaluate(() => [document.querySelectorAll('#duR .dua').length, [...document.querySelectorAll('#duG a:not([hidden])')].map(a => a.hash)]); };
    let r = await find(lang === 'en' ? 'debt' : 'الدَّيْن'); must(r[0] > 3 && r[1].includes('#duas/karb'), lang + ' debt: ' + JSON.stringify(r));
    r = await find(lang === 'en' ? 'exams' : 'امتحان'); must(r[1].join() === '#duas/study', lang + ' exams: ' + JSON.stringify(r));
    r = await find('qqqq'); must(!r[0] && !r[1].length && (await p.innerText('#duR')).trim(), 'nothing found must say so');
    r = await find(''); must(!r[0] && r[1].length === 25, 'an empty search must bring all sections back');
    noErrs(errs, lang); await ctx.close(); }));
  // 9 Dhul-Hijjah 1448 is 15 May 2027; 1 Ramadan 1448 is 8 February 2027
  for (const [day, key] of [['2027-05-15T10:00:00Z', 'arafa'], ['2027-02-10T10:00:00Z', 'ramadan']]) { const { ctx } = await L.phone(b, {}), p = await ctx.newPage(); await p.clock.setFixedTime(new Date(day)); await p.goto(base + 'index.html#duas');
    await p.waitForSelector('#duG .now', { timeout: 15e3 }); must(await p.evaluate(() => document.querySelector('#duG a').hash) === '#duas/' + key, key + ' is not first on its day'); await ctx.close(); }
});

test('adhkar: the listen button stops the reading, and it also stops for another dhikr, another category, a recitation and on leaving', async (b, base) => {
  await Promise.all(['ar', 'en'].map(async lang => { const { ctx } = await L.phone(b, { lang });
    // Every player is recorded, and loops so that a reading never ends by itself during the test.
    await ctx.addInitScript(() => { window.__a = new Set(); const f = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { __a.add(this); this.loop = !window.__once; return f.call(this); }; });
    const { p, errs } = await L.open(ctx, base, 'adhkar', 4500), stop = lang === 'en' ? 'Stop' : 'إيقاف';
    const S = () => p.evaluate(() => ({ on: [...__a].filter(a => !a.paused).map(a => a.src.split('/').pop()), lab: [...document.querySelectorAll('#azOut [data-aa]')].map(x => x.textContent), toast: (document.querySelector('#toast') || {}).textContent || '' }));
    const tap = async (q, i = 0) => { await p.evaluate(([q, i]) => document.querySelectorAll(q)[i].click(), [q, i]); await sleep(700); };
    const is = async (n, k, w) => { const s = await S(); must(s.on.length === n && s.lab.every((t, i) => t.includes(stop) === (i === k)) && !/الإنترنت|internet/i.test(s.toast), `${lang} ${w}: ${JSON.stringify(s).slice(0, 400)}`); };
    const B = '#azOut [data-aa]';
    await is(0, -1, 'at first'); await tap(B); await is(1, 0, 'playing'); await tap(B); await is(0, -1, 'second tap');
    await p.evaluate(q => { const x = document.querySelector(q); x.click(); document.querySelector(q).click(); }, B); await sleep(700); await is(0, -1, 'two quick taps');
    await tap(B); await tap(B, 2); await is(1, 2, 'another dhikr');
    await tap('#azOut .azk .cnt', 1); await is(1, 2, 'counting while it reads'); await tap('#azOut [data-az="1"]'); await is(0, -1, 'another category');
    await tap(B); await p.evaluate(() => { location.hash = '#more'; }); await sleep(900); must(!(await S()).on.length, lang + ': still reading after leaving');
    await p.evaluate(() => { location.hash = '#adhkar'; }); await sleep(1200); await is(0, -1, 'back again');
    await tap(B); await p.evaluate(() => { const a = new Audio('adhan/aaqib-azeez.mp3'); a.play().catch(() => {}); a.pause(); }); await sleep(500); await is(0, -1, 'another sound starts');
    await p.evaluate(() => { window.__once = 1; }); await tap(B); await sleep(6000); await is(0, -1, 'reached its end');
    noErrs(errs, lang); await ctx.close(); }));
});

test('mosque map: the round button and the blue dot zoom to where the phone is, and a search that ends later does not undo it', async (b, base) => {
  for (const lang of ['ar', 'en']) {
    const { ctx } = await L.phone(b, { lang }); let hold = null;
    await ctx.route(/overpass/, async r => { if (hold) await hold; await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ elements: [{ lat: 30.05, lon: 31.24, tags: { name: 'مسجد' } }, { lat: 30.04, lon: 31.23, tags: { name: 'جامع' } }] }) }).catch(() => {}); });
    const { p, errs } = await L.open(ctx, base, 'mosque', 2500);
    const S = () => p.evaluate(() => { const m = window.__t.msq.map, c = m.getCenter(); return { z: m.getZoom(), la: c.lat, lo: c.lng, dots: document.querySelectorAll('.msMe:not(.from)').length, from: document.querySelectorAll('.msMe.from').length, busy: !!document.querySelector('.msTo.busy') }; });
    const at = (s, la, lo, w) => must(s.z >= 17 && Math.abs(s.la - la) < 3e-4 && Math.abs(s.lo - lo) < 3e-4 && !s.busy, `${lang} ${w}: ${JSON.stringify(s)}`);
    const out = () => p.evaluate(() => window.__t.msq.map.setView([30.2, 31.4], 12, { animate: false }));
    const btn = await p.evaluate(() => { const a = document.querySelector('.msTo a'), r = a.getBoundingClientRect(); return { w: r.width, h: r.height, l: a.getAttribute('aria-label') }; });
    must(btn.w >= 44 && btn.h >= 44 && btn.l === (lang === 'en' ? 'My location' : 'موقعي'), 'button ' + JSON.stringify(btn));
    await p.tap('.msTo a'); await sleep(1200); at(await S(), 30.0444, 31.2357, 'button, nothing searched yet');
    await p.click('#msGps'); await sleep(2500); let s = await S(); must(s.z < 17 && s.dots === 1 && !s.from, lang + ' search shows all: ' + JSON.stringify(s));
    await p.tap('.msMe'); await sleep(1200); at(await S(), 30.0444, 31.2357, 'blue dot');
    await out(); await p.tap('.msTo a'); await sleep(1200); at(await S(), 30.0444, 31.2357, 'button');
    await ctx.setGeolocation({ latitude: 30.06, longitude: 31.25 }); await sleep(300); await out(); await p.tap('.msTo a'); await sleep(1800);
    s = await S(); at(s, 30.06, 31.25, 'after walking'); must(s.dots === 1 && s.from === 1, lang + ' dots after walking: ' + JSON.stringify(s));
    let free; hold = new Promise(ok => { free = ok; }); await p.selectOption('#msR', '5000'); await sleep(500); await p.tap('.msTo a'); await sleep(1200); free(); await sleep(2000); at(await S(), 30.06, 31.25, 'search ends later');
    if (lang === 'ar') { await ctx.clearPermissions(); await p.evaluate(() => { const q = window.__t.msq; q.here = null; q.me[2] = 'مكاني المحفوظ'; navigator.geolocation.getCurrentPosition = (a, no) => no({ code: 1 }); }); await out(); await p.tap('.msTo a'); await sleep(1000);
      at(await S(), 30.0444, 31.2357, 'location refused'); must(/اسمح للتطبيق/.test(await p.evaluate(() => document.querySelector('#toast').textContent)), 'no word on the refused location'); }
    noErrs(errs, lang); await ctx.close();
  }
});

/* ---------------- Jan 2: three faults seen while taking pictures of the app ---------------- */
test('sheet: in English the reciter name beside Listen is drawn once, and the choice still works', async (b, base) => {
  await Promise.all(['', 'kaaba'].map(async skin => {
    const { ctx } = await L.phone(b, { lang: 'en', skin }), { p, errs } = await L.open(ctx, base, 'mushaf', 3500);
    await p.evaluate(() => document.querySelector('#v-mushaf [data-s="0"]').click()); await sleep(2500);
    const xy = await p.evaluate(() => { const r = document.querySelector('#reader [data-g]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await p.mouse.move(...xy); await p.mouse.down(); await sleep(900); await p.mouse.up(); await sleep(1500);
    const R = () => p.evaluate(() => { const s = document.querySelector('#sheet .recSel'), l = s.nextElementSibling; return { on: document.querySelector('#sheet').classList.contains('on'), sel: getComputedStyle(s).color, name: l.textContent, lab: getComputedStyle(l.firstChild).color }; });
    let r = await R(); must(r.on && /, 0\)$/.test(r.sel) && r.name.length > 5 && !/, 0\)$/.test(r.lab), 'name drawn twice or not at all: ' + JSON.stringify(r));
    await p.evaluate(() => { const s = document.querySelector('#sheet .recSel'); s.value = [...s.options].find(o => o.value !== s.value && o.value !== '*' && !o.disabled).value; s.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(500);
    const n = (await R()).name; must(n !== r.name && n.length > 5, 'the name did not follow the choice: ' + n); noErrs(errs); await ctx.close();
  }));
});

test('word journey: the word is readable inside the hadith lines in every colour set, day and night', async (b, base) => {
  const all = [...new Set([...fs.readFileSync(path.join(L.ROOT, 'index.html'), 'utf8').matchAll(/data-skin=["']?(\w+)/g)].map(m => m[1]))]; must(all.length > 10 && all.includes('night'), 'colour sets: ' + all);
  const { ctx } = await L.phone(b, { skin: 'night' }), { p, errs } = await L.open(ctx, base, 'word', 3000);
  await p.evaluate(() => window.__t.showWord(1, 0)); await p.waitForSelector('.whd mark', { timeout: 15000 });
  const C = await p.evaluate(async all => { const out = [], m = document.querySelector('.whd mark'), R = document.documentElement, was = R.outerHTML.slice(0, 200), cv = document.createElement('canvas'); cv.width = cv.height = 1; const x = cv.getContext('2d', { willReadFrequently: true });
    const st = document.createElement('style'); st.textContent = '*{transition:none!important}'; document.head.append(st);
    const px = () => [...x.getImageData(0, 0, 1, 1).data].slice(0, 3), put = s => { x.fillStyle = s; x.fillRect(0, 0, 1, 1); }, lum = a => { const [r, g, b] = a.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
    const one = n => { const ch = []; for (let e = m; e; e = e.parentElement) ch.unshift(getComputedStyle(e).backgroundColor); put('#fff'); ch.forEach(put); const bg = lum(px()); put(getComputedStyle(m).color); const ink = lum(px()); out.push([n, (Math.max(bg, ink) + .05) / (Math.min(bg, ink) + .05), bg]); };
    one('night as opened'); for (const s of all) { R.dataset.skin = s; one(s); } return out; }, all);
  must(C[0][2] < .2, 'the night look is not dark: ' + C[0]); const bad = C.filter(c => c[1] < 4.5); must(!bad.length, 'hard to read: ' + bad.map(c => c[0] + ' ' + c[1].toFixed(2))); noErrs(errs); await ctx.close();
});

test('message checker: English messages are checked too, and a changed hadith is never called found', async (b, base) => {
  await Promise.all(['en', 'ar'].map(async lang => {
    const { ctx } = await L.phone(b, { lang }), { p, errs } = await L.open(ctx, base, 'check', 3000);
    const ask = async m => { await p.evaluate(() => { document.querySelector('#ckRes').innerHTML = ''; }); await p.fill('#ckT', m); await p.click('#ckGo'); await p.waitForSelector('#ckRes .ckr', { timeout: 15000 });
      return p.evaluate(() => [...document.querySelectorAll('#ckRes .ckr')].map(x => ({ k: x.className.replace('ckr', '').trim(), t: x.innerText, open: !!x.querySelector('[data-hid]') }))); };
    let r = await ask('The Prophet said: Seek knowledge even if you have to go as far as China. Forward this to 10 people.');
    must(r.length === 2 && r[0].k === 'bad' && r[1].k === 'warn', 'false hadith + chain: ' + JSON.stringify(r)); if (lang === 'en') must(!/[\u0621-\u064a]{2}/.test(r[0].t + r[1].t), 'Arabic left in English');
    r = await ask('The Prophet (peace be upon him) said: "Whoever believes in Allah and the Last Day should honor his neighbor."'); must(r.length === 1 && r[0].k === 'ok' && r[0].open, 'true hadith: ' + JSON.stringify(r));
    r = await ask('The reward of deeds depends upon the intentions and every person will get the reward according to what he has intended.'); must(r.length === 1 && !r[0].k && r[0].open && /Umar/.test(r[0].t), 'another translation: ' + JSON.stringify(r));
    r = await ask('Whoever fasts Ramadan out of faith will own seven golden palaces and will never fall ill again in his life'); must(r.every(x => x.k !== 'ok'), 'changed hadith called found: ' + JSON.stringify(r));
    for (const m of ['Cleanliness is half of faith and prayer is a light for you', 'Please join us for dinner tomorrow evening at the community centre near the big park']) { r = await ask(m); must(r.every(x => !x.k && !(/park/.test(m) && x.open)), m + ': ' + JSON.stringify(r)); }
    r = await ask('قال رسول الله ﷺ: «إنما الأعمال بالنيات وإنما لكل امرئ ما نوى»'); must(r.length === 1 && r[0].k === 'ok' && r[0].open, 'Arabic message: ' + JSON.stringify(r));
    await p.click('#ckRes [data-hid]'); await sleep(1500); must(/نوى|intended/.test(await p.evaluate(() => document.querySelector('#hsheet.on') ? document.querySelector('#hsheet').innerText : '')), 'the hadith did not open');
    noErrs(errs, lang); await ctx.close();
  }));
});

/* ---------------- runner ---------------- */
(async () => {
  const { srv, base } = await L.serve();
  const b = await L.browser();
  const t0 = Date.now();
  const [part, parts] = (process.env.PART || '1/1').split('/').map(Number); must(part >= 1 && part <= parts, 'bad PART');
  const run = T.filter(([name]) => !only || only.test(name)).filter((_, i) => i % parts === part - 1);
  for (const [name, fn] of run) {
    const s = Date.now();
    try { await Promise.race([fn(b, base), sleep(8 * 60e3).then(() => { throw new Error('timed out'); })]); results.push([name, null]); console.log(`✔ ${name} (${((Date.now() - s) / 1000).toFixed(0)}s)`); }
    catch (e) { results.push([name, e.message]); console.log(`✘ ${name}\n    ${e.message}`); }
  }
  await b.close(); srv.close();
  const bad = results.filter(r => r[1]);
  console.log(`\n${results.length - bad.length}/${results.length} passed in ${((Date.now() - t0) / 60e3).toFixed(1)} min`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, results.map(r => `- ${r[1] ? '❌' : '✅'} ${r[0]}${r[1] ? ' — ' + r[1] : ''}`).join('\n') + '\n');
  process.exit(bad.length ? 1 : 0);
})();
