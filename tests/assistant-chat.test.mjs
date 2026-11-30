import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../assistant-panel.js', import.meta.url), 'utf8');

test('iHotel AI is directly reachable from each supported staff workspace navigation', () => {
  const dashboard = html.match(/const dining=hotel\.mode[\s\S]*?;if\(tab!=='assistant'/)?.[0] || '';
  assert.equal((dashboard.match(/\['assistant','iHotel AI'\]/g) || []).length, 3);
});

test('chat sends the active authenticated session and selected hotel to the server', () => {
  assert.match(chat, /db\.auth\.getSession\(\)/);
  assert.match(chat, /Authorization:'Bearer '\+active\.access_token/);
  assert.match(chat, /hotel_id:hotelId/);
  assert.match(chat, /db\.functions\.invoke\('hotel-assistant'/);
});

test('chat handles missing replies, request timeouts, and exposes retry', () => {
  assert.match(chat, /setTimeout\(\(\)=>controller\.abort\(\),80000\)/);
  assert.match(chat, /!result\.data\?\.answer/);
  assert.match(chat, /retry\.onclick=\(\)=>/);
});

test('chat output and source figures are rendered as text, not injected HTML', () => {
  assert.match(chat, /content\.textContent=text/);
  assert.match(chat, /source\.textContent=JSON\.stringify/);
});
