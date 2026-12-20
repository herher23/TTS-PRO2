/* sw.js — Cross-Origin Isolation (COOP/COEP) ကို service worker က ထည့်ပေးတယ်။
   _headers ဖိုင်မရှိလည်း Nara က thread များများသုံးနိုင်ဖို့ပါ။ cache မလုပ်ပါ (အမြဲ network ကနေ ယူတယ်)။
   + Episode Maker: အပိုင်းကို memory ထဲ မစုဘဲ ဖိုင်ကနေ တိုက်ရိုက် ဖတ်ပြီး download stream အဖြစ် ပေးတယ် (/__epdl/<id>/<name>)။ */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// ---------- Episode Maker streaming download ----------
const EPJOBS = new Map();
const epSleep = ms => new Promise(r => setTimeout(r, ms));
// read [a, b) of the source file; retries, then falls back to small 256 KB pieces
async function epRead(file, a, b) {
  for (let t = 0; t < 3; t++) {
    try { return await file.slice(a, b).arrayBuffer(); } catch (e) { await epSleep(400 * (t + 1)); }
  }
  const SM = 262144, out = new Uint8Array(b - a);
  for (let p = a; p < b; p += SM) {
    const q = Math.min(p + SM, b); let ok = false, last = null;
    for (let t = 0; t < 3 && !ok; t++) {
      try { out.set(new Uint8Array(await file.slice(p, q).arrayBuffer()), p - a); ok = true; } catch (e) { last = e; await epSleep(500 * (t + 1)); }
    }
    if (!ok) { const er = last || new Error('read failed'); er.offset = p; throw er; }
  }
  return out.buffer;
}
function epResponse(job) {
  const STEP = 4 * 1048576, port = job.port; let hi = 0, si = 0, o = 0, sent = 0;
  const finish = () => { job.done(); setTimeout(() => EPJOBS.delete(job.id), 60000); };
  const stream = new ReadableStream({
    async pull(c) {
      try {
        if (job.cancelled) throw new Error('cancelled');
        if (hi < job.head.length) { const h = job.head[hi++]; sent += h.length; c.enqueue(h); return; }
        while (si < job.slices.length) {
          const s = job.slices[si];
          if (o < s.start) o = s.start;
          if (o >= s.end) { si++; continue; }
          const end = Math.min(o + STEP, s.end), buf = await epRead(job.file, o, end);
          o = end; sent += buf.byteLength; c.enqueue(new Uint8Array(buf));
          if (port) port.postMessage({ t: 'prog', n: sent });
          return;
        }
        c.close(); if (port) port.postMessage({ t: 'done' }); finish();
      } catch (err) {
        if (port) port.postMessage({ t: 'err', name: err && err.name, msg: String((err && err.message) || err), offset: err && err.offset });
        try { c.error(err); } catch (e2) { /* already closed */ } finish();
      }
    },
    cancel() { finish(); }
  });
  return new Response(stream, { headers: {
    'Content-Type': 'application/octet-stream',
    'Content-Length': String(job.size),
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(job.name),
    'Cache-Control': 'no-store',
    'Cross-Origin-Embedder-Policy': 'credentialless',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin'
  } });
}
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'ep-job' && d.id) {
    const port = e.ports && e.ports[0], job = { id: d.id, name: d.name || 'episode.mp4', size: d.size, head: d.head || [], slices: d.slices || [], file: d.file, port, cancelled: false };
    job.finished = new Promise(res => { job.done = res; });
    EPJOBS.set(d.id, job);
    if (port) { port.onmessage = m => { if (m.data === 'cancel') job.cancelled = true; }; port.postMessage({ t: 'ready' }); }
    setTimeout(() => EPJOBS.delete(d.id), 3600000);
  }
});

self.addEventListener('fetch', e => {
  const r = e.request;
  const u = new URL(r.url), k = u.pathname.indexOf('/__epdl/');
  if (k >= 0 && u.origin === location.origin) {
    const job = EPJOBS.get(u.pathname.slice(k + 8).split('/')[0]);
    if (job) { e.respondWith(epResponse(job)); e.waitUntil(job.finished); } else e.respondWith(new Response('expired', { status: 404 }));
    return;
  }
  if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') return;
  const req = r.mode === 'no-cors' ? new Request(r, { credentials: 'omit' }) : r;
  e.respondWith(fetch(req).then(res => {
    if (res.status === 0) return res;   // opaque response ကို မထိပါ
    const h = new Headers(res.headers);
    h.set('Cross-Origin-Embedder-Policy', 'credentialless');
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }).catch(() => Response.error()));
});
