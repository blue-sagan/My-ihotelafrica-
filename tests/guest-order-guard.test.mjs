import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261130164501_guest_order_hotel_status_guard.sql', import.meta.url), 'utf8').toLowerCase();

test('public QR order RPC blocks inactive hotels and hotel-only mode', () => {
  assert.match(migration, /create or replace function public\.submit_table_order\s*\(/);
  assert.match(migration, /join public\.hotels\s+h\s+on\s+h\.id\s*=\s*t\.hotel_id/);
  assert.match(migration, /h\.suspended_at\s+is\s+null/);
  assert.match(migration, /h\.billing_blocked_at\s+is\s+null/);
  assert.match(migration, /h\.mode\s+in\s*\('hotel_and_tables',\s*'fast_food_only'\)/);
  assert.match(migration, /if v_hotel is null then\s+raise exception 'table unavailable'/);
});
