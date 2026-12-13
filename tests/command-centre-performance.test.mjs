import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../command-centre.js', import.meta.url), 'utf8');

test('owner dashboard reads large hotel datasets in 1,000-row pages', () => {
  assert.match(source, /const COMMAND_QUERY_PAGE_SIZE\s*=\s*1000/);
  assert.match(source, /\.range\(offset,Math\.min\(offset\+COMMAND_QUERY_PAGE_SIZE-1,max-1\)\)/);
});

test('owner dashboard bounds parallel page requests instead of serially fetching every page', () => {
  assert.match(source, /const COMMAND_QUERY_CONCURRENCY\s*=\s*4/);
  assert.match(source, /for\(let start=0;start<offsets\.length;start\+=COMMAND_QUERY_CONCURRENCY\)/);
  assert.match(source, /await Promise\.all\(offsets\.slice\(start,start\+COMMAND_QUERY_CONCURRENCY\)\.map/);
  assert.doesNotMatch(source, /for\(let offset=0;offset<=max;offset\+=500\)/);
});

test('dashboard paging checks for overflow without downloading records beyond its safety cap', () => {
  assert.match(source, /if\(all\.length===max\)/);
  assert.match(source, /\.select\('id'\)[\s\S]*?\.range\(max,max\)/);
  assert.match(source, /Too many records/);
});
