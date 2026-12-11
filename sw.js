/* Cache only public application assets. Never cache authenticated or Supabase responses. */
const CACHE = 'ihotel-static-v33';
const STATIC = [
  '/', '/app', '/new-note', '/offline.html',
  '/manifest.webmanifest', '/manifest.windows.webmanifest',
  '/pwa-assets/desktop.png', '/pwa-assets/mobile.png', '/pwa-assets/widget-quick-actions.png',
  '/widgets/quick-actions-template.json', '/widgets/quick-actions-data.json',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/ihotel-logo.png',
  '/team-chat.js','/tailadmin-ihotel.css','/admin-backgrounds.css','/admin-backgrounds.js',
  '/hotel-rotation.webp','/app-main.js','/supabase-js-2.49.10.min.js','/stock-sheet.js','/stock-feature.js',
  '/assistant-panel.js','/command-centre.js','/super-admin.js','/room-workflow.js','/care-panel.js',
  '/care-staff.js','/floor-plan.js','/attention-panel.js','/zone-panel.js','/distribution-panel.js','/payment-ui.js'
];
const CACHEABLE_DOCUMENTS = new Set(['/', '/app', '/new-note']);
const SYNC_TAG = 'ihotel-refresh-public-assets';
const WIDGET_TAG = 'ihotel-quick-actions';
const WIDGET_ROUTES = {
  'open-dashboard': '/app?tab=overview',
  'open-orders': '/app?tab=orders',
  'open-stock': '/app?tab=stock'
};

async function refreshPublicAssetCache() {
  const cache = await caches.open(CACHE);
  await Promise.all(STATIC.map(async (path) => {
    try {
      const response = await fetch(path, { cache: 'reload', credentials: 'same-origin' });
      if (response && response.ok && new URL(response.url || path, self.location.origin).origin === self.location.origin) {
        await cache.put(path, response);
      }
    } catch {
      // Keep the last known-good public asset. No private/API request is replayed.
    }
  }));
}

async function updateQuickActionsWidget(widget) {
  if (!self.widgets || typeof self.widgets.updateByTag !== 'function') return;
  const definition = widget?.definition || (await self.widgets.getByTag(WIDGET_TAG))?.definition;
  if (!definition?.msAcTemplate) return;
  const templateUrl = new URL(definition.msAcTemplate, self.location.origin);
  const dataUrl = new URL(definition.data || '/widgets/quick-actions-data.json', self.location.origin);
  if (templateUrl.origin !== self.location.origin || dataUrl.origin !== self.location.origin) return;
  const [templateResponse, dataResponse] = await Promise.all([fetch(templateUrl), fetch(dataUrl)]);
  if (!templateResponse.ok || !dataResponse.ok) return;
  const template = await templateResponse.text();
  const data = await dataResponse.text();
  await self.widgets.updateByTag(definition.tag || WIDGET_TAG, { template, data });
}

async function openWorkspaceRoute(path) {
  const target = new URL(path, self.location.origin);
  if (target.origin !== self.location.origin || !['/app', '/app.html'].includes(target.pathname)) {
    target.href = new URL('/app', self.location.origin).href;
  } else if (target.pathname === '/app.html') {
    target.pathname = '/app';
  }
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of clients) {
    if (!client.url.startsWith(self.location.origin)) continue;
    try {
      if ('navigate' in client) await client.navigate(target.href);
      if ('focus' in client) await client.focus();
      return;
    } catch {
      // The window may have closed between matching and navigation.
    }
  }
  if (self.clients.openWindow) await self.clients.openWindow(target.href);
}

self.addEventListener('install', event => {
  // Cloudflare may redirect extensionless routes. Store successful responses under
  // the requested in-scope URL so offline navigation can use the same route.
  event.waitUntil(
    caches.open(CACHE).then(cache => Promise.all(STATIC.map(async path => {
      try {
        const response = await fetch(path, { cache: 'reload', credentials: 'same-origin' });
        if (response && response.ok && new URL(response.url || path, self.location.origin).origin === self.location.origin) {
          await cache.put(path, response);
        }
      } catch {
        // A missing optional file must not prevent service-worker installation.
      }
    }))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('ihotel-static-') && key !== CACHE).map(key => caches.delete(key)))),
    (async () => {
      try {
        const widget = await self.widgets?.getByTag?.(WIDGET_TAG);
        if (widget) await updateQuickActionsWidget(widget);
      } catch {
        // Widgets are an optional Windows feature; service-worker activation must succeed.
      }
    })()
  ]).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        // Only cache the public document shell. Authenticated API calls are not
        // navigations in this allowlist and never enter this cache.
        if (response && response.ok && !url.search && CACHEABLE_DOCUMENTS.has(url.pathname)) {
          const cache = await caches.open(CACHE);
          await cache.put(url.pathname, response.clone());
        }
        return response;
      } catch {
        const cache = await caches.open(CACHE);
        const appPath = url.pathname === '/app.html' ? '/app' : url.pathname;
        const fallback = (CACHEABLE_DOCUMENTS.has(appPath) && await cache.match(appPath))
          || await cache.match('/offline.html');
        return fallback || new Response('iHotel is offline. Reconnect and try again.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  if (url.search) return;

  // An exact allowlist prevents private data, authenticated Supabase responses,
  // payment calls and arbitrary URLs from entering the cache.
  if (STATIC.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then(async cache => {
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(url.pathname, response.clone());
      return response;
    }));
  }
});

/* Background Sync is intentionally limited to public static app resources.
   Hotel writes, orders, stock imports and payments are never queued or replayed. */
self.addEventListener('sync', event => {
  if (event.tag === SYNC_TAG) event.waitUntil(refreshPublicAssetCache());
});

self.addEventListener('periodicsync', event => {
  if (event.tag === SYNC_TAG) event.waitUntil(refreshPublicAssetCache());
  if (event.tag === WIDGET_TAG) {
    event.waitUntil((async () => {
      const widget = await self.widgets?.getByTag?.(WIDGET_TAG);
      if (widget) await updateQuickActionsWidget(widget);
    })());
  }
});

/* Push: alerts shown on a locked phone when a hotel sender has been configured. */
self.addEventListener('push', event => {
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
    data: { url: data.url || '/app', tab: data.tab || '' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const data = event.notification.data || {};
  const tabs = new Set(['overview','orders','tables','rooms','reservations','stock','assistant','housekeeping']);
  let path = '/app';
  try {
    const requested = new URL(data.url || '/app', self.location.origin);
    if (requested.origin === self.location.origin && ['/app', '/app.html'].includes(requested.pathname)) {
      const tab = tabs.has(data.tab) ? data.tab : (tabs.has(requested.searchParams.get('tab')) ? requested.searchParams.get('tab') : null);
      if (tab) path += '?tab=' + encodeURIComponent(tab);
    }
  } catch {
    // Always fall back to the same-origin workspace.
  }
  event.waitUntil(openWorkspaceRoute(path));
});

/* Windows Widgets Board integration. The widget itself exposes no hotel data. */
self.addEventListener('widgetinstall', event => {
  event.waitUntil((async () => {
    const widget = event.widget;
    if (widget?.definition?.update && self.registration.periodicSync) {
      try {
        const tags = await self.registration.periodicSync.getTags();
        if (!tags.includes(widget.definition.tag)) {
          await self.registration.periodicSync.register(widget.definition.tag, {
            minInterval: Number(widget.definition.update) * 1000
          });
        }
      } catch {
        // Periodic widget refresh is optional and browser controlled.
      }
    }
    await updateQuickActionsWidget(widget);
  })());
});

self.addEventListener('widgetresume', event => {
  event.waitUntil(updateQuickActionsWidget(event.widget));
});

self.addEventListener('widgetuninstall', event => {
  event.waitUntil((async () => {
    const widget = event.widget;
    if (widget?.instances?.length === 1 && widget.definition?.update && self.registration.periodicSync) {
      try { await self.registration.periodicSync.unregister(widget.definition.tag); } catch {}
    }
  })());
});

self.addEventListener('widgetclick', event => {
  const route = WIDGET_ROUTES[event.action] || '/app';
  event.waitUntil(openWorkspaceRoute(route));
});

/* A replaced browser subscription is checked again next time iHotel opens. */
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(Promise.resolve());
});
