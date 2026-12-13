import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';

const source = readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');

test('the admin application entrypoint parses as a classic browser script', () => {
  assert.doesNotThrow(() => new Script(source, { filename: 'app-main.js' }));
});
