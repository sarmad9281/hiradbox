/*
 * The online app needs fresh assets and live API responses. Older versions of
 * this worker cached every navigation as /index.html, including PDF downloads
 * and error pages. Retire only our own old caches and let the browser handle
 * requests normally; other applications' caches must not be touched.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('hiradbox-shell-')).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
