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
  assert.doesNotMatch(css, /body\.ih-admin-background-enabled::before[^}]*filter:\s*blur\(/s);
});

test('workspace and platform white surfaces use a readable glass treatment', () => {
  assert.match(css, /backdrop-filter:\s*blur\(14px\)\s+saturate\(140%\)/);
  assert.match(css, /rgba\(255,255,255,\s*\.62\)/);
  assert.match(css, /\.workspace-mode \.panel/);
  assert.match(css, /\.auth\.panel/);
  assert.match(css, /#overview-counts \.cc-card/);
  assert.match(css, /#app \.sa-head/);
  assert.match(css, /#app \.tc-shell/);
});

test('workspace and sign-in text and form controls use darker foreground colors on glass', () => {
  assert.match(css, /\.auth\.panel :is\(h1,h2,p,label,small,span,strong\)/);
  assert.match(css, /color:\s*#17251f\s*!important/);
  assert.match(css, /color:\s*#34463d\s*!important/);
  assert.match(css, /background:\s*rgba\(255,255,255,\s*\.72\)\s*!important/);
});

test('hotel background uses the optimized sprite instead of the multi-megabyte original', () => {
  const sprite = readFileSync(new URL('../hotel-rotation.webp', import.meta.url));
  assert.ok(sprite.length > 40_000 && sprite.length < 100_000, `Expected optimized 63 KB sprite, got ${sprite.length} bytes`);
  const rotator = readFileSync(new URL('../admin-backgrounds.js', import.meta.url), 'utf8');
  assert.ok(rotator.includes('/hotel-rotation.webp'));
  assert.ok(!rotator.includes('/assets/backgrounds/hotel-rotation.webp'));
});

test('workspace drawer has no legacy slide-in animation in the page shell', () => {
  assert.doesNotMatch(html, /@keyframes\s+workspace-slide-in/);
  assert.doesNotMatch(html, /animation:\s*workspace-slide-in/);
});
