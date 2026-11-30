import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../admin-backgrounds.css', import.meta.url), 'utf8');

test('admin pages load the five-minute hotel background rotator', () => {
  assert.ok(html.includes('admin-backgrounds.js'));
  const rotator = readFileSync(new URL('../admin-backgrounds.js', import.meta.url), 'utf8');
  assert.ok(rotator.includes('300000'));
  assert.ok(rotator.includes('--ih-admin-wallpaper'));
  assert.ok(rotator.includes('hotel-rotation.webp'));
  assert.ok(rotator.includes('columns = 4'));
});

test('hotel background layer stays behind content and preserves green navigation', () => {
  assert.ok(css.includes('body.ih-admin-background-enabled::before'));
  assert.ok(css.includes('body.ih-admin-background-enabled.workspace-mode header'));
  assert.ok(css.includes('pointer-events: none'));
  assert.ok(css.includes('background: #142c25'));
});

test('hotel photography is shown without a white wash layer', () => {
  assert.match(css, /background-image:\s*var\(--ih-admin-wallpaper\);/);
  assert.doesNotMatch(css, /linear-gradient\(/);
});

test('admin background panels do not blur the hotel photographs', () => {
  assert.doesNotMatch(css, /backdrop-filter:\s*blur\(/);
});

test('hotel background sprite is delivered with high-quality image data', () => {
  const sprite = readFileSync(new URL('../assets/backgrounds/hotel-rotation.webp', import.meta.url));
  assert.ok(sprite.length > 1_000_000, `Expected high-resolution hotel background sprite, got ${sprite.length} bytes`);
});

test('workspace drawer has no legacy slide-in animation in the page shell', () => {
  assert.doesNotMatch(html, /@keyframes\s+workspace-slide-in/);
  assert.doesNotMatch(html, /animation:\s*workspace-slide-in/);
});
