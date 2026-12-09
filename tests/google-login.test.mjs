import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = (await readFile(new URL('../app.html', import.meta.url), 'utf8')) + '\n' + (await readFile(new URL('../app-main.js', import.meta.url), 'utf8'));

test('login page offers Google OAuth without replacing password sign-in', () => {
  assert.match(app, /Continue with Google/);
  assert.match(app, /signInWithOAuth\(\{provider:'google'/);
  assert.match(app, /signInWithPassword\(\{email:identifier,password:d\.password\}\)/);
});

test('Google OAuth returns to the iHotel app and preserves Supabase session handling', () => {
  assert.match(app, /redirectTo:location\.origin\+'\/app\.html'/);
  assert.match(app, /db\.auth\.getSession\(\)/);
  assert.match(app, /await load\(\)/);
});

test('Google login is only offered on the normal sign-in screen', () => {
  assert.match(app, /!sign&&!reset/);
});

const careApp = await readFile(new URL('../app-care-preview.html', import.meta.url), 'utf8');

test('alternate iHotel care app login also offers Google OAuth and returns to the canonical app', () => {
  assert.match(careApp, /Continue with Google/);
  assert.match(careApp, /signInWithOAuth\(\{provider:'google'/);
  assert.match(careApp, /redirectTo:location\.origin\+'\/app\.html'/);
  assert.match(careApp, /signInWithPassword\(\{email:identifier,password:d\.password\}\)/);
});


test('Google is the visually primary sign-in action and appears before alternate credentials', () => {
  const googleStart = app.indexOf('id="google-login"');
  const credentialStart = app.indexOf('<form id="auth">');
  assert.ok(googleStart >= 0 && credentialStart > googleStart, 'Google action must appear before the credential form');
  assert.match(app, /class="google-login primary"/);
  assert.match(app, /OR USE EMAIL OR STAFF USERNAME/);
  assert.match(app, /\.auth #google-login-wrap:not\(\[hidden\]\)\+form button\.primary/);
});
