import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261130164017_hotel_chat_rpc_privilege_hardening.sql', import.meta.url), 'utf8').toLowerCase();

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
