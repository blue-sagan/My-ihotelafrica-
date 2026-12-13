/* iHotel offline shell: cache public static assets only. Never cache authenticated or Supabase responses. */
const CACHE = 'ihotel-static-v37';
const STATIC = [
  '/tailadmin-ihotel.css', '/admin-backgrounds.css', '/admin-backgrounds.js',
  '/hotel-rotation.webp', '/manifest.webmanifest', '/manifest.windows.webmanifest',
  '/pwa-assets/desktop.png', '/pwa-assets/mobile.png', '/pwa-assets/widget-quick-actions.png',
  '/widgets/quick-actions-template.json', '/widgets/quick-actions-data.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/ihotel-logo.png',
  '/app-main.js', '/supabase-js-2.49.10.min.js', '/command-centre.js', '/rust-performance.js',
  '/public-assistant.js', '/pwa-register.js'
];
const LAZY_STATIC = [
  '/super-admin.js',
  '/wasm/ihotel-performance/ihotel_performance.js',
  '/wasm/ihotel-performance/ihotel_performance_bg.wasm',
  '/stock-sheet.js',
  '/stock-feature.js',
  '/assistant-panel.js',
  '/room-workflow.js',
  '/care-panel.js',
  '/care-staff.js',
  '/floor-plan.js',
  '/attention-panel.js',
  '/zone-panel.js',
  '/distribution-panel.js',
  '/team-chat.js',
  '/payment-ui.js'
];
const SHELL_PAGES = ['/', '/app', '/new-note', '/offline.html'];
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
      .then(async () => {
        // Keep already-installed Widgets Board instances rendered after a worker update.
        try {
          const widget = await self.widgets?.getByTag?.(WIDGET_TAG);
          if (widget) await updateIHotelWidget(widget);
        } catch (error) {
          // Widget availability is optional; it must not block service-worker activation.
        }
      })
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
          : path === '/new-note' || path === '/new-note/' || path === '/new-note.html'
            ? '/new-note'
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
  if (url.search || (!STATIC.includes(url.pathname) && !LAZY_STATIC.includes(url.pathname))) return;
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
  if (event.tag === WIDGET_TAG) {
    event.waitUntil((async () => {
      try {
        const widget = await self.widgets?.getByTag?.(WIDGET_TAG);
        if (widget) await updateIHotelWidget(widget);
      } catch (error) {
        // Widgets are optional and must not block unrelated periodic refresh work.
      }
    })());
  }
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

/* A changed browser subscription needs an authenticated app session before it can
   be saved to the hotel account. The app re-checks subscription state on next open. */
/* Windows Widgets Board: public quick actions only; no hotel records or tokens. */
const WIDGET_TAG = 'ihotel-quick-actions';
const WIDGET_ROUTES = {
  'open-dashboard': '/app?tab=overview',
  'open-orders': '/app?tab=orders',
  'open-stock': '/app?tab=stock'
};

async function updateIHotelWidget(widget) {
  if (!self.widgets || typeof self.widgets.updateByTag !== 'function') return;
  const definition = widget?.definition || (await self.widgets.getByTag?.(WIDGET_TAG))?.definition;
  if (!definition?.msAcTemplate) return;
  const templateUrl = new URL(definition.msAcTemplate, self.location.origin);
  const dataUrl = new URL(definition.data || '/widgets/quick-actions-data.json', self.location.origin);
  if (templateUrl.origin !== self.location.origin || dataUrl.origin !== self.location.origin) return;
  const [templateResponse, dataResponse] = await Promise.all([fetch(templateUrl), fetch(dataUrl)]);
  if (!templateResponse.ok || !dataResponse.ok) return;
  const [template, data] = await Promise.all([templateResponse.text(), dataResponse.text()]);
  await self.widgets.updateByTag(definition.tag || WIDGET_TAG, { template, data });
}

async function openIHotelWidgetRoute(path) {
  let target;
  try {
    target = new URL(path, self.location.origin);
    if (target.origin !== self.location.origin || target.pathname !== '/app') {
      target = new URL('/app', self.location.origin);
    }
    const tab = target.searchParams.get('tab');
    if (tab && !APP_TABS.has(tab)) target.searchParams.delete('tab');
  } catch {
    target = new URL('/app', self.location.origin);
  }
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) {
    let pathname = '';
    try { pathname = new URL(client.url).pathname; } catch {}
    if (!['/app', '/app/', '/app.html'].includes(pathname)) continue;
    try {
      if ('navigate' in client) await client.navigate(target.href);
      if ('focus' in client) await client.focus();
      return;
    } catch {
      // A window may close between enumeration and navigation.
    }
  }
  if (self.clients.openWindow) await self.clients.openWindow(target.href);
}

self.addEventListener('widgetinstall', event => {
  event.waitUntil((async () => {
    const widget = event.widget;
    const definition = widget?.definition;
    if (definition?.tag && definition?.update && self.registration.periodicSync) {
      try {
        const tags = await self.registration.periodicSync.getTags();
        if (!tags.includes(definition.tag)) {
          await self.registration.periodicSync.register(definition.tag, {
            minInterval: Math.max(24 * 60 * 60 * 1000, Number(definition.update) * 1000)
          });
        }
      } catch (error) {
        // Widget refresh cadence is best-effort and OS-controlled.
      }
    }
    await updateIHotelWidget(widget);
  })());
});

self.addEventListener('widgetresume', event => {
  event.waitUntil(updateIHotelWidget(event.widget));
});

self.addEventListener('widgetuninstall', event => {
  event.waitUntil((async () => {
    const definition = event.widget?.definition;
    if (definition?.tag === WIDGET_TAG && event.widget?.instances?.length === 1 &&
        self.registration.periodicSync) {
      try { await self.registration.periodicSync.unregister(WIDGET_TAG); } catch (error) {}
    }
  })());
});

self.addEventListener('widgetclick', event => {
  const path = WIDGET_ROUTES[event.action] || '/app';
  event.waitUntil(openIHotelWidgetRoute(path));
});

self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(Promise.resolve());
});
