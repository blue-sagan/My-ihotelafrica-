import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const exists = (path) => existsSync(new URL(path, root));

const manifests = ['manifest.webmanifest', 'manifest.windows.webmanifest'].map(path => ({
  path,
  manifest: JSON.parse(read(path))
}));

test('both iHotel manifests expose real workflows as install shortcuts', () => {
  for (const { manifest } of manifests) {
    const shortcuts = manifest.shortcuts || [];
    assert.ok(shortcuts.length >= 3);
    for (const route of ['/app?tab=orders', '/app?tab=rooms', '/app?tab=stock']) {
      assert.ok(shortcuts.some(item => item.url === route), `Missing shortcut: ${route}`);
    }
  }
});

test('manifest file handlers match the existing stock importer file formats', () => {
  for (const { manifest } of manifests) {
    const handlers = manifest.file_handlers || [];
    const stock = handlers.find(item => item.action === '/app?tab=stock');
    assert.ok(stock, 'Stock import handler is missing');
    assert.ok(stock.accept['text/csv']?.includes('.csv'));
    assert.ok(stock.accept['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']?.includes('.xlsx'));
  }
  const main = read('app-main.js');
  const stock = read('stock-feature.js');
  assert.match(main, /launchQueue\.setConsumer/);
  assert.match(main, /ihotel:stock-files/);
  assert.match(stock, /ihotel:stock-files/);
  assert.match(stock, /readStockFile\(/);
  assert.match(stock, /Confirm and add all/);
});

test('PWA launch, protocol and share routes stay inside the iHotel scope', () => {
  for (const { manifest } of manifests) {
    assert.equal(manifest.launch_handler?.client_mode, 'navigate-existing');
    assert.ok(manifest.protocol_handlers?.some(item => item.protocol === 'web+ihotel' && item.url === '/app?protocol=%s'));
    assert.equal(manifest.share_target?.action, '/new-note');
    assert.equal(manifest.share_target?.method, 'GET');
    assert.deepEqual(manifest.share_target?.params, { title: 'title', text: 'text', url: 'url' });
    assert.equal(manifest.note_taking?.new_note_url, '/new-note');
    assert.ok(manifest.scope === '/');
  }
  assert.ok(exists('new-note.html'));
  const note = read('new-note.html');
  assert.match(note, /localStorage/);
  assert.match(note, /history\.replaceState/);
  assert.match(note, /device-local/i);
  assert.doesNotMatch(note, /supabase|fetch\s*\(/i);
});

test('Windows manifest offers Edge sidebar, overlay and tabbed display enhancements', () => {
  const manifest = JSON.parse(read('manifest.windows.webmanifest'));
  assert.ok(manifest.edge_side_panel && manifest.edge_side_panel.preferred_width >= 376);
  assert.ok(manifest.display_override.includes('window-controls-overlay'));
  assert.ok(manifest.display_override.includes('tabbed'));
  assert.ok(manifest.display_override.includes('standalone'));
});

test('Windows manifest defines a privacy-safe, actionable Widgets Board quick-actions widget', () => {
  const manifest = JSON.parse(read('manifest.windows.webmanifest'));
  const widget = manifest.widgets?.find(item => item.tag === 'ihotel-quick-actions');
  assert.ok(widget);
  assert.equal(widget.auth, false);
  assert.ok(widget.ms_ac_template);
  assert.ok(widget.data);
  assert.ok(widget.screenshots?.length);
  assert.ok(exists('widgets/quick-actions-template.json'));
  assert.ok(exists('widgets/quick-actions-data.json'));
  assert.ok(exists('pwa-assets/widget-quick-actions.png'));
  const widgetImage = readFileSync(new URL('pwa-assets/widget-quick-actions.png', root));
  assert.deepEqual([...widgetImage.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(widgetImage.readUInt32BE(16), 600);
  assert.equal(widgetImage.readUInt32BE(20), 400);
  const template = JSON.parse(read('widgets/quick-actions-template.json'));
  assert.ok(template.actions?.some(action => action.verb === 'open-orders'));
  assert.ok(template.actions?.some(action => action.verb === 'open-stock'));
  const worker = read('sw.js');
  assert.match(worker, /addEventListener\(['"]widgetinstall['"]/);
  assert.match(worker, /addEventListener\(['"]widgetuninstall['"]/);
  assert.match(worker, /addEventListener\(['"]widgetclick['"]/);
  assert.match(worker, /updateByTag/);
});

test('service worker performs safe static-cache background and periodic refresh', () => {
  const worker = read('sw.js');
  const main = read('app-main.js');
  assert.match(worker, /ihotel-static-v33/);
  assert.match(worker, /addEventListener\(['"]sync['"]/);
  assert.match(worker, /addEventListener\(['"]periodicsync['"]/);
  assert.match(worker, /refreshPublicAssetCache/);
  assert.match(worker, /addEventListener\(['"]push['"]/);
  assert.match(worker, /addEventListener\(['"]notificationclick['"]/);
  assert.match(main, /registration\.sync\.register/);
  assert.match(main, /registration\.periodicSync\.register/);
  assert.match(main, /periodic-background-sync/);
});

test('offline navigation falls back to the cached public app shell without caching private API responses', () => {
  const worker = read('sw.js');
  assert.ok(worker.includes("const appPath = url.pathname === '/app.html' ? '/app' : url.pathname"));
  assert.ok(worker.includes("cache.match(appPath)"));
  assert.match(worker, /cache\.match\(['"]\/offline\.html['"]\)/);
  assert.match(worker, /request\.method !== ['"]GET['"]/);
  assert.match(worker, /STATIC\.includes\(url\.pathname\)/);
  assert.match(worker, /manifest\.windows\.webmanifest/);
  assert.match(worker, /pwa-assets\/desktop\.png/);
  assert.match(worker, /pwa-assets\/mobile\.png/);
  assert.match(worker, /\/new-note/);
  assert.match(read('tests/performance-loading.test.mjs'), /ihotel-static-v33/);
});

test('stock files opened from Windows receive a preview and explicit human confirmation', () => {
  const main = read('app-main.js');
  const stock = read('stock-feature.js');
  assert.match(main, /launchQueue\.setConsumer/);
  assert.match(main, /\.getFile\(\)/);
  assert.match(main, /ihotelPendingStockFiles/);
  assert.match(stock, /ihotelPendingStockFiles/);
  assert.match(stock, /Review spreadsheet/);
  assert.match(stock, /Confirm and add all/);
  assert.doesNotMatch(stock, /submitPending\(\);\s*\/\/ auto-import/);
});
