import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const windows = JSON.parse(read('manifest.windows.webmanifest'));
const worker = read('sw.js');
const app = read('app-main.js');
const stock = read('stock-feature.js');

test('the service worker precaches a public workspace shell without private records', () => {
  assert.match(worker, /ihotel-static-v33/);
  for (const resource of ['/app', '/offline.html', '/manifest.windows.webmanifest', '/pwa-assets/desktop.png', '/pwa-assets/mobile.png']) {
    assert.ok(worker.includes(resource), `Missing public offline resource: ${resource}`);
  }
  assert.match(worker, /request\.method\s*!==\s*['"]GET['"]/);
  assert.match(worker, /url\.origin\s*!==\s*self\.location\.origin/);
  assert.match(worker, /STATIC\.includes\(url\.pathname\)/);
  assert.doesNotMatch(worker, /uckdgzsfsrpjpskybwnp\.supabase\.co/);
});

test('the service worker handles safe background and periodic refresh events', () => {
  assert.match(worker, /addEventListener\(['"]sync['"]/);
  assert.match(worker, /addEventListener\(['"]periodicsync['"]/);
  assert.match(worker, /ihotel-shell-refresh/);
  assert.match(worker, /ihotel-public-assets-refresh/);
  assert.match(worker, /event\.waitUntil\(/);
  assert.match(app, /registration\.sync\.register\(['"]ihotel-shell-refresh['"]/);
  assert.match(app, /periodicSync\.register\(['"]ihotel-public-assets-refresh['"]/);
});

test('the service worker continues to process real push messages and safe notification links', () => {
  assert.match(worker, /addEventListener\(['"]push['"]/);
  assert.match(worker, /showNotification\(/);
  assert.match(worker, /addEventListener\(['"]notificationclick['"]/);
  assert.match(app, /push_subscribe/);
  assert.match(app, /push_test_self/);
});

test('Windows PWA exposes real app shortcuts and supported launch capabilities', () => {
  assert.ok(Array.isArray(windows.shortcuts) && windows.shortcuts.length >= 3);
  assert.ok(windows.shortcuts.some(item => item.url === '/app?tab=rooms'));
  assert.ok(windows.shortcuts.some(item => item.url === '/app?tab=reservations'));
  assert.ok(windows.shortcuts.some(item => item.url === '/app?tab=orders'));
  assert.ok(Array.isArray(windows.display_override));
  assert.deepEqual(windows.display_override, ['tabbed', 'window-controls-overlay', 'standalone']);
  assert.equal(windows.tab_strip.new_tab_button.url, '/app?tab=overview');
  assert.ok(windows.launch_handler?.client_mode);
  assert.ok(windows.edge_side_panel?.preferred_width);
});

test('stock file handlers only accept formats the stock importer can actually read', () => {
  assert.ok(Array.isArray(windows.file_handlers) && windows.file_handlers.length > 0);
  const stockHandler = windows.file_handlers.find(item => item.action === '/app?tab=stock');
  assert.ok(stockHandler);
  const accept = Object.values(stockHandler.accept || {}).flat();
  assert.ok(accept.includes('.csv'));
  assert.ok(accept.includes('.xlsx'));
  assert.ok(!accept.includes('.xls'));
  assert.match(stock, /Choose a CSV or XLSX file/);
});

test('incoming Windows stock-file launches are handed to the existing review flow', () => {
  assert.match(app, /launchQueue\.setConsumer/);
  assert.match(app, /ihotel-stock-file-launch/);
  assert.match(stock, /ihotel-stock-file-launch/);
});

test('workspace and public entry points register a root-scoped service worker early', () => {
  const appHtml = read('app.html');
  const landingHtml = read('index.html');
  const registration = read('pwa-register.js');
  assert.match(appHtml, /<script defer src="\\/pwa-register\\.js"><\\/script>/);
  assert.match(landingHtml, /<script defer src="\\/pwa-register\\.js"><\\/script>/);
  assert.match(registration, /navigator\\.serviceWorker\\.register\\(['"]\\/sw\\.js['"], \\{ scope: ['"]\\/['"] \\}\\)/);
  assert.match(app, /window\\.\\_\\_ihotelServiceWorkerReady/);
});

test('stock file launch is preview-only until a signed-in hotel operator confirms import', () => {
  assert.match(app, /review\\.click\\(\\)/);
  assert.match(stock, /Confirm and add all/);
  assert.match(stock, /import_hotel_stock/);
  assert.match(app, /file\\.size > 1048576/);
});
