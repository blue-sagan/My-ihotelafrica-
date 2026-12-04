import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const ignored = readFileSync(new URL('../.assetsignore', import.meta.url), 'utf8');
const worker = readFileSync(new URL('../seo-worker.js', import.meta.url), 'utf8');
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

test('development, database and test files are excluded from public assets', () => {
  for (const pattern of ['/tests/', '/supabase/', '/.github/', '/node_modules/', '/seo-worker.js']) {
    assert.ok(ignored.includes(pattern), `Missing asset exclusion: ${pattern}`);
  }
});

test('deployed SEO middleware still proxies the static asset binding', () => {
  assert.match(worker, /env\.ASSETS\.fetch\(request\)/);
  assert.match(worker, /robots\.txt/);
  assert.match(worker, /sitemap\.xml/);
});

test('GitHub deployment runs tests before deploying with protected secrets', () => {
  assert.ok(workflow.indexOf('npm test') < workflow.indexOf('wrangler@4.148.0 deploy'));
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
});


test('public software schema advertises all three Kenyan monthly subscription tiers', () => {
  assert.ok(worker.includes('AggregateOffer'));
  assert.ok(worker.includes('priceCurrency'));
  assert.ok(worker.includes('lowPrice'));
  assert.ok(worker.includes('highPrice'));
  assert.ok(worker.includes('offerCount'));
  assert.ok(worker.includes('Starter'));
  assert.ok(worker.includes('Pro / Growth'));
  assert.ok(worker.includes('Enterprise / Plus'));
  assert.ok(worker.includes('1200'));
  assert.ok(worker.includes('2000'));
  assert.ok(worker.includes('2700'));
});
