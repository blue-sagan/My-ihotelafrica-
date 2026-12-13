import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const main = readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const stock = readFileSync(new URL('../stock-feature.js', import.meta.url), 'utf8');
const stockSheet = readFileSync(new URL('../stock-sheet.js', import.meta.url), 'utf8');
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


test('orders use a bounded field projection and deterministic keyset pagination', () => {
  assert.match(mainSource, /const ORDER_PAGE_SIZE\s*=\s*100/);
  assert.match(mainSource, /const ORDER_SELECT\s*=\s*['"]id,table_code,status,created_at,items,total['"]/);
  assert.ok(mainSource.includes("const columns=tab==='orders'?ORDER_SELECT:"));
  assert.match(mainSource, /function loadOlderOrders\(/);
  assert.match(mainSource, /created_at\.lt\./);
  assert.match(mainSource, /created_at\.eq\./);
  assert.match(mainSource, /id\.lt\./);
  assert.match(mainSource, /limit\(ORDER_PAGE_SIZE\)/);
  assert.match(mainSource, /data-load-older/);
});

test('order refresh reads only the newest page and retains already loaded history', () => {
  const refresh = mainSource.match(/async function refreshOrdersInPlace\([\s\S]*?\n}\nfunction bindOrderControls/)?.[0] || '';
  assert.match(refresh, /select\(ORDER_SELECT\)/);
  assert.match(refresh, /limit\(ORDER_PAGE_SIZE\)/);
  assert.match(refresh, /mergeOrderRows\(currentItems/);
  assert.doesNotMatch(refresh, /select\('\*'\)/);
});

test('reports use the operational summary RPC instead of downloading every order row', () => {
  const dashboard = mainSource.match(/async function dashboard\([\s\S]*?\nasync function loadOverviewCounts/)?.[0] || '';
  assert.match(dashboard, /tab==='reports'/);
  assert.match(dashboard, /data:\[\],error:null/);
  assert.match(mainSource, /db\.rpc\('hotel_operational_report'/);
});

test('order and overview background polling use a 30-second cadence', () => {
  assert.match(mainSource, /const AUTO_REFRESH_INTERVALS=\{orders:30000,overview:30000\}/);
  assert.match(mainSource, /setInterval\(refreshActiveWorkspace,30000\)/);
});

test('super-admin initialization does not hold up the normal hotel workspace load', () => {
  const load = mainSource.match(/async function load\(\)[\s\S]*?\n\nfunction setup\(\)/)?.[0] || '';
  assert.match(load, /const superAdminReady=/);
  assert.doesNotMatch(load.slice(0, load.indexOf('if(!list.length)')), /await superAdminReady/);
  assert.match(load, /if\(!list\.length\)\{await superAdminReady/);
});


test('tables and reservation workspace lookups run alongside the primary tab request', () => {
  const dashboard = mainSource.match(/async function dashboard\([\s\S]*?\nasync function loadOverviewCounts/)?.[0] || '';
  assert.match(dashboard, /const \[primaryResult,roomsResult,staffResult,staffUsersResult\]=await Promise\.all\(\[/);
  assert.match(dashboard, /tab==='reservations'\?db\.from\('hotel_rooms'\)/);
  assert.match(dashboard, /tab==='tables'\?db\.from\('hotel_staff'\)/);
  assert.match(dashboard, /if\(roomsResult\.error\)/);
  assert.match(dashboard, /staffResult\.error\?\[\]:\(staffResult\.data\|\|\[\]\)/);
});


test('public and admin entry points warm the Supabase connection before authentication queries', () => {
  const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const projectOrigin = 'https://uckdgzsfsrpjpskybwnp.supabase.co';
  const dnsOrigin = '//uckdgzsfsrpjpskybwnp.supabase.co';
  for (const html of [app, landing]) {
    assert.ok(html.includes('rel="preconnect" href="' + projectOrigin + '" crossorigin'));
    assert.ok(html.includes('rel="dns-prefetch" href="' + dnsOrigin + '"'));
  }
});


test('guest and reservation history load in bounded pages with keyset continuation', () => {
  assert.match(mainSource, /const GENERIC_PAGE_SIZE\s*=\s*100/);
  assert.match(mainSource, /tab==='guests'\|\|tab==='reservations'/);
  assert.match(mainSource, /function loadOlderRecords\(/);
  assert.match(mainSource, /data-load-older-records/);
  assert.match(mainSource, /created_at\.lt\./);
  assert.match(mainSource, /created_at\.eq\./);
  assert.match(mainSource, /limit\(GENERIC_PAGE_SIZE\)/);
});


test('critical admin scripts are discovered in the document head and downloaded during HTML parsing', () => {
  const head = app.slice(0, app.indexOf('</head>'));
  for (const path of ['supabase-js-2.49.10.min.js','/rust-performance.js','command-centre.js','/app-main.js','/admin-backgrounds.js','/public-assistant.js']) {
    assert.ok(head.includes('src="' + path + '"'), path + ' should start loading from the head');
  }
  const body = app.slice(app.indexOf('</head>'));
  assert.doesNotMatch(body, /<script[^>]+src=["'](?:supabase-js-2\.49\.10\.min\.js|\/rust-performance\.js|command-centre\.js|\/app-main\.js|\/admin-backgrounds\.js|\/public-assistant\.js)["']/);
});

test('landing public assistant is discovered in the document head', () => {
  const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = landing.slice(0, landing.indexOf('</head>'));
  assert.ok(head.includes('src="/public-assistant.js"'));
});


test('critical admin stylesheets are discovered before the large inline stylesheet', () => {
  const head = app.slice(0, app.indexOf('</head>'));
  const inlineStyle = head.indexOf('<style>');
  for (const href of ['/tailadmin-ihotel.css','/admin-backgrounds.css']) {
    const position = head.indexOf('href="' + href + '"');
    assert.ok(position >= 0 && position < inlineStyle, href + ' should start loading before inline CSS is parsed');
  }
});

test('stock spreadsheet renders a bounded window instead of thousands of input elements', () => {
  assert.match(stockSheet, /const STOCK_RENDER_PAGE_SIZE\s*=\s*100/);
  assert.match(stockSheet, /function renderStockPage\(/);
  assert.match(stockSheet, /filteredIndices\.slice\(page\*STOCK_RENDER_PAGE_SIZE/);
  assert.match(stockSheet, /data-stock-next/);
  assert.doesNotMatch(stockSheet, /<tbody>\$\{rows\.map/);
});

test('stock pagination preserves every loaded row for search, filtering and saving', () => {
  assert.match(stockSheet, /const rows=items\.map/);
  assert.match(stockSheet, /function collectFilteredIndices\(/);
  assert.match(stockSheet, /dirty\(\)/);
  assert.match(stockSheet, /data-stock-prev/);
  assert.match(stockSheet, /data-stock-page/);
});

test('stock tab loads a bounded first page and fetches older batches only on demand', () => {
  assert.match(mainSource, /const STOCK_BATCH_PAGE_SIZE\s*=\s*200/);
  assert.match(mainSource, /tab==='stock'\)query=query\.order\('created_at',[\s\S]*?limit\(STOCK_BATCH_PAGE_SIZE\)/);
  assert.match(mainSource, /async function loadOlderStockBatches\(/);
  assert.match(mainSource, /created_at\.lt\./);
  assert.match(mainSource, /created_at\.eq\./);
  assert.match(mainSource, /stockSheetController\?\.append(?:\?\.)?\(/);
  assert.match(stockSheet, /append:\s*newItems\s*=>/);
});

test('stock workspace provides a retryable older-batch control', () => {
  assert.match(stock, /id="stock-load-older"/);
  assert.match(mainSource, /stock-load-older/);
  assert.match(mainSource, /window\.iHotelLoadOlderStockBatches/);
});
