import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const stock = readFileSync(new URL('../stock-feature.js', import.meta.url), 'utf8');
const mainSource = readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const backgrounds = readFileSync(new URL('../admin-backgrounds.js', import.meta.url), 'utf8');

test('admin app scripts are deferred and the main application runs as an external ordered script', () => {
  const scripts = [...app.matchAll(/<script\b([^>]*)>/gi)].map(match => match[1]);
  const external = scripts.filter(attrs => /\bsrc=/.test(attrs));
  assert.ok(external.length > 0);
  assert.ok(external.every(attrs => /\bdefer\b/.test(attrs)), 'every external script should be deferred');
  assert.match(app, /<script\s+defer\s+src=["']\/app-main\.js["']><\/script>/);
  assert.doesNotMatch(app, /<script>\s*if \('serviceWorker'/);
  assert.ok(main.length > 100000, 'the application entry point should be preserved after extraction');
});

test('the 900 KB Excel workbook engine is loaded only when an XLSX file is opened', () => {
  assert.doesNotMatch(app, /<script[^>]+src=["']exceljs\.min\.js["']/i);
  assert.match(stock, /async function ensureExcelJS\(/);
  assert.match(stock, /await ensureExcelJS\(\)/);
  assert.match(stock, /exceljs\.min\.js/);
});

const serviceWorker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
test('repeat admin visits cache the application shell scripts without preloading the Excel workbook engine', () => {
  assert.ok(serviceWorker.includes('/hotel-rotation.webp'));
  assert.ok(serviceWorker.includes('/app-main.js'));
  assert.ok(serviceWorker.includes('/supabase-js-2.49.10.min.js'));
  assert.ok(!serviceWorker.includes('/qrcode.js'));
  assert.ok(!serviceWorker.includes('exceljs.min.js'));
});

test('the QR generator is downloaded only when a table QR is requested', () => {
  assert.ok(!app.includes('src="qrcode.js"'));
  assert.match(mainSource, /function ensureQRCode\(/);
  assert.match(mainSource, /await Promise\.all\(\[ensureQRCode\(\),ensureHotelLogo\(property\.id\)\]\)/);
});

test('workspace startup reuses the first hotel query unless an invitation was actually claimed', () => {
  const load = mainSource.match(/async function load\(\)[\s\S]*?\n\nfunction setup\(\)/)?.[0] || '';
  assert.match(load, /let list=preRead\.data\|\|\[\]/);
  assert.match(load, /if\(Number\(claimed\.data\)>0\)/);
  assert.match(load, /let refreshed=await db\.from\('hotels'\)\.select\('id,owner_id,name,mode,suspended_at,billing_blocked_at'\)/);
});

test('hotel logo data is excluded from the blocking workspace query and loaded on demand', () => {
  assert.match(mainSource, /select\('id,owner_id,name,mode,suspended_at,billing_blocked_at'\)/);
  assert.match(mainSource, /async function ensureHotelLogo\(/);
  assert.match(mainSource, /await ensureHotelLogo\(/);
});

test('admin wallpaper uses the optimized 1280px sprite instead of the 5 MB original', () => {
  assert.match(backgrounds, /\/hotel-rotation\.webp/);
  assert.doesNotMatch(backgrounds, /assets\/backgrounds\/hotel-rotation\.webp/);
  assert.ok(serviceWorker.includes('/hotel-rotation.webp'));
  assert.ok(!serviceWorker.includes('/assets/backgrounds/hotel-rotation.webp'));
});

test('large feature modules are not downloaded in the first application shell', () => {
  for (const path of ['/super-admin.js','/stock-sheet.js','/stock-feature.js','/assistant-panel.js','/room-workflow.js','/care-panel.js','/care-staff.js','/floor-plan.js','/attention-panel.js','/zone-panel.js','/distribution-panel.js','/team-chat.js','/payment-ui.js']) {
    assert.ok(!app.includes('src="' + path + '"'), path + ' should be loaded on demand');
  }
  assert.match(mainSource, /async function ensureFeatureScripts/);
  assert.match(mainSource, /FEATURE_SCRIPTS_BY_TAB/);
});

test('feature scripts are cached on first use without being precached at installation', () => {
  assert.match(serviceWorker, /const LAZY_STATIC = \[/);
  assert.match(serviceWorker, /LAZY_STATIC\.includes\(url\.pathname\)/);
  const staticStart = serviceWorker.indexOf('const STATIC = [');
  const staticEnd = serviceWorker.indexOf('];', staticStart);
  const installAssets = serviceWorker.slice(staticStart, staticEnd + 2);
  for (const path of ['/team-chat.js','/floor-plan.js','/distribution-panel.js','/payment-ui.js','/attention-panel.js','/zone-panel.js']) {
    assert.ok(!installAssets.includes("'" + path + "'"), path + ' should not be precached on first install');
  }
});
