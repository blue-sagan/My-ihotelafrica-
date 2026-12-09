import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const centre = readFileSync(new URL('../command-centre.js', import.meta.url), 'utf8');
test('orders refresh in place without replacing the whole dashboard', () => {
  assert.match(app, /async function refreshOrdersInPlace\(/);
  assert.match(app, /renderOrders\(currentItems\)/);
  assert.match(app, /automatically every 15 seconds/);
});
test('admin overview refreshes periodically and reports last update time', () => {
  assert.match(app, /async function refreshActiveWorkspace\(/);
  assert.match(app, /tab==='overview'.*renderCommandCentre/s);
  assert.match(app, /AUTO_REFRESH_INTERVALS/);
  assert.match(centre, /Updated/);
});
test('auto refresh pauses while hidden or offline and resumes on focus or reconnect', () => {
  assert.match(app, /document\.visibilityState==='visible'/);
  assert.match(app, /navigator\.onLine!==false/);
  assert.match(app, /visibilitychange/);
  assert.match(app, /addEventListener\('online'/);
});
