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
  assert.match(read('.assetsignore'), /^\\/downloads\\/ihotel-windows-preview\\.exe$/m);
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
