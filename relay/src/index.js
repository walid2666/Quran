/* Reads the title that a qurango.net radio channel announces and hands it to the Quran app.
   A browser may not ask that server for titles itself (it needs an Icy-MetaData header, which the server refuses across sites).
   GET /now/<channel>  ->  {"t":"reciter - surah"}   Nothing is stored, and no other server can be reached through it. */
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

export default {
  async fetch(req) {
    const head = { 'access-control-allow-origin': APP, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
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
