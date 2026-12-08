import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261130164017_hotel_chat_rpc_privilege_hardening.sql', import.meta.url), 'utf8').toLowerCase();
const tenantPolicyMigration = readFileSync(new URL('../supabase/migrations/202612080002_secure_tenant_row_access.sql', import.meta.url), 'utf8').toLowerCase();
const guestPaymentMigration = readFileSync(new URL('../supabase/migrations/202612080003_guest_payment_capability.sql', import.meta.url), 'utf8').toLowerCase();
const guestAccessMigration = readFileSync(new URL('../supabase/migrations/202612080004_guest_order_access_token.sql', import.meta.url), 'utf8').toLowerCase();

test('chat mutation and contacts RPCs are not callable by anonymous clients', () => {
  for (const fn of [
    'public.create_hotel_chat(uuid, text, text, uuid[])',
    'public.add_hotel_chat_members(uuid, uuid[])',
    'public.hotel_chat_contacts(uuid)'
  ]) {
    assert.ok(migration.includes('revoke all privileges on function ' + fn));
    assert.ok(migration.includes('grant execute on function ' + fn));
  }
  assert.equal((migration.match(/from public, anon;/g) || []).length, 3);
  assert.equal((migration.match(/to authenticated;/g) || []).length, 3);
});

test('trigger-only chat functions cannot be invoked through the public Data API', () => {
  for (const fn of ['public.seed_hotel_general_chat()', 'public.sync_staff_general_chat_membership()']) {
    assert.ok(migration.includes('revoke all privileges on function ' + fn));
  }
  assert.equal((migration.match(/from public, anon, authenticated;/g) || []).length, 2);
});

test('RLS checks cache the authenticated user id once per policy evaluation', () => {
  assert.ok(migration.includes('user_id = (select auth.uid())'));
  assert.ok(migration.includes('sender_id = (select auth.uid())'));
  assert.ok(migration.includes('hotel_chat_members_self_update'));
  assert.ok(migration.includes('hotel_chat_messages_member_insert'));
});

test('hotel live row policies require an active tenant member or the hotel owner', () => {
  for (const table of [
    'hotel_activity_log', 'hotel_guests', 'hotel_menu', 'hotel_menu_design', 'hotel_menu_photos',
    'hotel_orders', 'hotel_reservations', 'hotel_rooms', 'hotel_staff', 'hotel_stock_batches',
    'hotel_stock_log', 'hotel_tables',
  ]) {
    assert.ok(tenantPolicyMigration.includes(`'${table}'`), `missing tenant hardening for ${table}`);
  }
  assert.match(tenantPolicyMigration, /private\.staff_has_role\(hotel_id\)/);
  assert.match(tenantPolicyMigration, /h\.owner_id\s*=\s*\(select auth\.uid\(\)\)/);
  assert.match(tenantPolicyMigration, /private\.billing_owner_read\(hotel_id\)/);
  assert.match(tenantPolicyMigration, /create policy hotel_live_all on public\.%i as restrictive for all/);
  assert.match(tenantPolicyMigration, /with check\s*\(\s*private\.hotel_is_live\(hotel_id\) and/);
});

test('guest menu exposes only enabled payment capability from protected settings', () => {
  assert.match(guestPaymentMigration, /s\.enabled is true and s\.mpesa_enabled is true/);
  assert.match(guestPaymentMigration, /s\.mpesa_account_type in \('paybill', 'till'\)/);
  assert.doesNotMatch(guestPaymentMigration, /encrypted_credentials|consumer_secret|consumer_key|passkey/);
  assert.match(guestPaymentMigration, /else '\[\]'::jsonb/);
});

test('guest order access is hash-only, scoped, and transactionally attached', () => {
  assert.match(guestAccessMigration, /token_hash text not null check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.match(guestAccessMigration, /foreign key \(hotel_id, order_id\)/);
  assert.match(guestAccessMigration, /v_existing_token_hash is distinct from p_guest_token_hash/);
  assert.match(guestAccessMigration, /revoke all on table public\.hotel_guest_order_access from public, anon, authenticated/);
  assert.match(guestAccessMigration, /revoke all on function public\.submit_table_order\(uuid, uuid, jsonb, text\) from public/);
  assert.match(guestAccessMigration, /insert into public\.hotel_guest_order_access/);
});
