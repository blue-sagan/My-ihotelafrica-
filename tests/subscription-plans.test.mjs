import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { plans, getPlan, canUseFeature, limitsFor } from '../subscription-plans.js';

const root = new URL('../', import.meta.url);
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261204090000_three_tier_subscriptions.sql', import.meta.url), 'utf8');

test('publishes the three monthly plans at the agreed KES prices', () => {
  assert.deepEqual(Object.values(plans).map(p => p.priceKes), [1200, 2000, 2700]);
  assert.equal(getPlan('starter').label, 'Starter');
  assert.equal(getPlan('pro').label, 'Pro / Growth');
  assert.equal(getPlan('enterprise').label, 'Enterprise / Plus');
});

test('Starter separates hotel and restaurant property types and excludes POS and CCTV', () => {
  assert.equal(canUseFeature('starter', 'hotel'), true);
  assert.equal(canUseFeature('starter', 'restaurant'), true);
  assert.equal(canUseFeature('starter', 'hotel_and_restaurant'), false);
  assert.equal(canUseFeature('starter', 'pos'), false);
  assert.equal(canUseFeature('starter', 'ai_cctv'), false);
  assert.deepEqual(limitsFor('starter'), { rooms: 15, staff: 5, outlets: 0, cameras: 0, branches: 1 });
});

test('Pro includes 50 rooms, 10 staff, one POS outlet and two CCTV feeds', () => {
  assert.deepEqual(limitsFor('pro'), { rooms: 50, staff: 10, outlets: 1, cameras: 2, branches: 1 });
  for (const feature of ['group_bookings', 'automated_mpesa', 'housekeeping_tasks', 'pos', 'ai_cctv', 'revpar_reports']) {
    assert.equal(canUseFeature('pro', feature), true);
  }
});

test('Enterprise supports unlimited rooms, staff, outlets, branches and cameras', () => {
  assert.deepEqual(limitsFor('enterprise'), { rooms: null, staff: null, outlets: null, cameras: null, branches: null });
  for (const feature of ['multi_property', 'central_rates', 'multi_till', 'inventory', 'ai_cctv', 'custom_exports', 'etims_reports']) {
    assert.equal(canUseFeature('enterprise', feature), true);
  }
});

test('new workspaces start with a Pro seven-day trial and legacy customers retain their price', () => {
  assert.match(migration, /plan_tier/);
  assert.match(migration, /private\.start_trial/);
  assert.match(migration, /2000/);
  assert.match(migration, /grandfather/i);
  assert.match(migration, /FOR UPDATE/);
});

test('setup and public pricing explain the three tiers and Pro trial', () => {
  assert.match(app, /Pro trial/);
  assert.match(app, /hotel_only/);
  assert.match(app, /fast_food_only/);
  assert.match(landing, /KES 1,200/);
  assert.match(landing, /KES 2,000/);
  assert.match(landing, /KES 2,700/);
});
