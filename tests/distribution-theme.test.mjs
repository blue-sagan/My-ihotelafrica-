import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const distribution = readFileSync(new URL('../distribution-panel.js', import.meta.url), 'utf8');

test('Distribution workspace restores a light white overlay without changing other tabs', () => {
  assert.match(distribution, /\.dp\{[^}]*--paper:\s*rgba\(255,255,255,\s*\.88\)/s);
  assert.match(distribution, /\.dp\{[^}]*background:\s*var\(--paper\)/s);
  assert.doesNotMatch(distribution, /body\.workspace-mode\s*\{[^}]*background:\s*rgba\(255,255,255,\s*\.88\)/s);
});
