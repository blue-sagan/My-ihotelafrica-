import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../rust-performance.js', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../command-centre.js', import.meta.url), 'utf8');

test('Rust dashboard engine is loaded after the UI scripts without blocking startup', () => {
  assert.match(app, /<script defer src=["']\/rust-performance\.js["']><\/script>/);
  assert.match(bridge, /import\(["']\/wasm\/ihotel-performance\/ihotel_performance\.js["']\)/);
});

test('small dashboards stay on the zero-download JavaScript path', () => {
  assert.match(dashboard, /RUST_SUMMARY_THRESHOLD\s*=\s*1000/);
  assert.match(dashboard, /window\.iHotelRust/);
  assert.match(dashboard, /orders\.length\s*\+\s*rooms\.length\s*\+\s*stock\.length/);
  assert.match(dashboard, /commandSummaryJavaScript/);
});

test('Rust dashboard summary preserves the existing metric contract and falls back safely', () => {
  assert.match(dashboard, /async function commandSummary\(/);
  assert.match(dashboard, /todayValue/);
  assert.match(dashboard, /todayOrders/);
  assert.match(dashboard, /openOrders/);
  assert.match(dashboard, /stockValue/);
  assert.match(dashboard, /catch\s*\{/);
});

test('Rust source and wasm build are part of the repository build, not served as public source', () => {
  const rust = readFileSync(new URL('../rust/ihotel-performance/src/lib.rs', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');
  const ignore = readFileSync(new URL('../.assetsignore', import.meta.url), 'utf8');
  assert.match(rust, /pub fn dashboard_summary/);
  assert.match(workflow, /wasm-pack build/);
  assert.match(workflow, /cargo test/);
  assert.match(ignore, /^\/rust\/$/m);
});

test('Rust WebAssembly release is optimized for size and its generated assets are cacheable', () => {
  const cargo = readFileSync(new URL('../rust/ihotel-performance/Cargo.toml', import.meta.url), 'utf8');
  const serviceWorker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.match(cargo, /\[profile\.release\]/);
  assert.match(cargo, /lto\s*=\s*true/);
  assert.match(serviceWorker, /'\/rust-performance\.js'/);
  assert.match(serviceWorker, /'\/wasm\/ihotel-performance\/ihotel_performance_bg\.wasm'/);
});
