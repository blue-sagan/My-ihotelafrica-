/* Cache only public app assets. Never cache authenticated or Supabase responses. */
const CACHE = 'ihotel-static-v10';
const STATIC = ['/team-chat.js', '/tailadmin-ihotel.css', '/admin-backgrounds.css', '/admin-backgrounds.js', '/assets/backgrounds/background-01.webp', '/assets/backgrounds/background-02.webp', '/assets/backgrounds/background-03.webp', '/assets/backgrounds/background-04.webp', '/assets/backgrounds/background-05.webp', '/assets/backgrounds/background-06.webp', '/assets/backgrounds/background-07.webp', '/assets/backgrounds/background-08.webp', '/assets/backgrounds/background-09.webp', '/assets/backgrounds/background-10.webp', '/assets/backgrounds/background-11.webp', '/assets/backgrounds/background-12.webp', '/offline.html', '/qrcode.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/ihotel-logo.png'];
self.addEventListener('install', event => {
  // Cloudflare serves this site with ".html" dropped from URLs, so a request for
  // /offline.html comes back as a 307 to /offline. cache.addAll() fails the whole
  // install on one bad response, which would leave the phone with no offline page.
  // Fetch each file, follow whatever redirect the host sends, store it under the
  // name we look it up by, and never let one missing asset break the install.
  event.waitUntil(caches.open(CACHE).then(cache => Promise.all(STATIC.map(async (path) => {
    try {
      const response = await fetch(path, { cache: 'reload' });
      if (response && response.ok) await cache.put(path, response);
    } catch (error) {
      // A single asset that will not load is not a reason to fail the install.
    }
  }))));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ihotel-static-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('/offline.html')));
    return;
  }
  // An exact allowlist prevents private data or arbitrary URLs entering the cache.
  if (!url.search && STATIC.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request)).then(hit => hit || fetch(request)));
  }
});

/* ── Push: an alert that reaches a locked phone ──────────────────────────────
   The sender (iHotel's worker) sends a small JSON message. This shows it in the
   phone's notification shade even when the app is closed, and opens the right
   screen when it is tapped. Nothing is stored here. */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch { data = { title: 'iHotel', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'iHotel';
  const options = {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag || 'ihotel-alert',
    renotify: true,
    requireInteraction: false,
    timestamp: Date.now(),
    data: { url: data.url || '/app.html', tab: data.tab || '' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/app.html';
  // Only ever a path on this origin: a payload can name a tab, never another site.
  const target = (() => {
    try {
      const u = new URL(url, self.location.origin);
      return u.origin === self.location.origin && u.pathname === '/app.html' ? u : new URL('/app.html', self.location.origin);
    } catch { return new URL('/app.html', self.location.origin); }
  })();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (!client.url.includes('/app.html')) continue;
      try {
        // An open app is told which screen to show, so the tap lands where the
        // problem is instead of on whatever tab was last open.
        if ('navigate' in client) await client.navigate(target.href).catch(() => {});
        if ('focus' in client) await client.focus();
        return;
      } catch { /* the window may have been closed */ }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target.href);
  })());
});

/* A subscription can be replaced by the browser while iHotel is closed. This worker
   cannot sign in, so it stays quiet: the app notices the missing subscription next
   time the notification panel is opened and offers the button again, rather than
   pretending alerts still work. */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(Promise.resolve());
});
