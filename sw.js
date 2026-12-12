/* sw.js — Cross-Origin Isolation (COOP/COEP) ကို service worker က ထည့်ပေးတယ်။
   _headers ဖိုင်မရှိလည်း Nara က thread များများသုံးနိုင်ဖို့ပါ။ cache မလုပ်ပါ (အမြဲ network ကနေ ယူတယ်)။ */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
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
