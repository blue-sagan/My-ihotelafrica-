import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const exists = path => existsSync(new URL(path, root));
const normal = JSON.parse(read('manifest.webmanifest'));
const windows = JSON.parse(read('manifest.windows.webmanifest'));
const worker = read('sw.js');
const app = read('app-main.js');

test('both iHotel manifests declare a same-origin custom protocol handler', () => {
  for (const manifest of [normal, windows]) {
    assert.ok(manifest.protocol_handlers?.some(item =>
      item.protocol === 'web+ihotel' && item.url === '/app?protocol=%s'
    ));
  }
  assert.match(app, /protocolUrl\.protocol\s*===\s*['"]web\+ihotel:/);
  assert.match(app, /allowedTabs\.has\(protocolTab\)/);
});

test('both iHotel manifests share content into the device-local quick-note page', () => {
  for (const manifest of [normal, windows]) {
    assert.deepEqual(manifest.share_target, {
      action: '/new-note',
      method: 'GET',
      params: { title: 'title', text: 'text', url: 'url' }
    });
    assert.deepEqual(manifest.note_taking, { new_note_url: '/new-note' });
  }
  assert.ok(exists('new-note.html'));
  const note = read('new-note.html');
  assert.match(note, /localStorage/);
  assert.match(note, /history\.replaceState/);
  assert.match(note, /Device-local notes/);
  assert.match(note, /Shared content is ready/);
  assert.match(note, /https?:/);
  assert.doesNotMatch(note, /supabase|fetch\s*\(/i);
});

test('the Windows Widgets Board card is public, actionable and has a valid screenshot', () => {
  const widget = windows.widgets?.find(item => item.tag === 'ihotel-quick-actions');
  assert.ok(widget);
  assert.equal(widget.auth, false);
  assert.ok(widget.name && widget.description && widget.template);
  assert.equal(widget.ms_ac_template, '/widgets/quick-actions-template.json');
  assert.equal(widget.data, '/widgets/quick-actions-data.json');
  assert.ok(widget.screenshots?.some(item =>
    item.src === '/pwa-assets/widget-quick-actions.png' && item.sizes === '600x400' && item.platform === 'Windows' && item.type === 'image/png'
  ));
  assert.ok(widget.icons?.some(item => item.src === '/icons/icon-192.png'));
  assert.ok(exists('widgets/quick-actions-template.json'));
  assert.ok(exists('widgets/quick-actions-data.json'));
  const template = JSON.parse(read('widgets/quick-actions-template.json'));
  const data = JSON.parse(read('widgets/quick-actions-data.json'));
  assert.ok(template.actions?.some(action => action.verb === 'open-dashboard'));
  assert.ok(template.actions?.some(action => action.verb === 'open-orders'));
  assert.ok(template.actions?.some(action => action.verb === 'open-stock'));
  assert.equal(data.brand, 'iHotel Africa');
  assert.match(data.description, /Sign in/);
  assert.doesNotMatch(JSON.stringify(data), /guest_email|reservation_id|room_number|hotel_id|access_token|auth_token/i);

  const png = readFileSync(new URL('pwa-assets/widget-quick-actions.png', root));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 600);
  assert.equal(png.readUInt32BE(20), 400);
  assert.ok(png.includes(Buffer.from('IEND')), 'PNG must contain the IEND terminator');
});

test('the service worker caches the note route and public widget resources only', () => {
  assert.match(worker, /ihotel-static-v35/);
  for (const path of [
    '/new-note', '/widgets/quick-actions-template.json',
    '/widgets/quick-actions-data.json', '/pwa-assets/widget-quick-actions.png'
  ]) assert.ok(worker.includes(path), `Missing static PWA resource: ${path}`);
  assert.match(worker, /path === '\/new-note'/);
  assert.match(worker, /addEventListener\(['"]widgetinstall['"]/);
  assert.match(worker, /addEventListener\(['"]widgetresume['"]/);
  assert.match(worker, /addEventListener\(['"]widgetuninstall['"]/);
  assert.match(worker, /addEventListener\(['"]widgetclick['"]/);
  assert.match(worker, /updateByTag/);
  assert.match(worker, /openIHotelWidgetRoute/);
  assert.match(worker, /getByTag\?\.\(WIDGET_TAG\)/);
  assert.match(worker, /Keep already-installed Widgets Board instances rendered/);
  assert.match(read('app.html'), /display-mode: window-controls-overlay/);
  assert.match(read('app.html'), /titlebar-area-height/);
});
