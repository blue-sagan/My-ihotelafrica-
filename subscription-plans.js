(function (root) {
  'use strict';
  const plans = Object.freeze({
    starter: Object.freeze({
      tier: 'starter', label: 'Starter', priceKes: 1200, trialDays: 7,
      limits: Object.freeze({ rooms: 15, staff: 5, outlets: 0, cameras: 0, branches: 1 }),
      features: Object.freeze(['manual_payments', 'receipts', 'basic_housekeeping', 'daily_reports'])
    }),
    pro: Object.freeze({
      tier: 'pro', label: 'Pro / Growth', priceKes: 2000, trialDays: 7,
      limits: Object.freeze({ rooms: 50, staff: 10, outlets: 1, cameras: 2, branches: 1 }),
      features: Object.freeze(['manual_payments', 'receipts', 'basic_housekeeping', 'daily_reports', 'group_bookings', 'automated_mpesa', 'housekeeping_tasks', 'pos', 'room_charge_posting', 'ai_cctv', 'revpar_reports', 'staff_shift_reports', 'mpesa_audit_reports'])
    }),
    enterprise: Object.freeze({
      tier: 'enterprise', label: 'Enterprise / Plus', priceKes: 2700, trialDays: 7,
      limits: Object.freeze({ rooms: null, staff: null, outlets: null, cameras: null, branches: null }),
      features: Object.freeze(['manual_payments', 'receipts', 'basic_housekeeping', 'daily_reports', 'group_bookings', 'automated_mpesa', 'housekeeping_tasks', 'pos', 'room_charge_posting', 'ai_cctv', 'revpar_reports', 'staff_shift_reports', 'mpesa_audit_reports', 'multi_property', 'central_rates', 'multi_till', 'automated_reconciliation', 'turnover_alerts', 'maintenance_logs', 'inventory', 'occupancy_security_logs', 'custom_exports', 'etims_reports', 'priority_support'])
    })
  });
  const featureAliases = Object.freeze({
    hotel: 'property:hotel',
    restaurant: 'property:restaurant',
    hotel_and_restaurant: 'property:combined'
  });
  function getPlan(tier) {
    return plans[String(tier || '').toLowerCase()] || plans.starter;
  }
  function limitsFor(tier) {
    return { ...getPlan(tier).limits };
  }
  function canUseFeature(tier, feature) {
    const plan = getPlan(tier);
    if (feature in featureAliases) {
      const property = featureAliases[feature];
      if (property === 'property:combined') return plan.tier !== 'starter';
      return true;
    }
    return plan.features.includes(feature);
  }
  const api = Object.freeze({ plans, getPlan, limitsFor, canUseFeature });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.iHotelPlans = api;
})(typeof window !== 'undefined' ? window : globalThis);
