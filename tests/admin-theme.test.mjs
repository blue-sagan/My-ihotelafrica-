import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../app.html', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../tailadmin-ihotel.css', import.meta.url), 'utf8');
const overrides = readFileSync(new URL('../admin-backgrounds.css', import.meta.url), 'utf8');

test('iHotel loads the TailAdmin-inspired admin theme without replacing its app shell', () => {
  assert.match(html, /tailadmin-ihotel\.css/);
  assert.match(html, /id="app"/);
  assert.match(html, /super-admin\.js/);
});

test('desktop workspace navigation is a persistent non-modal sidebar', () => {
  assert.match(html, /matchMedia\(['"]\(min-width: 761px\)['"]\)[\s\S]{0,240}drawer\.show\(\)/);
  assert.match(css, /\.workspace-mode\s+#workspace-drawer\[open\]/);
  assert.match(css, /\.workspace-mode\s+main\s*\{[^}]*margin:\s*0 0 0 260px/s);
});

test('mobile workspace navigation remains modal and accessible', () => {
  assert.match(html, /drawer\.showModal\(\)/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /#workspace-drawer::backdrop/);
});

test('mobile workspace menu uses a wide drawer and large readable navigation controls', () => {
  assert.match(overrides, /body\.workspace-mode #workspace-drawer\[open\]\s*\{[^}]*width:\s*min\(96vw,\s*420px\)/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.tabs button\s*\{[^}]*min-height:\s*60px/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.tabs button\s*\{[^}]*font-size:\s*17px/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.tabs button:before\s*\{[^}]*display:\s*inline-flex/s);
  assert.match(overrides, /body\.workspace-mode header #header-menu\s*\{[^}]*min-height:\s*50px/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.workspace-drawer-heading\s*\{[^}]*flex-wrap:\s*nowrap/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.workspace-drawer-heading button\s*\{[^}]*margin-left:\s*auto/s);
});

test('phone workspace navigation keeps every label in a wrapping text element', () => {
  assert.match(html, /class="workspace-nav-label"/);
  assert.match(overrides, /\.workspace-nav-label\s*\{[^}]*min-width:\s*0/s);
  assert.match(overrides, /\.workspace-nav-label\s*\{[^}]*white-space:\s*normal/s);
  assert.match(overrides, /\.workspace-nav-label\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(overrides, /#workspace-nav\s*\{[^}]*overflow:\s*visible/s);
  assert.match(overrides, /body\.ih-admin-background-enabled\.workspace-mode main #workspace-drawer \.workspace-nav-label,[\s\S]{0,120}\{[^}]*color:\s*#e2ece6/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.workspace-drawer-heading button\s*\{[^}]*background:\s*#294c40/s);
});

test('mobile workspace drawer uses light jungle green with black menu text', () => {
  assert.match(overrides, /body\.workspace-mode #workspace-drawer\[open\][^{]*\{[^}]*background:\s*#a8d5a2\s*!important/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer #workspace-nav button,[\s\S]*?color:\s*#000000\s*!important/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer #workspace-nav \.workspace-nav-label,[\s\S]*?color:\s*#000000\s*!important/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer #workspace-nav \.nav-group,[\s\S]*?color:\s*#000000\s*!important/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer #workspace-nav button\[aria-current="page"\][^{]*\{[^}]*background:\s*#c5e7bb\s*!important/s);
  assert.match(overrides, /body\.workspace-mode #workspace-drawer \.workspace-drawer-heading strong,[\s\S]*?\{[^}]*color:\s*#000000\s*!important/s);
});

test('platform console retains audit and multi-factor security affordances', () => {
  const admin = readFileSync(new URL('../super-admin.js', import.meta.url), 'utf8');
  assert.match(admin, /TWO-STEP VERIFIED/);
  assert.match(admin, /append-only audit trail/);
  assert.match(admin, /super_admin_self/);
});

test('the new admin stylesheet is included in the offline asset cache', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(sw.includes('/admin-backgrounds.css'));
  assert.ok(sw.includes('/tailadmin-ihotel.css'));
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /team-chat\.js/);
  assert.match(sw, /['"]\\/tailadmin-ihotel\\.css['"]/);
});

test('platform admin gets its own layout mode and clears it when returning to sign-in', () => {
  const admin = readFileSync(new URL('../super-admin.js', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8') + '\n' + readFileSync(new URL('../app-main.js', import.meta.url), 'utf8');
  assert.match(admin, /platform-admin-mode/);
  assert.match(app, /classList\.remove\('workspace-mode','platform-admin-mode'\)/);
});

test('owner command-centre metrics and chart panels receive the TailAdmin card treatment', () => {
  assert.match(css, /#overview-counts\s+\.cc-card/);
  assert.match(css, /#overview-counts\s+\.cc-box/);
  assert.match(css, /#overview-counts\s+\.cc-bar/);
});

test('workspace text uses darker accessible contrast and safe line wrapping', () => {
  assert.match(overrides, /body\.workspace-mode #app,[\s\S]{0,80}body\.platform-admin-mode #app\s*\{[^}]*color:\s*#24332d\s*!important/i);
  assert.match(overrides, /body\.workspace-mode #app :is\(p,label,small,span,strong,em,dt,dd,th,td,li,summary,figcaption,a\)[^{]*\{[^}]*overflow-wrap:\s*break-word/i);
  assert.match(overrides, /body\.workspace-mode #app button:not\(\.primary\),[\s\S]{0,100}\{[^}]*white-space:\s*normal/i);
});

test('workspace cards and flex rows can shrink or wrap instead of forcing text overlap', () => {
  assert.match(overrides, /body\.workspace-mode #app \.grid > \*,\s*body\.platform-admin-mode #app \.grid > \*/i);
  assert.match(overrides, /body\.workspace-mode #app :is\(\.panel,\.cc-card,[^)]*\)[^{]*\{[^}]*min-width:\s*0/i);
  assert.match(overrides, /body\.workspace-mode #app :is\(\.actions,\.item,/i);
  assert.match(overrides, /flex-wrap:\s*wrap/i);
});

test('workspace drawer does not animate on open and mobile navigation has comfortable tap targets', () => {
  assert.match(overrides, /#workspace-drawer\[open\][^{]*\{[^}]*animation:\s*none/s);
  assert.match(overrides, /@media\s*\(max-width:\s*760px\)[\s\S]*#workspace-drawer\[open\][^{]*\{[^}]*width:\s*min\(96vw,\s*420px\)/s);
  assert.match(overrides, /#workspace-drawer \.tabs button\s*\{[^}]*min-height:\s*54px/s);
  assert.match(overrides, /#workspace-drawer \.tabs button\s*\{[^}]*font-size:\s*15px/s);
});


test('workspace navigation uses light translucent jungle-green glass with black text on every screen size and opens without flicker', () => {
  const palette = overrides.slice(overrides.lastIndexOf('/* Final workspace glass palette — consistent on desktop, tablet, and mobile. */'));
  assert.match(palette, /--ih-workspace-glass:\s*rgba\(242,\s*250,\s*239,\s*\.88\)/);
  assert.match(palette, /--ih-workspace-glass-selected:\s*rgba\(211,\s*233,\s*205,\s*\.94\)/);
  assert.match(palette, /backdrop-filter:\s*blur\(14px\)\s*saturate\(120%\)\s*!important/);
  assert.match(palette, /body\.workspace-mode #workspace-drawer #workspace-nav button,[\s\S]*?color:\s*var\(--ih-workspace-ink\)\s*!important/);
  assert.match(palette, /body\.workspace-mode #workspace-drawer #workspace-nav button\[aria-current="page"\][^{]*\{[^}]*background:\s*var\(--ih-workspace-glass-selected\)\s*!important/);
  assert.match(palette, /animation:\s*none\s*!important/);
  assert.match(palette, /transition:\s*none\s*!important/);
  assert.doesNotMatch(palette, /@media\s*\(/);
  assert.match(palette, /@supports not/);
});
