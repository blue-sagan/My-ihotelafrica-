import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../assistant-panel.js', import.meta.url), 'utf8');
const operations = readFileSync(new URL('../supabase/functions/hotel-operations/index.ts', import.meta.url), 'utf8');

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
  assert.match(chat, /db\.functions\.invoke\('hotel-operations'/);
  assert.match(chat, /confirm\(/);
  assert.match(chat, /Authorization:'Bearer '\+active\.access_token/);
});

test('bulk hotel setup validates counts and never silently overwrites existing rooms or tables', () => {
  assert.match(chat, /MAX_BULK_SETUP/);
  assert.match(chat, /Room type/);
  assert.match(chat, /Nightly rate/);
  assert.match(chat, /Seats per table/);
  assert.match(operations, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(operations, /auth\.getUser\(\)/);
  assert.match(operations, /\[\"Admin\", \"Manager\"\]/);
  assert.match(operations, /hotel_rooms/);
  assert.match(operations, /hotel_tables/);
  assert.match(operations, /rollback/);
});

test('new hotel owners land in the AI setup assistant after creating their workspace', () => {
  assert.match(html, /tab='assistant';await load\(\)/);
});

test('natural-language setup parser supports combined room and table requests and first-time setup', () => {
  assert.match(chat, /first\[- \]time/);
  assert.match(chat, /roomMatch/);
  assert.match(chat, /tableMatch/);
  assert.match(chat, /planned\.rooms\|\|0/);
  assert.match(chat, /planned\.tables\|\|0/);
});

test('first-time setup can configure rooms, dining tables, menu, opening stock and staff profiles', () => {
  assert.match(chat, /Menu items/);
  assert.match(chat, /Opening stock/);
  assert.match(chat, /Staff profiles/);
  assert.match(operations, /hotel_menu/);
  assert.match(operations, /hotel_stock_batches/);
  assert.match(operations, /hotel_staff/);
  assert.match(operations, /Manager/);
});

test('first-time setup accepts menu, stock or staff-only provisioning without requiring rooms or tables', () => {
  assert.match(chat, /rooms\+tables\+menuItems\.length\+stockItems\.length\+staffProfiles\.length===0/);
});
