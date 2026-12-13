import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const landing = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = (await readFile(new URL('../app.html', import.meta.url), 'utf8')) + '\n' + (await readFile(new URL('../app-main.js', import.meta.url), 'utf8'));
const paymentUi = await readFile(new URL('../payment-ui.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../tailadmin-ihotel.css', import.meta.url), 'utf8');
const serviceWorker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const privacy = await readFile(new URL('../privacy.html', import.meta.url), 'utf8');

test('public landing page uses the shared, scoped hospitality visual system', () => {
  assert.match(landing, /<body class="public-landing">/);
  assert.match(landing, /href="\/tailadmin-ihotel\.css"/);
  assert.match(styles, /--ih-brand-forest:\s*#142c25/i);
  assert.match(styles, /--ih-brand-champagne:\s*#d4b579/i);
  assert.match(styles, /\.public-landing\s+\.hero-grid/);
  assert.match(styles, /\.public-landing\s+\.hero h1\s*\{[^}]*font-size:\s*clamp\(42px,\s*3\.8vw,\s*54px\)/s);
  assert.doesNotMatch(styles, /productos-badge/i);
  assert.ok(serviceWorker.includes('/tailadmin-ihotel.css'));
  assert.ok(serviceWorker.includes('/tailadmin-ihotel.css'));
});

test('app downloads live on their own page and are removed from the landing hero', async () => {
  const downloads = await readFile(new URL('../downloads.html', import.meta.url), 'utf8');
  assert.match(landing, /href="\/downloads\.html"/);
  assert.doesNotMatch(landing, /href="\/downloads\/ihotel-(?:preview\.apk|windows-preview\.exe)"/);
  assert.match(downloads, /href="\/downloads\/ihotel-preview\.apk"/);
  assert.match(downloads, /Install iHotel on Windows/);
  assert.match(downloads, /Install this site as an app/);
  assert.match(downloads, /edge:\/\/apps/);
  assert.doesNotMatch(downloads, /href="\/downloads\/ihotel-windows-preview\.exe"/);
  assert.doesNotMatch(downloads, /WebView2 Runtime/);
  assert.match(downloads, /Android 6 or later/);
});

test('ProductOS badge is removed from every page', async () => {
  const files = (await readdir(new URL('../', import.meta.url))).filter(file => file.endsWith('.html'));
  for (const file of files) {
    const html = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /productos-badge|ProductOS/i, `${file} should not load or show the ProductOS badge`);
  }
});

test('iHotel Pay uses guest scoped tokens and server verified M-Pesa payment status', () => {
  assert.match(app, /ensureFeatureScripts\(\['\/payment-ui\.js'\]\)\.then\(\(\)=>guestPage\(tableId\)\)/);
  assert.match(app, /p_guest_token_hash=await IHotelPay\.hashGuestToken/);
  assert.match(app, /paymentOptions=Array\.isArray\(data\.payment_options\)/);
  assert.match(paymentUi, /crypto\.getRandomValues\(new Uint8Array\(32\)\)/);
  assert.match(paymentUi, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(paymentUi, /functions\.invoke\('payment-start'/);
  assert.match(paymentUi, /functions\.invoke\('payment-status'/);
  assert.match(paymentUi, /Approve the amount shown on your phone/);
  assert.match(paymentUi, /Payment confirmed/);
  assert.doesNotMatch(paymentUi, /localStorage|sessionStorage/);
  assert.match(paymentUi, /connection_mode:\s*'daraja'/);
  assert.match(paymentUi, /live_confirm/);
  assert.match(paymentUi, /credentials are not displayed/i);
});

test('M-Pesa settings let each hotel choose one compact account type', () => {
  assert.match(paymentUi, /name="account_type"/);
  assert.match(paymentUi, /function readAccounts\(form, saved, selectedType\)/);
  assert.match(paymentUi, /selectedType/);
  assert.match(paymentUi, /enabled: type === selectedType && paymentsEnabled/);
  assert.match(paymentUi, /data-pay-account="\$\{type\}"/);
  assert.doesNotMatch(paymentUi, /\$\{accountPanel\('paybill'[^\n]+\}\s*\$\{accountPanel\('till'/);
});

test('authentication and restaurant ordering remain the existing live Supabase flows', () => {
  assert.match(app, /signInWithOAuth\(\{provider:'google'/);
  assert.match(app, /signInWithPassword\(\{email:identifier,password:d\.password\}\)/);
  assert.match(app, /db\.rpc\('guest_table_menu'/);
  assert.match(app, /db\.rpc\('change_reservation_state'/);
  assert.match(app, /hotel_reservations/);
  assert.match(app, /db\.rpc\('submit_table_order'/);
  assert.match(app, /db\.rpc\('billing_my_status'/);
  assert.match(app, /id="guest-order"/);
  assert.match(app, /id="checkout"/);
  assert.match(app, /checkoutUrl\.hostname!==\s*'checkout\.paystack\.com'/);
  assert.match(app, /crypto\.getRandomValues\(new Uint8Array\(16\)\)/);
  assert.match(styles, /\.auth\s*\{/);
  assert.match(styles, /\.guest-menu\s*\{/);
});

test('landing, workspace and guest surfaces retain keyboard and reduced-motion support', () => {
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /@media\s*\(max-width:\s*1024px\)/);
  assert.match(styles, /@media\s*\(max-width:\s*760px\)/);
  assert.match(styles, /@media\s*\(max-width:\s*500px\)/);
});

test('public metadata and auth fallbacks use the Cloudflare site hostname', () => {
  assert.match(landing, /https:\/\/ihotel\.melyqratech\.site/);
  assert.doesNotMatch(landing, /ihotel\.netlify\.app/i);
  assert.doesNotMatch(app, /open this app on Netlify/i);
  assert.match(privacy, /Cloudflare/i);
  assert.doesNotMatch(privacy, /Netlify/i);
});
