/* iHotel offline shell: cache public static assets only. Never cache authenticated or Supabase responses. */
const CACHE = 'ihotel-static-v33';
const STATIC = [
  '/team-chat.js', '/tailadmin-ihotel.css', '/admin-backgrounds.css', '/admin-backgrounds.js',
  '/hotel-rotation.webp', '/manifest.webmanifest', '/manifest.windows.webmanifest',
  '/pwa-assets/desktop.png', '/pwa-assets/mobile.png', '/pwa-assets/widget-quick-actions.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/ihotel-logo.png',
  '/app-main.js', '/supabase-js-2.49.10.min.js', '/stock-sheet.js', '/stock-feature.js',
  '/assistant-panel.js', '/command-centre.js', '/super-admin.js', '/room-workflow.js',
  '/care-panel.js', '/care-staff.js', '/floor-plan.js', '/attention-panel.js', '/zone-panel.js',
  '/distribution-panel.js', '/payment-ui.js', '/public-assistant.js', '/pwa-register.js', '/widgets/quick-actions-template.json'
];
const SHELL_PAGES = ['/', '/app', '/offline.html'];
const SHELL_SYNC_TAG = 'ihotel-shell-refresh';
const PERIODIC_SYNC_TAG = 'ihotel-public-assets-refresh';
const APP_TABS = new Set([
  'overview', 'rooms', 'reservations', 'housekeeping', 'guests', 'orders', 'tables', 'floor',
  'menu', 'menu-design', 'stock', 'staff', 'reports', 'activity', 'settings', 'assistant',
  'team-chat', 'attention', 'my-record'
]);

async function cachePublicResource(cache, path) {
  try {
    const response = await fetch(path, { cache: 'reload' });
    if (response && response.ok && response.type !== 'opaque') {
      await cache.put(path, response.clone());
      return true;
    }
  } catch (error) {
    // Offline or a single missing public file must not break service worker install.
  }
  return false;
}

async function refreshPublicShell() {
  const cache = await caches.open(CACHE);
  await Promise.all([...STATIC, ...SHELL_PAGES].map(path => cachePublicResource(cache, path)));
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil(refreshPublicShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith('ihotel-static-') && key !== CACHE)
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch (error) {
        const cache = await caches.open(CACHE);
        const path = url.pathname;
        const shellPath = path === '/app' || path === '/app/' || path === '/app.html'
          ? '/app'
          : path === '/' ? '/' : '/offline.html';
        return await cache.match(shellPath) ||
          await cache.match('/offline.html') ||
          new Response('iHotel is offline. Reconnect and try again.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  // Only an explicit same-origin allowlist enters Cache Storage. Query strings,
  // Supabase data, user-specific responses and all write requests bypass it.
  if (url.search || !STATIC.includes(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type !== 'opaque') {
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      return cached || new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});

/* Background Sync refreshes only public shell assets when connectivity returns.
   It deliberately does not replay hotel writes, payments, orders or private records. */
self.addEventListener('sync', event => {
  if (event.tag === SHELL_SYNC_TAG) event.waitUntil(refreshPublicShell());
});

/* Periodic Background Sync likewise refreshes only the public app shell. The
   browser/OS controls whether and when this low-priority event is delivered. */
self.addEventListener('periodicsync', event => {
  if (event.tag === PERIODIC_SYNC_TAG) event.waitUntil(refreshPublicShell());
});

/* Push messages come from iHotel's existing Web Push sender. */
self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'iHotel', body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.slice(0, 100) : 'iHotel';
  const options = {
    body: typeof data.body === 'string' ? data.body.slice(0, 500) : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof data.tag === 'string' ? data.tag.slice(0, 100) : 'ihotel-alert',
    renotify: true,
    requireInteraction: false,
    timestamp: Date.now(),
    data: { url: typeof data.url === 'string' ? data.url : '/app', tab: data.tab || '' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

function safeNotificationTarget(data) {
  const fallback = new URL('/app', self.location.origin);
  try {
    const supplied = new URL(data?.url || '/app', self.location.origin);
    if (supplied.origin !== self.location.origin ||
        !['/app', '/app/', '/app.html'].includes(supplied.pathname)) return fallback;
    const tab = APP_TABS.has(data?.tab) ? data.tab :
      (APP_TABS.has(supplied.searchParams.get('tab')) ? supplied.searchParams.get('tab') : '');
    if (tab) fallback.searchParams.set('tab', tab);
    return fallback;
  } catch {
    return fallback;
  }
}

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = safeNotificationTarget(event.notification.data || {});
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      let path = '';
      try { path = new URL(client.url).pathname; } catch {}
      if (!['/app', '/app/', '/app.html'].includes(path)) continue;
      try {
        if ('navigate' in client) await client.navigate(target.href);
        if ('focus' in client) await client.focus();
        return;
      } catch {
        // The existing window may have closed; open a fresh app window below.
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target.href);
  })());
});


/* Windows 11 Widgets Board: a static quick-actions card with no hotel data. */
const IHOTEL_WIDGET_TAG = 'ihotel-quick-actions';
const IHOTEL_WIDGET_ACTIONS = {
  'open-overview': '/app?tab=overview',
  'open-rooms': '/app?tab=rooms',
  'open-reservations': '/app?tab=reservations',
  'open-orders': '/app?tab=orders'
};

async function renderIHotelWidget(widget) {
  if (!self.widgets || !widget || widget.definition?.tag !== IHOTEL_WIDGET_TAG) return;
  const templateUrl = new URL(widget.definition.msAcTemplate || '/widgets/quick-actions-template.json', self.location.origin);
  if (templateUrl.origin !== self.location.origin) return;
  const response = await fetch(templateUrl.href);
  if (!response.ok) throw new Error('iHotel widget template could not be loaded.');
  const template = await response.text();
  await self.widgets.updateByTag(IHOTEL_WIDGET_TAG, { template, data: '{}' });
}

self.addEventListener('widgetinstall', event => {
  if (self.widgets) event.waitUntil(renderIHotelWidget(event.widget));
});

self.addEventListener('widgetresume', event => {
  if (!self.widgets || typeof self.widgets.matchAll !== 'function') return;
  event.waitUntil((async () => {
    const widgets = await self.widgets.matchAll({ installed: true });
    await Promise.all(widgets
      .filter(widget => widget.definition?.tag === IHOTEL_WIDGET_TAG)
      .map(renderIHotelWidget));
  })());
});

self.addEventListener('widgetclick', event => {
  const path = IHOTEL_WIDGET_ACTIONS[event.action];
  if (!path) return;
  event.waitUntil(self.clients.openWindow(new URL(path, self.location.origin).href));
});

/* A changed browser subscription needs an authenticated app session before it can
   be saved to the hotel account. The app re-checks subscription state on next open. */
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(Promise.resolve());
});
