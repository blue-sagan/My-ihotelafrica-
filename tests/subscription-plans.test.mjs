import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import planApi from '../subscription-plans.js';
const { plans, getPlan, canUseFeature, limitsFor } = planApi;
const app = readFileSync(new URL('../app.html', import.meta.url), 'utf8');
const landing = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/migrations/20261204090000_three_tier_subscriptions.sql', import.meta.url), 'utf8');
const seoWorker = readFileSync(new URL('../seo-worker-core.js', import.meta.url), 'utf8');
const hotelOps = readFileSync(new URL('../hotel-operations.html', import.meta.url), 'utf8');
const restaurantOps = readFileSync(new URL('../restaurant-operations.html', import.meta.url), 'utf8');
const inventory = readFileSync(new URL('../inventory-management.html', import.meta.url), 'utf8');
const enterpriseUi = readFileSync(new URL('../hotel-enterprise.js', import.meta.url), 'utf8');
const careUi = readFileSync(new URL('../care-panel.js', import.meta.url), 'utf8');
const floorUi = readFileSync(new URL('../floor-plan.js', import.meta.url), 'utf8');
const paymentsUi = readFileSync(new URL('../hotel-payments.js', import.meta.url), 'utf8');
const shiftsUi = readFileSync(new URL('../hotel-shifts.js', import.meta.url), 'utf8');
const housekeeperUi = readFileSync(new URL('../care-staff.js', import.meta.url), 'utf8');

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
  assert.equal(canUseFeature('pro', 'turnover_alerts'), false);
  assert.deepEqual(limitsFor('enterprise'), { rooms: null, staff: null, outlets: null, cameras: null, branches: null });
  for (const feature of ['multi_property', 'central_rates', 'multi_till', 'automated_reconciliation', 'turnover_alerts', 'maintenance_logs', 'inventory', 'ai_cctv', 'custom_exports', 'etims_reports']) {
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

test('property-level tier and room/camera limits are synchronized and protected in the database', () => {
  assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS plan_tier'));
  assert.ok(migration.includes('ALTER TABLE public.hotels'));
  assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS max_rooms'));
  assert.ok(migration.includes('ADD COLUMN IF NOT EXISTS max_cameras'));
  assert.match(migration, /hotels_guard_plan_fields/);
  assert.match(migration, /hotel_subscription_plan_entitlements/);
  assert.match(migration, /hotel_payment_intents_subscription_gate/);
  assert.match(migration, /care_tasks_subscription_gate/);
  assert.match(migration, /subscription_feature_not_included: automated_payments/);
  assert.match(migration, /subscription_feature_not_included: housekeeping_tasks/);
  assert.match(migration, /v_limit := v_max_rooms/);
  assert.match(migration, /v_limit := v_max_cameras/);
  assert.ok(migration.includes('IF v_limit = 0 AND coalesce(NEW.active,true)'));
});

test('marketing pages and search schema publish the three tiers consistently', () => {
  for (const page of [landing, hotelOps, restaurantOps, inventory]) {
    assert.match(page, /KES 1,200/);
    assert.match(page, /KES 2,000/);
    assert.match(page, /KES 2,700/);
    assert.match(page, /7-day Pro trial/);
  }
  assert.ok(seoWorker.includes('AggregateOffer'));
  assert.ok(seoWorker.includes('2000'));
  assert.ok(seoWorker.includes('2700'));
});

test('public landing copy reflects reservation scope and canonical iHotel domain', () => {
  assert.doesNotMatch(landing, /staff reservations|internal reservations/i);
  assert.match(landing, /room reservations are currently handled outside iHotel/i);
  assert.ok(landing.includes('https://ihotel.melyqratech.site'));
  for (const page of [landing, hotelOps, restaurantOps, inventory]) {
    assert.ok(!page.includes('https://ihotel.netlify.app'));
  }
});


test('Enterprise branch groups and central rate templates are owner-scoped and Enterprise-only', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_groups/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_group_properties/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_group_rates/);
  assert.match(migration, /hotel_group_properties_enterprise_guard/);
  assert.match(migration, /apply_hotel_group_rates/);
  assert.match(migration, /hotel_groups_owner_select/);
  assert.match(migration, /hotel_group_properties_owner_select/);
});

test('Pro and Enterprise have outlet-based POS with room-charge ledger safeguards', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_outlets/);
  assert.match(migration, /hotel_outlets_subscription_limit/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS outlet_id/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS source/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS room_id/);
  assert.match(migration, /enforce_subscription_pos_order/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_room_charge_entries/);
  assert.match(migration, /hotel_order_room_charge_post/);
  assert.match(migration, /room_charge_order_is_immutable/);
});

test('billing status remains backward compatible and exposes all owned properties', () => {
  assert.match(migration, /'properties', v_properties/);
  assert.match(migration, /LEFT JOIN private\.hotel_subscriptions/);
});


test('plan downgrades are blocked until limits and Enterprise group membership are satisfied', () => {
  assert.match(migration, /hotel_subscription_downgrade_guard/);
  assert.match(migration, /subscription_downgrade_property_type_conflict/);
  assert.match(migration, /subscription_downgrade_room_limit/);
  assert.match(migration, /subscription_downgrade_staff_limit/);
  assert.match(migration, /subscription_downgrade_camera_limit/);
  assert.match(migration, /subscription_downgrade_outlet_limit/);
  assert.match(migration, /subscription_downgrade_enterprise_group_required/);
});

test('outlet-level inventory supports audited, property-scoped stock balances', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_outlet_stock_levels/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_outlet_stock_movements/);
  assert.match(migration, /hotel_outlet_stock_levels_member_select/);
  assert.match(migration, /hotel_outlet_stock_movement_audit/);
});


test('plan changes are owner-authorized, priced correctly and invoice-safe', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.billing_change_plan\(/);
  assert.match(migration, /subscription_open_invoice_must_be_paid_before_plan_change/);
  assert.match(migration, /plan_tier = p_plan_tier/);
  assert.match(migration, /amount_kes = v_amount/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.billing_change_plan\(uuid,text\) TO authenticated/);
});

test('billing status can be queried per owned property for multi-property accounts', () => {
  assert.match(migration, /billing_my_status\(p_hotel uuid\)/);
  assert.match(migration, /not_authorized/);
  assert.match(migration, /WHERE h\.owner_id = auth\.uid\(\)/);
  assert.match(migration, /'properties', v_properties/);
});

test('POS orders validate staff role, menu prices, active outlet and occupied rooms server-side', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.create_pos_order\(/);
  assert.match(migration, /pos_role_not_authorized/);
  assert.match(migration, /pos_menu_item_unavailable_or_not_found/);
  assert.match(migration, /room_charge_requires_an_occupied_room/);
  assert.match(migration, /hotel_room_charge_entries/);
  assert.match(migration, /payment_status\)\s*\n\s*VALUES[\s\S]*?'unpaid'/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.create_pos_order\(uuid,uuid,jsonb,text,uuid\) TO authenticated/);
});

test('Pro trial outlet creation follows property entitlement synchronization', () => {
  assert.match(migration, /hotel_default_outlet_after_entitlement/);
  assert.match(migration, /AFTER UPDATE OF plan_tier ON public\.hotels/);
  assert.doesNotMatch(migration, /hotel_subscription_default_outlet\s+AFTER/);
});


test('POS and Enterprise operations are wired into the authenticated workspace navigation', () => {
  assert.ok(app.includes('<script src="hotel-enterprise.js"></script>'));
  assert.match(app, /hasPosPlan=\['pro','enterprise'\]/);
  assert.match(app, /tabs\.push\(\['enterprise','POS'\]\)/);
  assert.match(app, /window\.iHotelEnterprise\.render\('enterprise-ops-mount'/);
  assert.match(app, /billing_my_status',\{p_hotel:hotel\.id\}/);
  assert.match(app, /billing_change_plan/);
  assert.match(enterpriseUi, /create_pos_order/);
  assert.match(enterpriseUi, /apply_hotel_group_rates/);
  assert.match(enterpriseUi, /hotel_outlet_stock_levels/);
});

test('POS order lists and printable bills distinguish table, staff POS and room-charge sources', () => {
  assert.match(app, /o\.source==='room_pos'\?'Room '/);
  assert.match(app, /o\.source==='staff_pos'\?'POS'/);
});


test('legacy subscription tiers are synced onto existing hotels and existing Pro outlets are backfilled', () => {
  assert.match(migration, /Replay the entitlement sync for legacy subscriptions/);
  assert.match(migration, /UPDATE private\.hotel_subscriptions\s+SET plan_tier = plan_tier/);
  assert.match(migration, /Materialize the main outlet for legacy Pro\/Enterprise properties/);
  assert.match(migration, /FROM public\.hotels h\s+WHERE h\.plan_tier IN \('pro','enterprise'\)/);
});


test('Enterprise operational exports are date-bounded and server-side plan gated', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.enterprise_order_export\(/);
  assert.match(migration, /private\.can_manage_hotel\(p_hotel\)/);
  assert.match(migration, /subscription_feature_not_included: enterprise_exports/);
  assert.match(migration, /maximum 366 days/);
  assert.match(migration, /LIMIT 5000/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.enterprise_order_export\(uuid,timestamptz,timestamptz\)\s+TO authenticated/);
  assert.match(app, /db\.rpc\('enterprise_order_export'/);
  assert.match(app, /not a tax invoice or eTIMS submission/i);
});


test('super-admin manual trials default new subscriptions to Pro and preserve existing tiers', () => {
  const adminTrial = migration.slice(migration.lastIndexOf('CREATE OR REPLACE FUNCTION public.super_admin_start_trial('));
  assert.match(adminTrial, /v_plan_tier := coalesce\(v_plan_tier, 'pro'\)/);
  assert.match(adminTrial, /v_amount := coalesce\(v_amount, 2000\)/);
  assert.match(migration, /ON CONFLICT \(hotel_id\) DO UPDATE\s+SET status = 'trial'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.super_admin_start_billing\([\s\S]*?plan_tier, next_due_at/);
  assert.match(migration, /WHEN v_h\.mode = 'hotel_and_tables' THEN 'pro'/);
});


test('resaving a grandfathered plan does not rewrite its legacy billed amount', () => {
  const fn = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.billing_change_plan('));
  assert.match(fn, /p_plan_tier = v_sub\.plan_tier/);
  assert.match(fn, /'amount_kes', v_sub\.amount_kes/);
  assert.match(fn, /'unchanged', true/);
});


test('Starter UI keeps basic housekeeping but hides task creation and AI CCTV controls', () => {
  assert.match(careUi, /hotel\?\.plan_tier==='starter'/);
  assert.match(careUi, /if\(form\)form\.hidden=true/);
  assert.match(floorUi, /!\['pro', 'enterprise'\]\.includes\(hotel\?\.plan_tier\)/);
  assert.match(floorUi, /up to 2 active feeds/);
});


test('Starter cannot enable automated payment settings and guest QR menus hide payment options', () => {
  assert.match(migration, /hotel_payment_settings_subscription_gate/);
  assert.match(migration, /subscription_feature_not_included: automated_payments/);
  const guestMenu = migration.slice(migration.lastIndexOf('CREATE OR REPLACE FUNCTION public.guest_table_menu('));
  assert.match(guestMenu, /private\.hotel_plan_tier\(h\.id\) IN \('pro','enterprise'\)/);
  assert.match(guestMenu, /ELSE '\[\]'::jsonb/);
});


test('hotel Admin staff retain management and POS access consistently', () => {
  assert.match(enterpriseUi, /manager=owner\|\|role==='Admin'\|\|role==='Manager'/);
  assert.match(enterpriseUi, /posAllowed=manager\|\|role==='Waiter'/);
  assert.match(migration, /s\.role IN \('Admin','Manager','Waiter'\)/);
});


test('Pro and Enterprise M-Pesa audit reports are owner/manager scoped, bounded, and mask phone numbers', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_mpesa_audit_report\(/);
  assert.match(migration, /private\.can_manage_hotel\(p_hotel\)/);
  assert.match(migration, /subscription_feature_not_included: mpesa_audit/);
  assert.match(migration, /payment_method = 'mpesa'/);
  assert.match(migration, /provider = 'daraja'/);
  assert.match(migration, /collected_kes/);
  assert.match(migration, /phone_masked/);
  assert.match(migration, /LIMIT 1000/);
  assert.match(migration, /maximum 366 days/);
});


test('Pro and Enterprise reports expose a date-filtered, masked M-Pesa audit CSV', () => {
  assert.match(app, /M-Pesa collection audit/);
  assert.match(app, /hotel_mpesa_audit_report/);
  assert.match(app, /phone_masked/);
  assert.match(app, /Download audit CSV/);
  assert.match(app, /not a bank settlement reconciliation/);
});


test('room-charge and outlet stock balances are restricted to management roles', () => {
  assert.match(migration, /CREATE POLICY hotel_room_charge_entries_manager_select[\s\S]*?private\.can_manage_hotel\(hotel_id\)/);
  assert.match(migration, /CREATE POLICY hotel_outlet_stock_levels_manager_select[\s\S]*?private\.can_manage_hotel\(hotel_id\)/);
});


test('robots.txt allows public pages and advertises the canonical sitemap', () => {
  const robots = readFileSync(new URL('../robots.txt', import.meta.url), 'utf8');
  assert.ok(robots.includes('User-agent: *'));
  assert.ok(robots.includes('Allow: /'));
  assert.ok(robots.includes('Sitemap: https://ihotel.melyqratech.site/sitemap.xml'));
});


test('Pro POS is available for hotel-only properties without enabling guest QR ordering', () => {
  assert.match(migration, /IF NEW\.source IN \('staff_pos','room_pos'\) THEN\s+RETURN NEW/);
  const pos = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.create_pos_order('));
  assert.doesNotMatch(pos, /pos_not_enabled_for_property_type/);
  assert.match(migration, /hotel_orders_authenticated_member_gate[\s\S]*?AS RESTRICTIVE[\s\S]*?private\.can_access_hotel\(hotel_id\)/);
});


test('room-charge ledger is append-only at the database trigger layer', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.prevent_room_charge_entry_mutation/);
  assert.match(migration, /hotel_room_charge_entry_append_only/);
  assert.match(migration, /room_charge_ledger_is_append_only/);
});


test('manual payment receipts are append-only, role-scoped, and tied to the hotel property', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_manual_payment_records/);
  assert.match(migration, /hotel_manual_payment_receipt_append_only/);
  assert.match(migration, /hotel_manual_payment_records_select/);
  assert.match(migration, /private\.can_record_manual_payment\(hotel_id\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.record_hotel_manual_payment\(/);
  assert.match(migration, /room_property_mismatch/);
  assert.match(migration, /manual_payment_exceeds_remaining_balance/);
  assert.match(migration, /pending_automated_payment_must_resolve_first/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_manual_payment_options\(/);
  assert.match(migration, /IHM-/);
});


test('manual payment receipts are wired into the authenticated workspace for authorized roles', () => {
  assert.ok(app.includes('<script src="hotel-payments.js"></script>'));
  assert.match(app, /\['Admin','Manager','Reception'\]\.includes\(role\)/);
  assert.match(app, /window\.iHotelPayments\.render\('manual-payments-mount'/);
  assert.match(paymentsUi, /hotel_manual_payment_options/);
  assert.match(paymentsUi, /record_hotel_manual_payment/);
  assert.match(paymentsUi, /Print receipt/);
});

test('manual M-Pesa receipts are clearly distinguished from automated payment verification', () => {
  assert.match(paymentsUi, /does not send an STK Push or verify a transaction automatically/);
  assert.match(paymentsUi, /not an automated M-Pesa confirmation/);
  assert.match(paymentsUi, /room-only receipt is not a guest folio/);
});

test('manual receipts expose only role-scoped, append-only receipt records', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_manual_payment_records/);
  assert.match(migration, /hotel_manual_payment_receipt_append_only/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.record_hotel_manual_payment/);
  assert.match(migration, /private\.can_record_manual_payment\(p_hotel\)/);
  assert.match(migration, /pending_automated_payment_must_resolve_first/);
});


test('manual payment options exclude cancelled, paid, and refunded orders', () => {
  const options = migration.slice(migration.lastIndexOf('CREATE OR REPLACE FUNCTION public.hotel_manual_payment_options'));
  assert.match(options, /o\.status <> 'Cancelled'/);
  assert.match(options, /o\.payment_status NOT IN \('paid','refunded'\)/);
});


test('daily occupancy and cash summaries are property-scoped and separate manual from provider-verified payments', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_daily_cash_summary\(/);
  assert.match(migration, /private\.can_record_manual_payment\(p_hotel\)/);
  assert.match(migration, /AT TIME ZONE 'Africa\/Nairobi'/);
  assert.match(migration, /manual_receipts_count/);
  assert.match(migration, /provider_verified_total_kes/);
  assert.match(app, /hotel_daily_cash_summary/);
  assert.match(app, /Staff-entered manual receipts are shown separately/);
});


test('manual super-admin retrials keep the existing tier and legacy amount when a subscription exists', () => {
  const adminTrial = migration.slice(migration.lastIndexOf('CREATE OR REPLACE FUNCTION public.super_admin_start_trial('));
  assert.match(adminTrial, /SELECT s\.plan_tier, s\.amount_kes INTO v_plan_tier, v_amount/);
  assert.match(adminTrial, /v_plan_tier := coalesce\(v_plan_tier, 'pro'\)/);
  assert.match(adminTrial, /v_amount := coalesce\(v_amount, 2000\)/);
  assert.match(adminTrial, /'amount_kes', v_amount/);
});


test('Pro and Enterprise staff shifts are self-punched and management-reportable', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.hotel_staff_shifts/);
  assert.match(migration, /hotel_staff_shift_one_open_per_staff/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_staff_shift_status/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_staff_shift_punch/);
  assert.ok(migration.includes("p_action IS NULL OR p_action NOT IN ('start','end')"));
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.hotel_staff_shift_report/);
  assert.match(migration, /subscription_feature_not_included: staff_shifts/);
  assert.match(migration, /maximum 31 days/);
  assert.ok(app.includes('<script src="hotel-shifts.js"></script>'));
  assert.match(app, /window\.iHotelShifts\.render\('staff-shifts-mount'/);
  assert.match(shiftsUi, /hotel_staff_shift_status/);
  assert.match(shiftsUi, /hotel_staff_shift_punch/);
  assert.match(shiftsUi, /hotel_staff_shift_report/);
  assert.match(shiftsUi, /not a payroll calculation/);
  assert.match(housekeeperUi, /window\.iHotelShifts\.render\('my-staff-shift'/);
});


test('Pro and Enterprise room turnover automatically opens an audited cleaning task and notifies housekeeping', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.create_room_turnover_task\(/);
  assert.match(migration, /hotel_room_turnover_task_after_status/);
  assert.match(migration, /private\.push_notification\(/);
  const turnover = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION private.create_room_turnover_task('));
  assert.match(turnover, /NEW\.status IS DISTINCT FROM 'Dirty'/);
  assert.match(turnover, /private\.hotel_plan_tier\(NEW\.hotel_id\)/);
  assert.match(turnover, /private\.hotel_plan_tier\(NEW\.hotel_id\) <> 'enterprise'/);
  assert.match(turnover, /private\.care_tasks/);
  assert.match(turnover, /private\.care_task_events/);
  assert.match(turnover, /EXCEPTION WHEN OTHERS THEN/);
});


test('public pricing avoids advertising internal reservations or unreleased plan integrations as live', () => {
  for (const page of [landing, hotelOps, restaurantOps, inventory, readFileSync(new URL('../about.html', import.meta.url), 'utf8'), readFileSync(new URL('../knowledge-base.html', import.meta.url), 'utf8')]) {
    assert.doesNotMatch(page, /group bookings/i);
    assert.match(page, /room reservations (?:are currently handled|remain) outside iHotel/i);
  }
  assert.match(landing, /room-charge ledger.*guest folio.*staged/i);
  assert.match(landing, /RevPAR reporting.*staged/i);
  assert.match(landing, /multiple.account.*reconciliation.*staged/i);
  assert.match(landing, /eTIMS tax integration.*staged/i);
  assert.match(landing, /room (?:is )?marked Dirty/i);
});
