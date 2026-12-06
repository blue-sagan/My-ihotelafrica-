import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const worker = readFileSync(new URL('../seo-worker-core.js', import.meta.url), 'utf8');
const widget = readFileSync(new URL('../public-assistant.js', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');

test('public AI chat is mounted on landing and sign-in pages', () => {
  assert.match(landing, /public-assistant\.js/);
  assert.match(app, /public-assistant\.js/);
});

test('public assistant calls only the dedicated public endpoint and never the hotel assistant', () => {
  assert.match(widget, /\/api\/public-assistant/);
  assert.doesNotMatch(widget, /hotel-assistant|hotel_id|access_token|db\.auth/);
});

test('public assistant endpoint uses Workers AI without querying hotel data', () => {
  assert.match(worker, /handlePublicAssistant/);
  assert.match(worker, /env\.AI\.run/);
  assert.match(worker, /public-assistant/);
  const start = worker.indexOf('async function handlePublicAssistant');
  const end = worker.indexOf('export default', start);
  const handler = worker.slice(start, end);
  assert.doesNotMatch(handler, /CHAT_SUPABASE|hotel_id|hotel_chat_channels|Authorization/);
  assert.match(handler, /hotel data|guest records|sales|stock/i);
});

test('Cloudflare Worker has a Workers AI binding for public customer care', () => {
  assert.match(config, /"binding"\s*:\s*"AI"/);
});

test('floating support controls are removed from landing and login surfaces', () => {
  assert.doesNotMatch(landing, /support-widget\.js|data-melyqra-support/);
  assert.doesNotMatch(app, /support-widget\.js|data-melyqra-support/);
});
