import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const ignored = readFileSync(new URL('../.assetsignore', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../seo-worker.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('../seo-worker-core.js', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');

test('Cloudflare deploy targets the existing iHotel Worker and hostname', () => {
  assert.equal(config.name, 'ihotelafrica');
  assert.equal(config.main, './seo-worker.js');
  assert.equal('routes' in config, false, 'leave the existing custom-domain attachment untouched');
});

test('Cloudflare static assets preserve the production routing contract', () => {
  assert.equal(config.assets.directory, '.');
  assert.equal(config.assets.binding, 'ASSETS');
  assert.equal(config.assets.run_worker_first, true);
  assert.equal(config.assets.html_handling, 'auto-trailing-slash');
  assert.equal(config.assets.not_found_handling, '404-page');
});

test('development, database, runtime and test files are excluded from public assets', () => {
  for (const pattern of ['/tests/', '/supabase/', '/.github/', '/node_modules/', '/seo-worker.js', '/seo-worker-core.js', '/chat-room.js']) {
    assert.ok(ignored.includes(pattern), `Missing asset exclusion: ${pattern}`);
  }
});

test('deployed SEO middleware still proxies static assets and serves SEO endpoints', () => {
  assert.match(worker, /seo-worker-core\.js/);
  assert.match(core, /env\.ASSETS\.fetch\(request\)/);
  assert.match(core, /robots\.txt/);
  assert.match(core, /sitemap\.xml/);
});

test('team chat runtime bindings and migration are preserved', () => {
  assert.deepEqual(config.durable_objects.bindings, [{name:'CHAT_ROOM',class_name:'ChatRoom'}]);
  assert.deepEqual(config.migrations, [{tag:'chat-v1',new_sqlite_classes:['ChatRoom']}]);
  assert.deepEqual(config.r2_buckets, [{binding:'CHAT_ATTACHMENTS',bucket_name:'ihotel-chat-attachments'}]);
  assert.match(core, /\/api\/chat\/presence\/ticket/);
  assert.match(core, /\/api\/chat\/presence\/ws/);
  assert.match(core, /\/api\/chat\/attachments/);
});

test('GitHub deployment runs tests before deploying with protected secrets', () => {
  assert.ok(workflow.indexOf('npm test') < workflow.indexOf('wrangler@4.148.0 deploy'));
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
});

test('public software schema advertises the published Kenyan monthly subscription price', () => {
  assert.match(core, /priceCurrency/);
  assert.match(core, /1200/);
  assert.match(core, /schema\.org\/InStock/);
});

test('temporary Wrangler build output is excluded from public static assets', () => {
  assert.ok(ignored.includes('/.wrangler/'));
});

test('CI checks syntax for browser modules as well as the Cloudflare Worker', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  for (const file of ['app-main.js','command-centre.js','stock-sheet.js','stock-feature.js','rust-performance.js','payment-ui.js','super-admin.js','seo-worker.js','seo-worker-core.js']) {
    assert.ok(ci.includes('node --check ' + file), 'CI must syntax-check ' + file);
  }
});
