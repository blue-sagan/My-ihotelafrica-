import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const gate = await readFile(new URL('../supabase/migrations/20261208180000_subscription_entitlement_gate.sql', import.meta.url), 'utf8');
const tenantPolicies = await readFile(new URL('../supabase/migrations/202612080002_secure_tenant_row_access.sql', import.meta.url), 'utf8');

test('hotel feature access requires a live, entitled subscription at the database layer', () => {
  assert.match(gate, /create or replace function private\.hotel_is_live\(p_hotel uuid\)/i);
  assert.match(gate, /security definer/i);
  assert.match(gate, /set search_path to ''/i);
  assert.match(gate, /join private\.hotel_subscriptions s on s\.hotel_id = h\.id/i);
  assert.match(gate, /s\.status in \('trial', 'active'\)/i);
  assert.match(gate, /h\.suspended_at is null/i);
  assert.match(gate, /h\.billing_blocked_at is null/i);
  assert.match(tenantPolicies, /private\.hotel_is_live\(hotel_id\)/i);
});
