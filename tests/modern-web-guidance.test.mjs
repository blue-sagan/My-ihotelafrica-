import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [admin, attention, attentionPreview, distribution] = await Promise.all([
  readFile(new URL('../super-admin.js', import.meta.url), 'utf8'),
  readFile(new URL('../attention-panel.js', import.meta.url), 'utf8'),
  readFile(new URL('../attention-preview.html', import.meta.url), 'utf8'),
  readFile(new URL('../distribution-preview.html', import.meta.url), 'utf8'),
]);

test('text search Enter shortcuts do not intercept IME composition', () => {
  const enterHandlers = admin.match(/(?:search|accountSearch)\.onkeydown\s*=\s*function\s*\(e\)\s*\{[\s\S]*?\};/g) ?? [];
  const searchHandlers = enterHandlers.filter(handler => /e\.key\s*===\s*['"]Enter['"]/.test(handler));
  assert.equal(searchHandlers.length, 2);
  for (const handler of searchHandlers) {
    assert.match(handler, /e\.isComposing/);
    assert.match(handler, /e\.keyCode\s*!==\s*229/);
  }
});

test('attention queues use non-mutating modern array sorting', () => {
  for (const source of [attention, attentionPreview]) {
    assert.match(source, /rows\.toSorted\(/);
    assert.doesNotMatch(source, /\[\.\.\.rows\]\.sort\(/);
  }
});

test('clearing rendered preview content avoids HTML parsing', () => {
  assert.match(attention, /mount\.replaceChildren\(\)/);
  assert.match(attentionPreview, /mount\.replaceChildren\(\)/);
  assert.match(distribution, /root\.replaceChildren\(\)/);
  assert.doesNotMatch(attention, /mount\.innerHTML\s*=\s*['"]['"]/);
  assert.doesNotMatch(attentionPreview, /mount\.innerHTML\s*=\s*['"]['"]/);
  assert.doesNotMatch(distribution, /root\.innerHTML\s*=\s*['"]['"]/);
});
