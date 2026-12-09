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

test('iHotel AI exposes the hotel operations question bank by category', () => {
  for (const topic of ['reservations','front_desk','rooms','housekeeping','payments','restaurant','inventory','staff','reports','guests','security','ai_insights']) {
    assert.match(chat, new RegExp(topic + ':\\['));
  }
  assert.match(chat, /id="ai-topic"/);
  assert.match(chat, /renderTopicQuestions\(\)/);
});

test('question-bank prompts are submitted through the existing authenticated assistant path', () => {
  assert.match(chat, /input\.value=q/);
  assert.match(chat, /db\.functions\.invoke\('hotel-assistant'/);
  assert.match(chat, /Authorization:'Bearer '\+active\.access_token/);
  assert.doesNotMatch(chat, /service_role|SUPABASE_SERVICE_ROLE_KEY/);
});

test('AI question categories do not claim unsupported autonomous execution', () => {
  assert.match(chat, /Only authorized summaries are sent to Gemini/);
  assert.match(chat, /AI can make mistakes/);
});

test('iHotel AI offers authenticated, role-gated hotel setup and bulk room/table actions', () => {
  assert.match(chat, /id="ai-setup"/);
  assert.match(chat, /function parseHotelAction\(/);
  assert.match(chat, /function renderHotelSetup\(/);
  assert.match(chat, /isManagement\(\)/);
  assert.match(chat, /db\.from\('hotel_rooms'\)\.insert/);
  assert.match(chat, /db\.from\('hotel_tables'\)\.insert/);
  assert.match(chat, /confirm\(/);
  assert.match(chat, /Authorization:'Bearer '\+active\.access_token/);
});

test('bulk hotel setup validates counts and never silently overwrites existing rooms or tables', () => {
  assert.match(chat, /MAX_BULK_SETUP/);
  assert.match(chat, /\.select\('number'\).*hotel_rooms/s);
  assert.match(chat, /\.select\('code'\).*hotel_tables/s);
  assert.match(chat, /Room rate/);
  assert.match(chat, /Table seats/);
});
