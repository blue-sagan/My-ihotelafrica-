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

test('hotel photography remains clearly visible behind admin content', () => {
  assert.match(css, /linear-gradient\(115deg,\s*rgba\(246,247,241,\.4[0-9]\)/);
  assert.match(css, /linear-gradient\(rgba\(246,247,241,\.5[0-9]\)/);
});
