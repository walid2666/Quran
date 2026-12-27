/* Reads the title that a qurango.net radio channel announces and hands it to the Quran app.
   A browser may not ask that server for titles itself (it needs an Icy-MetaData header, which the server refuses across sites).
   GET /now/<channel>  ->  {"t":"reciter - surah"}   Nothing is stored for it, and no other server can be reached through it.

   It also keeps the daily usage numbers of the app: how many phones opened it, and how many opened each screen.
   POST /use  {"d":"2026-12-27","k":["day","v-radio"]}  adds 1 to each number of that day.   GET /use?days=8 (with the key) reads the numbers.
   Only sums are kept. Never store or log an address, a device number, or which numbers came together: privacy.html promises this. */
const APP = 'https://walid2666.github.io', HOSTS = ['https://qurango.net/radio/', 'https://backup.qurango.net/radio/'];
const seen = new Map(), KEEP = 20000;

export async function title(url) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 6000);
  try {
    const r = await fetch(url, { headers: { 'Icy-MetaData': '1' }, signal: stop.signal });
    const gap = +r.headers.get('icy-metaint');
    if (!r.ok || !gap || gap > 65536) return null;
    // after `gap` bytes of sound comes one length byte (in units of 16), then the title block
    const box = new Uint8Array(gap + 1 + 255 * 16), rd = r.body.getReader();
    let n = 0, end = gap + 1;
    while (n < end) {
      const { value, done } = await rd.read();
      if (done) return null;
      const part = value.subarray(0, box.length - n);
      box.set(part, n); n += part.length;
      if (n > gap) end = gap + 1 + box[gap] * 16;
    }
    const m = new TextDecoder().decode(box.subarray(gap + 1, end)).match(/StreamTitle='([\s\S]*?)';/);
    return m ? m[1].trim() : '';
  } catch (e) { return null; } finally { clearTimeout(timer); stop.abort(); }
}

const KEY = 'd70dc8f712cca7ce3b14e7a28c24fd0b91ba14af76c417a0aa0da79a4a4a4122'; // SHA-256 of the key that reads the numbers; the key itself is not in this repository
const NAME = /^(day|app|new|newapp|wk|wkapp|mo|[vx]-[a-z0-9]{2,12})$/, DAY = 864e5;

// One counter table for the whole app. A name beyond the first 200 of a day is dropped, so nobody can fill the storage.
export class Usage {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS c (d TEXT, k TEXT, n INTEGER, PRIMARY KEY (d, k)) WITHOUT ROWID');
  }
  async fetch(req) {
    const { d, k, from } = await req.json();
    if (from) return Response.json(this.sql.exec('SELECT d, k, n FROM c WHERE d >= ? ORDER BY d, k', from).toArray());
    const have = new Set(this.sql.exec('SELECT k FROM c WHERE d = ?', d).toArray().map(r => r.k));
    for (const x of k) {
      if (!have.has(x) && have.size >= 200) continue;
      have.add(x);
      this.sql.exec('INSERT INTO c VALUES (?, ?, 1) ON CONFLICT (d, k) DO UPDATE SET n = n + 1', d, x);
    }
    return Response.json({ got: k.length });
  }
}

async function use(req, env, head) {
  const say = (o, status) => new Response(JSON.stringify(o), { status, headers: head });
  const ask = o => env.USAGE.get(env.USAGE.idFromName('all')).fetch('https://usage/', { method: 'POST', body: JSON.stringify(o) });
  const day = n => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  if (req.method === 'GET') {
    const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((req.headers.get('authorization') || '').replace(/^Bearer /, '')));
    if ([...new Uint8Array(sum)].map(b => b.toString(16).padStart(2, '0')).join('') !== KEY) return say({ err: 'key' }, 403);
    const n = Math.min(400, Math.max(1, +new URL(req.url).searchParams.get('days') || 8));
    return say(await (await ask({ from: day(-n) })).json(), 200);
  }
  if (req.method !== 'POST' || req.headers.get('origin') !== APP) return say({ err: 'origin' }, 403);
  const text = await req.text();
  let o = null;
  try { o = text.length < 4000 && JSON.parse(text); } catch (e) { /* answered below */ }
  if (!o || !Array.isArray(o.k)) return say({ err: 'body' }, 400);
  // a phone that was offline sends its older days later; anything else is dropped, and the phone is told not to send it again
  const k = [...new Set(o.k)].filter(x => typeof x === 'string' && NAME.test(x)).slice(0, 80);
  if (typeof o.d !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(o.d) || o.d < day(-31) || o.d > day(1) || !k.length) return say({ got: 0 }, 200);
  return say(await (await ask({ d: o.d, k })).json(), 200);
}

export default {
  async fetch(req, env) {
    const head = { 'access-control-allow-origin': APP, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
    if (new URL(req.url).pathname === '/use') return use(req, env, head).catch(() => new Response('{"err":"busy"}', { status: 503, headers: head }));
    const m = new URL(req.url).pathname.match(/^\/now\/([\w-]{1,80})$/);
    if (req.method !== 'GET' || !m) return new Response('{"ok":true}', { status: m ? 405 : 200, headers: head });
    const id = m[1], old = seen.get(id);
    let t = old && Date.now() - old.at < KEEP ? old.t : null;
    if (t === null) {
      for (const h of HOSTS) if ((t = await title(h + id)) !== null) break;
      if (t === null) return new Response('{"t":""}', { status: 502, headers: head });
      if (seen.size > 400) seen.clear();
      seen.set(id, { t, at: Date.now() });
    }
    return new Response(JSON.stringify({ t }), { headers: head });
  },
};
