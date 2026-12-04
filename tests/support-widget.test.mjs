import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const widget = readFileSync(new URL('../support-widget.js', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');

test('support widget provides accessible contact actions without a third-party account', () => {
  assert.match(widget, /aria-expanded/);
  assert.match(widget, /aria-controls/);
  assert.match(widget, /wa\.me\/254747325843/);
  assert.match(widget, /mailto:ihotelke@gmail\.com/);
  assert.match(widget, /tel:\+254747325843/);
  assert.match(widget, /Escape/);
});

test('support widget is loaded on both the public site and application', () => {
  assert.match(landing, /support-widget\.js/);
  assert.match(app, /support-widget\.js/);
});
