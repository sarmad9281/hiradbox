/*
 * Service Worker سامانه هیراد باکس
 * - فقط app shell و فایل‌های ثابت کش می‌شوند.
 * - هیچ پاسخی از /api هرگز در Cache ذخیره نمی‌شود (اطلاعات کاربران و سفارش‌ها حساس است).
 */
const CACHE_NAME = 'hiradbox-shell-v1';
const SHELL_ASSETS = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const STATIC_EXTENSIONS = /\.(?:js|css|woff2?|ttf|png|svg|ico|webmanifest)$/;

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // هیچ‌چیز از API کش نمی‌شود
  if (url.pathname.startsWith('/api')) return;

  // درخواست ناوبری: ابتدا شبکه، در صورت آفلاین بودن app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => undefined);
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          if (cached) return cached;
          return new Response(
            '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>آفلاین</title>' +
              '<body style="font-family:system-ui;padding:2rem;text-align:center">' +
              '<h1>اتصال اینترنت برقرار نیست</h1>' +
              '<p>برای دریافت اطلاعات و ثبت استعلام به اینترنت نیاز است.</p></body></html>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          );
        }),
    );
    return;
  }

  // فایل‌های ثابت: cache-first با به‌روزرسانی در پس‌زمینه
  if (STATIC_EXTENSIONS.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);
        return cached ?? network;
      }),
    );
  }
});
