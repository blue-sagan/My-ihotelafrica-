import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../app.html', import.meta.url), 'utf8');
const styles = await readFile(new URL('../tailadmin-ihotel.css', import.meta.url), 'utf8');
const rendererStart = app.indexOf('function renderGuests(items){');
const rendererEnd = app.indexOf('\nfunction bindGuestSheet(', rendererStart);
assert.ok(rendererStart >= 0 && rendererEnd > rendererStart, 'guest renderer should be present');
const rendererSource = app.slice(rendererStart, rendererEnd);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const renderGuests = new Function('esc', 'field', `${rendererSource}; return renderGuests;`)(
  escapeHtml,
  (label, name) => `<label for="${name}">${label}</label><input name="${name}">`
);

test('guest directory renders live profiles in an accessible spreadsheet table', () => {
  const html = renderGuests([{
    id: 'guest-1', name: 'Amina Njeri', email: 'amina@example.test', phone: '+254700000000',
    loyalty: 'Gold', stays: 3, last_visit: '2026-11-14', notes: 'Window seat'
  }]);

  assert.match(html, /<table class="guest-sheet">/);
  for (const heading of ['Guest', 'Email', 'Phone', 'Loyalty', 'Previous stays', 'Last visit', 'Notes', 'Actions']) {
    assert.ok(html.includes(`<th scope="col">${heading}</th>`), `missing ${heading} column`);
  }
  assert.match(html, /Amina Njeri/);
  assert.match(html, /amina@example\.test/);
  assert.match(html, /data-edit-guest="guest-1"/);
  assert.match(html, /data-remove="guest-1"/);
  assert.match(html, /id="guest-search"/);
  assert.match(html, /id="guest-sort"/);
  assert.match(html, /role="status"/);
  assert.match(app, /if\(tab==='guests'\)bindGuestSheet\(\)/);
  assert.match(app, /row\.dataset\.search\.includes\(query\)/);
  assert.match(styles, /\.guest-sheet-scroll\s*\{[^}]*overflow:\s*auto/s);
  assert.match(styles, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.guest-sheet-heading/);
});

test('guest spreadsheet escapes profile content and keeps the no-records state', () => {
  const html = renderGuests([{
    id: 'guest-2', name: '<img src=x onerror=alert(1)>', email: 'a&b@example.test',
    phone: '', loyalty: '', stays: 0, last_visit: null, notes: '<script>alert(1)</script>'
  }]);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /a&amp;b@example\.test/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(renderGuests([]), /No guest profiles yet/);
});
