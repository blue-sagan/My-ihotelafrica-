import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const landing = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../app.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../tailadmin-ihotel.css', import.meta.url), 'utf8');
const serviceWorker = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
const privacy = await readFile(new URL('../privacy.html', import.meta.url), 'utf8');

test('public landing page uses the shared, scoped hospitality visual system', () => {
  assert.match(landing, /<body class="public-landing">/);
  assert.match(landing, /href="\/tailadmin-ihotel\.css"/);
  assert.match(landing, /src="\/public\/productos-badge\.js"/);
  assert.match(styles, /--ih-brand-forest:\s*#142c25/i);
  assert.match(styles, /--ih-brand-champagne:\s*#d4b579/i);
  assert.match(styles, /\.public-landing\s+\.hero-grid/);
  assert.match(styles, /\.public-landing\s+\.hero h1\s*\{[^}]*font-size:\s*clamp\(42px,\s*3\.8vw,\s*54px\)/s);
  assert.match(styles, /#productos-badge\s*\{[^}]*position:\s*static\s*!important/s);
  assert.match(serviceWorker, /ihotel-static-v27/);
  assert.match(serviceWorker, /'\/tailadmin-ihotel\.css'/);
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
