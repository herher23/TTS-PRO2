/* Minimal service worker: makes the app installable (Chrome needs one with a fetch handler).
   It does NOT cache anything - every request goes straight to the network, so after you
   re-deploy on Vercel the installed app always loads your newest code. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* no respondWith: the browser handles the request as normal */ });
