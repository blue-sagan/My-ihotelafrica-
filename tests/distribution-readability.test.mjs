import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const distribution = readFileSync(new URL('../distribution-panel.js', import.meta.url), 'utf8');

test('long labels and values can wrap inside the Distribution panel', () => {
  assert.match(distribution, /\.dp :where\([^}]*overflow-wrap:\s*anywhere/s);
  assert.match(distribution, /\.dp \.row\s*>\s*\*[^}]*min-width:\s*0/s);
});

test('status pills and tags wrap rather than forcing text onto one line', () => {
  assert.match(distribution, /\.dp \.pill\s*\{[^}]*white-space:\s*normal/s);
  assert.match(distribution, /\.dp \.tag\s*\{[^}]*white-space:\s*normal/s);
});

test('progress steps use shrinkable columns so labels stay inside the panel', () => {
  assert.match(distribution, /\.dp \.steps\s*\{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(distribution, /\.dp \.step\s*\{[^}]*min-width:\s*0/s);
});

test('table headings can wrap and horizontal tables stay within their scroll region', () => {
  assert.match(distribution, /\.dp th\s*\{[^}]*white-space:\s*normal/s);
  assert.match(distribution, /\.dp \.scroll\s*\{[^}]*max-width:\s*100%/s);
});

test('buttons wrap long labels instead of clipping them on narrow screens', () => {
  assert.match(distribution, /\.dp button\s*\{[^}]*white-space:\s*normal/s);
});
