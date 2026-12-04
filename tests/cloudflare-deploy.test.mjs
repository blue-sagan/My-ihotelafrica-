import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const ignored = readFileSync(new URL('../.assetsignore', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../seo-worker.js', import.meta.url), 'utf8');
const workerCore = readFileSync(new URL('../seo-worker-core.js', import.meta.url), 'utf8');
const chatRoom = readFileSync(new URL('../chat-room.js', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');

test('Cloudflare deploy targets the existing iHotel Worker and hostname', () => {
  assert.equal(config.name, 'ihotelafrica');
  assert.equal(config.main, './seo-worker.js');
  assert.equal('routes' in config, false, 'leave the existing custom-domain attachment untouched');
  assert.deepEqual(config.durable_objects.bindings, [{ name: 'CHAT_ROOM', class_name: 'ChatRoom' }]);
  assert.equal(config.migrations[0].tag, 'chat-v1');
  assert.deepEqual(config.migrations[0].new_sqlite_classes, ['ChatRoom']);
  assert.deepEqual(config.r2_buckets, [{ binding: 'CHAT_ATTACHMENTS', bucket_name: 'ihotel-chat-attachments' }]);
});

test('Cloudflare static assets preserve the production routing contract', () => {
  assert.equal(config.assets.directory, '.');
  assert.equal(config.assets.binding, 'ASSETS');
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.assets.html_handling, 'auto-trailing-slash');
  assert.equal(config.assets.not_found_handling, '404-page');
});

test('development, database and test files are excluded from public assets', () => {
  for (const pattern of ['/tests/', '/supabase/', '/.github/', '/node_modules/', '/seo-worker.js', '/seo-worker-core.js', '/chat-room.js']) {
    assert.ok(ignored.includes(pattern), `Missing asset exclusion: ${pattern}`);
  }
});

test('deployed SEO middleware still proxies the static asset binding', () => {
  assert.match(worker, /import \{ ChatRoom \} from '\.\/chat-room\.js'/);
  assert.match(worker, /export \{ ChatRoom \}/);
  assert.match(workerCore, /env\.ASSETS\.fetch\(request\)/);
  assert.match(workerCore, /robots\.txt/);
  assert.match(workerCore, /sitemap\.xml/);
  assert.match(workerCore, /handleChatTicket/);
  assert.match(chatRoom, /export class ChatRoom extends DurableObject/);
});

test('GitHub deployment runs tests before deploying with protected secrets', () => {
  assert.ok(workflow.indexOf('npm test') < workflow.indexOf('wrangler@4.148.0 deploy'));
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
});


test('public software schema advertises all three Kenyan monthly subscription tiers', () => {
  assert.ok(workerCore.includes('AggregateOffer'));
  assert.ok(workerCore.includes('priceCurrency'));
  assert.ok(workerCore.includes('lowPrice'));
  assert.ok(workerCore.includes('highPrice'));
  assert.ok(workerCore.includes('offerCount'));
  assert.ok(workerCore.includes('Starter'));
  assert.ok(workerCore.includes('Pro / Growth'));
  assert.ok(workerCore.includes('Enterprise / Plus'));
  assert.ok(workerCore.includes('1200'));
  assert.ok(workerCore.includes('2000'));
  assert.ok(workerCore.includes('2700'));
});


test('Cloudflare production workflow requires full frontend and Worker syntax checks before deploy', () => {
  const deploy = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');
  assert.match(deploy, /node --check hotel-enterprise\.js/);
  assert.match(deploy, /node --check hotel-shifts\.js/);
  assert.match(deploy, /node scripts\/check-app-inline\.mjs/);
  assert.ok(deploy.indexOf('Run project tests') < deploy.indexOf('Deploy Worker and static assets'));
  assert.ok(deploy.indexOf('Validate Worker source') < deploy.indexOf('Deploy Worker and static assets'));
});
