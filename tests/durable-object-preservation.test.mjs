import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../seo-worker.js', import.meta.url), 'utf8');
const chatRoom = readFileSync(new URL('../chat-room.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('../seo-worker-core.js', import.meta.url), 'utf8');

test('Cloudflare Worker continues exporting the existing ChatRoom Durable Object class', () => {
  assert.match(worker, /import\s+\{\s*ChatRoom\s*\}\s+from\s+['"]\.\/chat-room\.js['"]/);
  assert.match(worker, /export\s+\{\s*ChatRoom\s*\}/);
  assert.match(chatRoom, /export\s+class\s+ChatRoom\s+extends\s+DurableObject/);
});

test('ChatRoom retains ticket validation and WebSocket presence handlers', () => {
  assert.match(chatRoom, /CREATE TABLE IF NOT EXISTS chat_tickets/);
  assert.match(chatRoom, /expires_at/);
  assert.match(chatRoom, /webSocketMessage\(socket, message\)/);
  assert.match(chatRoom, /webSocketClose\(socket\)/);
});

test('the deployed request handler keeps routing authenticated chat requests to the Durable Object', () => {
  assert.match(core, /env\.CHAT_ROOM\.idFromName/);
  assert.match(core, /handleChatTicket\(request, env\)/);
  assert.match(core, /handleChatSocket\(request, env\)/);
});
