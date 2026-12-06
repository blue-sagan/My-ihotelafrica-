import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const landing=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const app=readFileSync(new URL('../app.html',import.meta.url),'utf8');
test('floating support bubbles are removed from landing and sign-in pages',()=>{
 assert.doesNotMatch(landing,/support-widget\\.js|data-melyqra-support/);
 assert.doesNotMatch(app,/support-widget\\.js|data-melyqra-support/);
});
