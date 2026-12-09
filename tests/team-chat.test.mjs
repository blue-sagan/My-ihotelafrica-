import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const chat = readFileSync(new URL('../team-chat.js', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/202611300001_hotel_team_chat.sql', import.meta.url), 'utf8');

test('every hotel workspace role has a team chat entry point', () => {
  assert.match(html, /team-chat-shortcut/);
  assert.match(html, /\['team-chat','Team chat'\]/);
  assert.match(html, /tab==='team-chat'/);
});

test('team chat uses the authenticated hotel context and Supabase realtime', () => {
  assert.match(chat, /createClient|db\.channel\(/);
  assert.match(chat, /hotel_id/);
  assert.match(chat, /create_hotel_chat/);
  assert.match(chat, /channel_members/);
  assert.match(chat, /messages/);
});

test('team chat supports group channels, direct messages, and safe text rendering', () => {
  assert.match(chat, /kind.*direct|direct.*kind/);
  assert.match(chat, /textContent/);
  assert.match(chat, /addEventListener\(['"]submit/);
});

test('database enforces hotel membership and channel membership with RLS', () => {
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(migration, /chat_user_in_hotel/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /create_hotel_chat/i);
  assert.match(migration, /supabase_realtime/i);
});

test('messages are scoped to their hotel and cannot be edited by another user', () => {
  assert.match(migration, /sender_id\s*=\s*auth\.uid\(\)/i);
  assert.match(migration, /hotel_id/i);
  assert.match(migration, /CREATE POLICY/i);
});
