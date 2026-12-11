import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Windows downloads recommend the current iHotel PWA instead of the legacy EXE', () => {
  const page = read('downloads.html');
  assert.match(page, /Install iHotel on Windows/);
  assert.match(page, /Install this site as an app/);
  assert.match(page, /edge:\/\/apps/);
  assert.doesNotMatch(page, /ihotel-windows-preview\.exe/);
  assert.match(read('.assetsignore'), /^\/downloads\/ihotel-windows-preview\.exe$/m);
});

test('iHotel keeps the secure PWA requirements needed for Windows installation', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const worker = read('sw.js');
  const app = read('app-main.js');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.name && manifest.short_name && manifest.start_url);
  assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));
  assert.match(worker, /self\.addEventListener\('install'/);
  assert.match(app, /serviceWorker\.register\('\/sw\.js'/);
});

test('Windows preview notes no longer direct users to retired Netlify hosting', () => {
  const notes = read('downloads/README.txt');
  assert.doesNotMatch(notes, /ihotel\.netlify\.app/);
  assert.match(notes, /ihotel\.melyqratech\.site/);
});

test('the Windows Store PWA opens the hotel workspace, not the public landing page', () => {
  const appHtml = read('app.html');
  const landingHtml = read('index.html');
  const windowsManifest = JSON.parse(read('manifest.windows.webmanifest'));
  assert.match(appHtml, /<link rel="manifest" href="\/manifest\.windows\.webmanifest">/);
  assert.match(landingHtml, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.equal(windowsManifest.id, '/app');
  assert.equal(windowsManifest.start_url, '/app');
  assert.equal(windowsManifest.scope, '/');
  assert.equal(windowsManifest.name, 'iHotel Africa');
  assert.match(read('downloads.html'), /href="\/app">Open iHotel for Windows/);
});

test('the dedicated Windows manifest is served with the PWA JSON MIME type', () => {
  const headers = read('_headers');
  assert.match(headers, /^\/manifest\.windows\.webmanifest\s*\n\s*Cache-Control: no-cache\s*\n\s*Content-Type: application\/manifest\+json; charset=utf-8/m);
});

test('declared screenshots in both manifests are deployable PNG assets with matching dimensions', () => {
  const manifests = [
    JSON.parse(read('manifest.webmanifest')),
    JSON.parse(read('manifest.windows.webmanifest'))
  ];
  const ignore = read('.assetsignore');
  for (const manifest of manifests) {
    assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 2);
    for (const screenshot of manifest.screenshots) {
      assert.equal(screenshot.type, 'image/png');
      assert.match(screenshot.src, /^\/pwa-assets\/[a-z-]+\.png$/);
      assert.doesNotMatch(ignore, /^\/pwa-assets\//m);
      const file = readFileSync(new URL(`../${screenshot.src.slice(1)}`, import.meta.url));
      assert.deepEqual([...file.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(`${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, screenshot.sizes);
    }
  }
});
