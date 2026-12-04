-- Three-tier subscription catalogue and transaction-safe resource limits.
-- Existing subscription amounts and invoice history are deliberately preserved; existing combined-property customers are grandfathered at their legacy billed rate while receiving Pro entitlements.
ALTER TABLE private.hotel_subscriptions
  ADD COLUMN IF NOT EXISTS plan_tier text;

UPDATE private.hotel_subscriptions s
SET plan_tier = CASE
  WHEN h.mode = 'hotel_and_tables' THEN 'pro'
  ELSE 'starter'
END
FROM public.hotels h
WHERE h.id = s.hotel_id AND s.plan_tier IS NULL;

ALTER TABLE private.hotel_subscriptions
  ALTER COLUMN plan_tier SET DEFAULT 'starter',
  ALTER COLUMN plan_tier SET NOT NULL;

ALTER TABLE private.hotel_subscriptions
  ADD CONSTRAINT hotel_subscriptions_plan_tier_check
  CHECK (plan_tier IN ('starter','pro','enterprise'));

COMMENT ON COLUMN private.hotel_subscriptions.plan_tier IS
  'Subscription entitlement tier. Existing mixed hotel/restaurant customers are mapped to Pro without changing their legacy amount.';

ALTER TABLE public.hotels
  ADD COLUMN IF NOT EXISTS plan_tier text NOT NULL DEFAULT 'starter',
  ADD COLUMN IF NOT EXISTS max_rooms integer DEFAULT 15,
  ADD COLUMN IF NOT EXISTS max_cameras integer DEFAULT 0;

ALTER TABLE public.hotels
  ADD CONSTRAINT hotels_plan_tier_check
  CHECK (plan_tier IN ('starter','pro','enterprise'));

ALTER TABLE public.hotels
  ADD CONSTRAINT hotels_max_rooms_nonnegative
  CHECK (max_rooms IS NULL OR max_rooms >= 0);

ALTER TABLE public.hotels
  ADD CONSTRAINT hotels_max_cameras_nonnegative
  CHECK (max_cameras IS NULL OR max_cameras >= 0);

-- Canonical limits are also exposed as a database function for server-side consumers.
CREATE OR REPLACE FUNCTION private.subscription_limits(p_plan_tier text)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT CASE lower(coalesce(p_plan_tier, 'starter'))
    WHEN 'starter' THEN jsonb_build_object('rooms',15,'staff',5,'outlets',0,'cameras',0,'branches',1)
    WHEN 'pro' THEN jsonb_build_object('rooms',50,'staff',10,'outlets',1,'cameras',2,'branches',1)
    WHEN 'enterprise' THEN jsonb_build_object('rooms',null,'staff',null,'outlets',null,'cameras',null,'branches',null)
    ELSE jsonb_build_object('rooms',15,'staff',5,'outlets',0,'cameras',0,'branches',1)
  END;
$function$;

-- Keep property-level entitlement snapshots synchronized with the subscription.
CREATE OR REPLACE FUNCTION private.sync_hotel_plan_entitlements()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_mode text;
  v_max_rooms integer;
  v_max_cameras integer;
BEGIN
  SELECT h.mode INTO v_mode FROM public.hotels h WHERE h.id = NEW.hotel_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  v_max_rooms := CASE
    WHEN v_mode = 'fast_food_only' THEN 0
    WHEN NEW.plan_tier = 'enterprise' THEN NULL
    WHEN NEW.plan_tier = 'pro' THEN 50
    ELSE 15
  END;
  v_max_cameras := CASE
    WHEN NEW.plan_tier = 'enterprise' THEN NULL
    WHEN NEW.plan_tier = 'pro' THEN 2
    ELSE 0
  END;

  UPDATE public.hotels
  SET plan_tier = NEW.plan_tier,
      max_rooms = v_max_rooms,
      max_cameras = v_max_cameras
  WHERE id = NEW.hotel_id
    AND (plan_tier IS DISTINCT FROM NEW.plan_tier
      OR max_rooms IS DISTINCT FROM v_max_rooms
      OR max_cameras IS DISTINCT FROM v_max_cameras);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_subscription_plan_entitlements ON private.hotel_subscriptions;
CREATE TRIGGER hotel_subscription_plan_entitlements
AFTER INSERT OR UPDATE OF plan_tier ON private.hotel_subscriptions
FOR EACH ROW EXECUTE FUNCTION private.sync_hotel_plan_entitlements();

-- Replay the entitlement sync for legacy subscriptions after the trigger is installed.
-- The earlier tier backfill ran before this trigger existed, so it must be materialized
-- onto public.hotels now; amounts and invoice rows are not touched by this UPDATE.
UPDATE private.hotel_subscriptions
SET plan_tier = plan_tier;


-- Prevent property owners from writing the entitlement snapshot directly.
CREATE OR REPLACE FUNCTION private.guard_hotel_plan_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL
     AND pg_trigger_depth() = 1
     AND (NEW.plan_tier IS DISTINCT FROM OLD.plan_tier
       OR NEW.max_rooms IS DISTINCT FROM OLD.max_rooms
       OR NEW.max_cameras IS DISTINCT FROM OLD.max_cameras) THEN
    RAISE EXCEPTION 'subscription_entitlements_managed_by_billing'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotels_guard_plan_fields ON public.hotels;
CREATE TRIGGER hotels_guard_plan_fields
BEFORE UPDATE OF plan_tier, max_rooms, max_cameras ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.guard_hotel_plan_fields();

-- Backfill the property-level limits for all existing subscriptions.
UPDATE public.hotels h
SET plan_tier = s.plan_tier,
    max_rooms = CASE
      WHEN h.mode = 'fast_food_only' THEN 0
      WHEN s.plan_tier = 'enterprise' THEN NULL
      WHEN s.plan_tier = 'pro' THEN 50
      ELSE 15
    END,
    max_cameras = CASE
      WHEN s.plan_tier = 'enterprise' THEN NULL
      WHEN s.plan_tier = 'pro' THEN 2
      ELSE 0
    END
FROM private.hotel_subscriptions s
WHERE s.hotel_id = h.id;

CREATE OR REPLACE FUNCTION private.hotel_plan_tier(p_hotel uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce(
    (SELECT s.plan_tier FROM private.hotel_subscriptions s WHERE s.hotel_id = p_hotel),
    'starter'
  );
$function$;

-- New workspaces receive a full Pro trial at the published Pro price.
CREATE OR REPLACE FUNCTION private.start_trial(p_hotel uuid, p_days integer DEFAULT 7)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_days integer := least(greatest(coalesce(p_days,7),1),90);
BEGIN
  INSERT INTO private.hotel_subscriptions
    (hotel_id, status, amount_kes, plan_tier, next_due_at, trial_ends_at, started_at, note)
  VALUES
    (p_hotel, 'trial', 2000, 'pro',
     now() + make_interval(days => v_days),
     now() + make_interval(days => v_days),
     now(), 'Free ' || v_days || '-day Pro trial')
  ON CONFLICT (hotel_id) DO NOTHING;
  RETURN FOUND;
END;
$function$;

-- Serialize competing writes per property before counting resources.
CREATE OR REPLACE FUNCTION private.enforce_subscription_resource_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_hotel uuid;
  v_mode text;
  v_tier text;
  v_max_rooms integer;
  v_max_cameras integer;
  v_limits jsonb;
  v_limit integer;
  v_count bigint;
  v_increment integer := 1;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  v_hotel := (to_jsonb(NEW) ->> 'hotel_id')::uuid;
  IF v_hotel IS NULL THEN
    RAISE EXCEPTION 'subscription_property_required' USING ERRCODE = '23502';
  END IF;

  SELECT h.mode, h.plan_tier, h.max_rooms, h.max_cameras
  INTO v_mode, v_tier, v_max_rooms, v_max_cameras
  FROM public.hotels h
  WHERE h.id = v_hotel
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = '23503';
  END IF;

  v_tier := coalesce(v_tier, private.hotel_plan_tier(v_hotel));
  v_limits := private.subscription_limits(v_tier);

  IF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'hotel_rooms' THEN
    IF v_mode = 'fast_food_only' THEN
      RAISE EXCEPTION 'rooms_not_available_for_restaurant_property' USING ERRCODE = '23514';
    END IF;
    v_limit := v_max_rooms;
    IF TG_OP = 'UPDATE' AND OLD.hotel_id = NEW.hotel_id THEN v_increment := 0; END IF;
    SELECT count(*) INTO v_count FROM public.hotel_rooms r
      WHERE r.hotel_id = v_hotel AND (TG_OP <> 'UPDATE' OR r.id <> NEW.id);
    IF v_count + v_increment > v_limit THEN
      RAISE EXCEPTION 'subscription_room_limit_reached: max % rooms on % plan', v_limit, v_tier USING ERRCODE = '23514';
    END IF;

  ELSIF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'hotel_staff' THEN
    v_limit := (v_limits ->> 'staff')::integer;
    IF v_limit IS NOT NULL AND coalesce(NEW.active,true) THEN
      SELECT 1 + count(*) INTO v_count
      FROM public.hotel_staff s
      WHERE s.hotel_id = v_hotel AND s.active
        AND (TG_OP <> 'UPDATE' OR s.id <> NEW.id);
      IF v_count + 1 > v_limit THEN
        RAISE EXCEPTION 'subscription_staff_limit_reached: max % accounts including owner on % plan', v_limit, v_tier USING ERRCODE = '23514';
      END IF;
    END IF;

  ELSIF TG_TABLE_SCHEMA = 'private' AND TG_TABLE_NAME = 'restaurant_cameras' THEN
    v_limit := v_max_cameras;
    IF v_limit = 0 AND coalesce(NEW.active,true) THEN
      RAISE EXCEPTION 'subscription_feature_not_included: ai_cctv' USING ERRCODE = '23514';
    END IF;
    IF v_limit IS NOT NULL THEN
      SELECT count(*) INTO v_count FROM private.restaurant_cameras c
      WHERE c.hotel_id = v_hotel AND c.active
        AND (TG_OP <> 'UPDATE' OR c.id <> NEW.id);
      IF v_count + CASE WHEN coalesce(NEW.active,true) THEN 1 ELSE 0 END > v_limit THEN
        RAISE EXCEPTION 'subscription_camera_limit_reached: max % feeds on % plan', v_limit, v_tier USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_rooms_subscription_limit ON public.hotel_rooms;
CREATE TRIGGER hotel_rooms_subscription_limit
BEFORE INSERT OR UPDATE OF hotel_id ON public.hotel_rooms
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_resource_limit();

DROP TRIGGER IF EXISTS hotel_staff_subscription_limit ON public.hotel_staff;
CREATE TRIGGER hotel_staff_subscription_limit
BEFORE INSERT OR UPDATE OF hotel_id, active ON public.hotel_staff
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_resource_limit();

DROP TRIGGER IF EXISTS restaurant_cameras_subscription_limit ON private.restaurant_cameras;
CREATE TRIGGER restaurant_cameras_subscription_limit
BEFORE INSERT OR UPDATE OF hotel_id, active ON private.restaurant_cameras
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_resource_limit();

-- Gate automated guest payment intents and task creation at the database boundary.
CREATE OR REPLACE FUNCTION private.enforce_subscription_payment_feature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF private.hotel_plan_tier(NEW.hotel_id) = 'starter' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: automated_payments'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_payment_intents_subscription_gate ON public.hotel_payment_intents;
CREATE TRIGGER hotel_payment_intents_subscription_gate
BEFORE INSERT OR UPDATE OF hotel_id, provider, payment_method ON public.hotel_payment_intents
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_payment_feature();

CREATE OR REPLACE FUNCTION private.enforce_subscription_housekeeping_feature()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF private.hotel_plan_tier(NEW.hotel_id) = 'starter' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: housekeeping_tasks'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS care_tasks_subscription_gate ON private.care_tasks;
CREATE TRIGGER care_tasks_subscription_gate
BEFORE INSERT ON private.care_tasks
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_housekeeping_feature();

-- Starter cannot turn a single-property workspace into a combined hotel + restaurant.
CREATE OR REPLACE FUNCTION private.enforce_property_type_for_plan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE v_tier text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.mode IS NOT DISTINCT FROM OLD.mode THEN RETURN NEW; END IF;
  v_tier := CASE WHEN TG_OP = 'INSERT'
    THEN coalesce(NEW.plan_tier, 'starter')
    ELSE coalesce(NEW.plan_tier, private.hotel_plan_tier(NEW.id))
  END;
  IF TG_OP = 'UPDATE' AND NEW.mode = 'hotel_and_tables' AND v_tier = 'starter' THEN
    RAISE EXCEPTION 'subscription_property_type_not_included: choose hotel or restaurant, or upgrade to Pro'
      USING ERRCODE = '23514';
  END IF;

  NEW.max_rooms := CASE
    WHEN NEW.mode = 'fast_food_only' THEN 0
    WHEN v_tier = 'enterprise' THEN NULL
    WHEN v_tier = 'pro' THEN 50
    ELSE 15
  END;
  NEW.max_cameras := CASE
    WHEN v_tier = 'enterprise' THEN NULL
    WHEN v_tier = 'pro' THEN 2
    ELSE 0
  END;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotels_initialize_plan_limits ON public.hotels;
CREATE TRIGGER hotels_initialize_plan_limits
BEFORE INSERT ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.enforce_property_type_for_plan();

DROP TRIGGER IF EXISTS hotels_subscription_property_type ON public.hotels;
CREATE TRIGGER hotels_subscription_property_type
BEFORE UPDATE OF mode ON public.hotels
FOR EACH ROW EXECUTE FUNCTION private.enforce_property_type_for_plan();


-- Expose the selected tier and its limits to the authenticated billing screen.
CREATE OR REPLACE FUNCTION public.billing_my_status()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_hotel uuid;
  v_sub private.hotel_subscriptions%rowtype;
  st private.billing_settings%rowtype;
  v_h public.hotels%rowtype;
  v_invoices jsonb;
  v_open jsonb;
  v_tier text;
  v_properties jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_h
  FROM public.hotels
  WHERE owner_id = auth.uid()
  ORDER BY created_at
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('applicable', false);
  END IF;

  v_hotel := v_h.id;
  SELECT * INTO st FROM private.billing_settings WHERE id = 1;
  SELECT * INTO v_sub FROM private.hotel_subscriptions WHERE hotel_id = v_hotel;
  v_tier := coalesce(v_sub.plan_tier, 'starter');

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'number', i.number, 'amount_kes', i.amount_kes,
    'status', i.status, 'period_start', i.period_start, 'period_end', i.period_end,
    'due_at', i.due_at, 'paid_at', i.paid_at, 'payment_method', i.payment_method
  ) ORDER BY i.period_start DESC), '[]'::jsonb)
  INTO v_invoices
  FROM (SELECT * FROM private.billing_invoices
        WHERE hotel_id = v_hotel ORDER BY period_start DESC LIMIT 24) i;

  SELECT to_jsonb(x) INTO v_open
  FROM (
    SELECT i.id, i.number, i.amount_kes, i.status, i.due_at,
      greatest(0, ceil(extract(epoch FROM
        (i.due_at + make_interval(hours => st.grace_hours) - now())) / 3600)) AS hours_left
    FROM private.billing_invoices i
    WHERE i.hotel_id = v_hotel AND i.status = 'due'
    ORDER BY i.due_at LIMIT 1
  ) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id,
    'name', h.name,
    'created_at', h.created_at,
    'plan_tier', coalesce(s.plan_tier, 'starter'),
    'status', coalesce(s.status, 'not_started'),
    'amount_kes', coalesce(s.amount_kes, st.default_amount),
    'trial_ends_at', s.trial_ends_at,
    'next_due_at', s.next_due_at,
    'blocked', h.billing_blocked_at IS NOT NULL
  ) ORDER BY h.created_at), '[]'::jsonb)
  INTO v_properties
  FROM public.hotels h
  LEFT JOIN private.hotel_subscriptions s ON s.hotel_id = h.id
  WHERE h.owner_id = auth.uid();

  RETURN jsonb_build_object(
    'properties', v_properties,
    'applicable', coalesce(v_sub.status IN ('trial','active','blocked'), false),
    'hotel', v_h.name,
    'status', coalesce(v_sub.status, 'not_started'),
    'plan_tier', v_tier,
    'plan_limits', private.subscription_limits(v_tier),
    'amount_kes', coalesce(v_sub.amount_kes, st.default_amount),
    'next_due_at', v_sub.next_due_at,
    'last_paid_at', v_sub.last_paid_at,
    'trial_ends_at', v_sub.trial_ends_at,
    'trial_days_left', CASE WHEN v_sub.status = 'trial' AND v_sub.trial_ends_at IS NOT NULL
      THEN greatest(0, ceil(extract(epoch FROM (v_sub.trial_ends_at - now())) / 86400))::integer
      ELSE 0 END,
    'blocked', v_h.billing_blocked_at IS NOT NULL,
    'blocked_at', v_h.billing_blocked_at,
    'grace_hours', st.grace_hours,
    'currency', st.currency,
    'gateway_mode', st.gateway_mode,
    'open_invoice', v_open,
    'invoices', v_invoices
  );
END;
$function$;


-- Enterprise groups, branch-level central rates and outlet-aware POS.
-- All new public tables have RLS and explicit authenticated grants. No existing rows
-- or payment settings are deleted or rewritten by these additions.

CREATE TABLE IF NOT EXISTS public.hotel_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hotel_groups_owner_idx ON public.hotel_groups(owner_id);

CREATE TABLE IF NOT EXISTS public.hotel_group_properties (
  group_id uuid NOT NULL REFERENCES public.hotel_groups(id) ON DELETE CASCADE,
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  branch_name text NOT NULL DEFAULT '' CHECK (length(branch_name) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, hotel_id),
  UNIQUE (hotel_id)
);
CREATE INDEX IF NOT EXISTS hotel_group_properties_hotel_idx
  ON public.hotel_group_properties(hotel_id);

CREATE TABLE IF NOT EXISTS public.hotel_group_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.hotel_groups(id) ON DELETE CASCADE,
  room_type text NOT NULL CHECK (length(btrim(room_type)) BETWEEN 1 AND 80),
  nightly_rate numeric(12,2) NOT NULL CHECK (nightly_rate >= 0),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (group_id, room_type)
);

ALTER TABLE public.hotel_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_group_properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_group_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hotel_groups_owner_select ON public.hotel_groups;
CREATE POLICY hotel_groups_owner_select ON public.hotel_groups
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS hotel_groups_owner_insert ON public.hotel_groups;
CREATE POLICY hotel_groups_owner_insert ON public.hotel_groups
  FOR INSERT TO authenticated WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS hotel_groups_owner_update ON public.hotel_groups;
CREATE POLICY hotel_groups_owner_update ON public.hotel_groups
  FOR UPDATE TO authenticated USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS hotel_groups_owner_delete ON public.hotel_groups;
CREATE POLICY hotel_groups_owner_delete ON public.hotel_groups
  FOR DELETE TO authenticated USING (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS hotel_group_properties_owner_select ON public.hotel_group_properties;
CREATE POLICY hotel_group_properties_owner_select ON public.hotel_group_properties
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_properties_owner_insert ON public.hotel_group_properties;
CREATE POLICY hotel_group_properties_owner_insert ON public.hotel_group_properties
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_properties_owner_update ON public.hotel_group_properties;
CREATE POLICY hotel_group_properties_owner_update ON public.hotel_group_properties
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_properties_owner_delete ON public.hotel_group_properties;
CREATE POLICY hotel_group_properties_owner_delete ON public.hotel_group_properties
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS hotel_group_rates_owner_select ON public.hotel_group_rates;
CREATE POLICY hotel_group_rates_owner_select ON public.hotel_group_rates
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_rates_owner_insert ON public.hotel_group_rates;
CREATE POLICY hotel_group_rates_owner_insert ON public.hotel_group_rates
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_rates_owner_update ON public.hotel_group_rates;
CREATE POLICY hotel_group_rates_owner_update ON public.hotel_group_rates
  FOR UPDATE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );
DROP POLICY IF EXISTS hotel_group_rates_owner_delete ON public.hotel_group_rates;
CREATE POLICY hotel_group_rates_owner_delete ON public.hotel_group_rates
  FOR DELETE TO authenticated USING (
    EXISTS (SELECT 1 FROM public.hotel_groups g
            WHERE g.id = group_id AND g.owner_id = (SELECT auth.uid()))
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.hotel_groups,
  public.hotel_group_properties, public.hotel_group_rates TO authenticated;
REVOKE ALL ON public.hotel_groups, public.hotel_group_properties,
  public.hotel_group_rates FROM anon;

CREATE OR REPLACE FUNCTION private.guard_hotel_group_property()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_group_owner uuid;
  v_hotel_owner uuid;
  v_tier text;
BEGIN
  SELECT g.owner_id INTO v_group_owner
  FROM public.hotel_groups g WHERE g.id = NEW.group_id;
  SELECT h.owner_id INTO v_hotel_owner
  FROM public.hotels h WHERE h.id = NEW.hotel_id;
  IF v_group_owner IS NULL OR v_hotel_owner IS NULL OR v_group_owner <> v_hotel_owner THEN
    RAISE EXCEPTION 'enterprise_group_property_owner_mismatch'
      USING ERRCODE = '42501';
  END IF;
  v_tier := private.hotel_plan_tier(NEW.hotel_id);
  IF v_tier <> 'enterprise' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: multi_property'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_group_properties_enterprise_guard
  ON public.hotel_group_properties;
CREATE TRIGGER hotel_group_properties_enterprise_guard
BEFORE INSERT OR UPDATE OF group_id, hotel_id ON public.hotel_group_properties
FOR EACH ROW EXECUTE FUNCTION private.guard_hotel_group_property();

CREATE OR REPLACE FUNCTION public.apply_hotel_group_rates(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_owner uuid;
  v_updated integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT g.owner_id INTO v_owner
  FROM public.hotel_groups g WHERE g.id = p_group_id;
  IF v_owner IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  UPDATE public.hotel_rooms r
  SET rate = gr.nightly_rate
  FROM public.hotel_group_properties gp
  JOIN public.hotel_group_rates gr ON gr.group_id = gp.group_id
  WHERE gp.group_id = p_group_id
    AND gr.is_active
    AND r.hotel_id = gp.hotel_id
    AND lower(btrim(r.room_type)) = lower(btrim(gr.room_type));
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$function$;
REVOKE ALL ON FUNCTION public.apply_hotel_group_rates(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_hotel_group_rates(uuid) TO authenticated;

-- Shared authorization helpers are used only by RLS policies on the new POS tables.
CREATE OR REPLACE FUNCTION private.can_access_hotel(p_hotel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.hotels h
            WHERE h.id = p_hotel_id AND h.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.hotel_staff s
               WHERE s.hotel_id = p_hotel_id
                 AND s.auth_user_id = auth.uid()
                 AND s.active)
  );
$function$;

CREATE OR REPLACE FUNCTION private.can_manage_hotel(p_hotel_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.hotels h
            WHERE h.id = p_hotel_id AND h.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.hotel_staff s
               WHERE s.hotel_id = p_hotel_id
                 AND s.auth_user_id = auth.uid()
                 AND s.active
                 AND s.role IN ('Admin','Manager'))
  );
$function$;
REVOKE ALL ON FUNCTION private.can_access_hotel(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_manage_hotel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_access_hotel(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.can_manage_hotel(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.hotel_outlets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80),
  outlet_type text NOT NULL DEFAULT 'restaurant'
    CHECK (outlet_type IN ('restaurant','bar','kitchen','cafe','other')),
  is_primary boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hotel_id, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_outlets_one_primary_per_hotel
  ON public.hotel_outlets(hotel_id) WHERE is_primary;
CREATE INDEX IF NOT EXISTS hotel_outlets_hotel_active_idx
  ON public.hotel_outlets(hotel_id, active);

ALTER TABLE public.hotel_outlets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_outlets_member_select ON public.hotel_outlets;
CREATE POLICY hotel_outlets_member_select ON public.hotel_outlets
  FOR SELECT TO authenticated USING (private.can_access_hotel(hotel_id));
DROP POLICY IF EXISTS hotel_outlets_manager_insert ON public.hotel_outlets;
CREATE POLICY hotel_outlets_manager_insert ON public.hotel_outlets
  FOR INSERT TO authenticated WITH CHECK (private.can_manage_hotel(hotel_id));
DROP POLICY IF EXISTS hotel_outlets_manager_update ON public.hotel_outlets;
CREATE POLICY hotel_outlets_manager_update ON public.hotel_outlets
  FOR UPDATE TO authenticated USING (private.can_manage_hotel(hotel_id))
  WITH CHECK (private.can_manage_hotel(hotel_id));
DROP POLICY IF EXISTS hotel_outlets_manager_delete ON public.hotel_outlets;
CREATE POLICY hotel_outlets_manager_delete ON public.hotel_outlets
  FOR DELETE TO authenticated USING (private.can_manage_hotel(hotel_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hotel_outlets TO authenticated;
REVOKE ALL ON public.hotel_outlets FROM anon;

CREATE OR REPLACE FUNCTION private.enforce_hotel_outlet_entitlement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tier text;
  v_limit integer;
  v_count bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.hotel_id IS DISTINCT FROM OLD.hotel_id THEN
    RAISE EXCEPTION 'outlet_hotel_cannot_be_changed'
      USING ERRCODE = '23514';
  END IF;
  SELECT h.plan_tier INTO v_tier
  FROM public.hotels h WHERE h.id = NEW.hotel_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = '23503';
  END IF;
  v_limit := (private.subscription_limits(v_tier) ->> 'outlets')::integer;
  IF v_limit = 0 THEN
    RAISE EXCEPTION 'subscription_feature_not_included: pos'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.active THEN
    SELECT count(*) INTO v_count
    FROM public.hotel_outlets o
    WHERE o.hotel_id = NEW.hotel_id AND o.active
      AND (TG_OP <> 'UPDATE' OR o.id <> NEW.id);
    IF v_limit IS NOT NULL AND v_count + 1 > v_limit THEN
      RAISE EXCEPTION 'subscription_outlet_limit_reached: max % outlets on % plan',
        v_limit, v_tier USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_outlets_subscription_limit ON public.hotel_outlets;
CREATE TRIGGER hotel_outlets_subscription_limit
BEFORE INSERT OR UPDATE OF hotel_id, active ON public.hotel_outlets
FOR EACH ROW EXECUTE FUNCTION private.enforce_hotel_outlet_entitlement();

-- Keep the current table-QR path intact; add staff POS and room-charge orders beside it.
ALTER TABLE public.hotel_orders
  ADD COLUMN IF NOT EXISTS outlet_id uuid REFERENCES public.hotel_outlets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'table_qr',
  ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.hotel_rooms(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS settlement_method text NOT NULL DEFAULT 'guest_payment',
  ADD COLUMN IF NOT EXISTS room_charge_status text NOT NULL DEFAULT 'not_applicable';

ALTER TABLE public.hotel_orders
  ALTER COLUMN table_id DROP NOT NULL,
  ALTER COLUMN table_code SET DEFAULT 'POS';

ALTER TABLE public.hotel_orders
  ADD CONSTRAINT hotel_orders_source_check
    CHECK (source IN ('table_qr','staff_pos','room_pos')),
  ADD CONSTRAINT hotel_orders_settlement_method_check
    CHECK (settlement_method IN ('guest_payment','cash','mpesa','card','room_charge')),
  ADD CONSTRAINT hotel_orders_room_charge_status_check
    CHECK (room_charge_status IN ('not_applicable','posted')),
  ADD CONSTRAINT hotel_orders_source_table_check
    CHECK (
      (source = 'table_qr' AND table_id IS NOT NULL AND room_id IS NULL
        AND settlement_method = 'guest_payment'
        AND room_charge_status = 'not_applicable')
      OR (source = 'staff_pos' AND table_id IS NULL AND room_id IS NULL
        AND settlement_method <> 'room_charge'
        AND room_charge_status = 'not_applicable')
      OR (source = 'room_pos' AND table_id IS NULL AND room_id IS NOT NULL
        AND settlement_method = 'room_charge' AND room_charge_status = 'posted')
    );

CREATE INDEX IF NOT EXISTS hotel_orders_outlet_created_idx
  ON public.hotel_orders(outlet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hotel_orders_room_charge_idx
  ON public.hotel_orders(hotel_id, room_id, created_at DESC)
  WHERE source = 'room_pos';

CREATE TABLE IF NOT EXISTS public.hotel_room_charge_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL UNIQUE REFERENCES public.hotel_orders(id) ON DELETE RESTRICT,
  room_id uuid NOT NULL REFERENCES public.hotel_rooms(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  posted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hotel_room_charge_entries_room_idx
  ON public.hotel_room_charge_entries(hotel_id, room_id, posted_at DESC);
ALTER TABLE public.hotel_room_charge_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_room_charge_entries_member_select
  ON public.hotel_room_charge_entries;
CREATE POLICY hotel_room_charge_entries_member_select
  ON public.hotel_room_charge_entries
  FOR SELECT TO authenticated USING (private.can_access_hotel(hotel_id));
GRANT SELECT ON public.hotel_room_charge_entries TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.hotel_room_charge_entries FROM anon, authenticated;

CREATE OR REPLACE FUNCTION private.enforce_subscription_pos_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tier text;
  v_outlet_hotel uuid;
  v_room_hotel uuid;
BEGIN
  v_tier := private.hotel_plan_tier(NEW.hotel_id);
  IF NEW.source IN ('staff_pos','room_pos') AND v_tier = 'starter' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: pos'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.source IN ('staff_pos','room_pos') AND NEW.outlet_id IS NULL THEN
    SELECT o.id INTO NEW.outlet_id
    FROM public.hotel_outlets o
    WHERE o.hotel_id = NEW.hotel_id AND o.active AND o.is_primary
    ORDER BY o.created_at LIMIT 1;
  END IF;
  IF NEW.source IN ('staff_pos','room_pos') AND NEW.outlet_id IS NULL THEN
    RAISE EXCEPTION 'pos_outlet_required' USING ERRCODE = '23503';
  END IF;

  IF NEW.outlet_id IS NOT NULL THEN
    SELECT o.hotel_id INTO v_outlet_hotel
    FROM public.hotel_outlets o
    WHERE o.id = NEW.outlet_id AND o.active;
    IF v_outlet_hotel IS DISTINCT FROM NEW.hotel_id THEN
      RAISE EXCEPTION 'pos_outlet_property_mismatch'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.source = 'room_pos' THEN
    IF NEW.settlement_method <> 'room_charge' OR NEW.room_id IS NULL THEN
      RAISE EXCEPTION 'room_pos_requires_room_charge_and_room'
        USING ERRCODE = '23514';
    END IF;
    SELECT r.hotel_id INTO v_room_hotel
    FROM public.hotel_rooms r WHERE r.id = NEW.room_id;
    IF v_room_hotel IS DISTINCT FROM NEW.hotel_id THEN
      RAISE EXCEPTION 'room_charge_property_mismatch'
        USING ERRCODE = '23514';
    END IF;
    NEW.room_charge_status := 'posted';
  ELSIF NEW.room_id IS NOT NULL OR NEW.settlement_method = 'room_charge' THEN
    RAISE EXCEPTION 'room_charge_requires_room_pos_source'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_orders_subscription_pos_gate ON public.hotel_orders;
CREATE TRIGGER hotel_orders_subscription_pos_gate
BEFORE INSERT OR UPDATE OF hotel_id, outlet_id, source, room_id, settlement_method
ON public.hotel_orders
FOR EACH ROW EXECUTE FUNCTION private.enforce_subscription_pos_order();

CREATE OR REPLACE FUNCTION private.prevent_posted_room_charge_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.hotel_room_charge_entries e
             WHERE e.order_id = OLD.id)
     AND (NEW.hotel_id IS DISTINCT FROM OLD.hotel_id
       OR NEW.outlet_id IS DISTINCT FROM OLD.outlet_id
       OR NEW.room_id IS DISTINCT FROM OLD.room_id
       OR NEW.items IS DISTINCT FROM OLD.items
       OR NEW.total IS DISTINCT FROM OLD.total
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.settlement_method IS DISTINCT FROM OLD.settlement_method
       OR NEW.room_charge_status IS DISTINCT FROM OLD.room_charge_status) THEN
    RAISE EXCEPTION 'room_charge_order_is_immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS room_charge_order_is_immutable ON public.hotel_orders;
CREATE TRIGGER room_charge_order_is_immutable
BEFORE UPDATE ON public.hotel_orders
FOR EACH ROW EXECUTE FUNCTION private.prevent_posted_room_charge_mutation();

CREATE OR REPLACE FUNCTION private.post_hotel_room_charge()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.source = 'room_pos' AND NEW.settlement_method = 'room_charge' THEN
    INSERT INTO public.hotel_room_charge_entries
      (hotel_id, order_id, room_id, amount, posted_by)
    VALUES
      (NEW.hotel_id, NEW.id, NEW.room_id, NEW.total, auth.uid())
    ON CONFLICT (order_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_order_room_charge_post ON public.hotel_orders;
CREATE TRIGGER hotel_order_room_charge_post
AFTER INSERT ON public.hotel_orders
FOR EACH ROW EXECUTE FUNCTION private.post_hotel_room_charge();


-- Reject plan downgrades that would leave data outside the target plan entitlement.
-- Operators must remove excess resources / group memberships before changing tier.
CREATE OR REPLACE FUNCTION private.guard_hotel_subscription_downgrade()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_mode text;
  v_limits jsonb;
  v_room_limit integer;
  v_staff_limit integer;
  v_camera_limit integer;
  v_outlet_limit integer;
  v_room_count bigint;
  v_staff_count bigint;
  v_camera_count bigint;
  v_outlet_count bigint;
BEGIN
  IF NEW.plan_tier = OLD.plan_tier THEN
    RETURN NEW;
  END IF;

  -- Only enforce the constraints on a downgrade. Unknown values are rejected
  -- by the plan-tier CHECK constraint and cannot bypass this validation.
  IF CASE OLD.plan_tier
      WHEN 'enterprise' THEN 3
      WHEN 'pro' THEN 2
      ELSE 1
    END <= CASE NEW.plan_tier
      WHEN 'enterprise' THEN 3
      WHEN 'pro' THEN 2
      ELSE 1
    END THEN
    RETURN NEW;
  END IF;

  SELECT h.mode INTO v_mode
  FROM public.hotels h
  WHERE h.id = NEW.hotel_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = '23503';
  END IF;

  IF NEW.plan_tier = 'starter' AND v_mode = 'hotel_and_tables' THEN
    RAISE EXCEPTION 'subscription_downgrade_property_type_conflict: Starter supports hotel-only or restaurant-only properties'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.plan_tier <> 'enterprise' AND EXISTS (
    SELECT 1 FROM public.hotel_group_properties gp
    WHERE gp.hotel_id = NEW.hotel_id
  ) THEN
    RAISE EXCEPTION 'subscription_downgrade_enterprise_group_required: remove this property from its Enterprise group first'
      USING ERRCODE = '23514';
  END IF;

  v_limits := private.subscription_limits(NEW.plan_tier);
  v_room_limit := CASE WHEN v_mode = 'fast_food_only' THEN 0
                       ELSE (v_limits ->> 'rooms')::integer END;
  v_staff_limit := (v_limits ->> 'staff')::integer;
  v_camera_limit := (v_limits ->> 'cameras')::integer;
  v_outlet_limit := (v_limits ->> 'outlets')::integer;

  SELECT count(*) INTO v_room_count
  FROM public.hotel_rooms r WHERE r.hotel_id = NEW.hotel_id;
  IF v_room_limit IS NOT NULL AND v_room_count > v_room_limit THEN
    RAISE EXCEPTION 'subscription_downgrade_room_limit: property has % rooms; target plan allows %',
      v_room_count, v_room_limit USING ERRCODE = '23514';
  END IF;

  SELECT 1 + count(*) INTO v_staff_count
  FROM public.hotel_staff s WHERE s.hotel_id = NEW.hotel_id AND s.active;
  IF v_staff_limit IS NOT NULL AND v_staff_count > v_staff_limit THEN
    RAISE EXCEPTION 'subscription_downgrade_staff_limit: property has % active accounts including owner; target plan allows %',
      v_staff_count, v_staff_limit USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO v_camera_count
  FROM private.restaurant_cameras c
  WHERE c.hotel_id = NEW.hotel_id AND c.active;
  IF v_camera_limit IS NOT NULL AND v_camera_count > v_camera_limit THEN
    RAISE EXCEPTION 'subscription_downgrade_camera_limit: property has % active camera feeds; target plan allows %',
      v_camera_count, v_camera_limit USING ERRCODE = '23514';
  END IF;

  SELECT count(*) INTO v_outlet_count
  FROM public.hotel_outlets o
  WHERE o.hotel_id = NEW.hotel_id AND o.active;
  IF v_outlet_limit IS NOT NULL AND v_outlet_count > v_outlet_limit THEN
    RAISE EXCEPTION 'subscription_downgrade_outlet_limit: property has % active outlets; target plan allows %',
      v_outlet_count, v_outlet_limit USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_subscription_downgrade_guard
  ON private.hotel_subscriptions;
CREATE TRIGGER hotel_subscription_downgrade_guard
BEFORE UPDATE OF plan_tier ON private.hotel_subscriptions
FOR EACH ROW EXECUTE FUNCTION private.guard_hotel_subscription_downgrade();

-- Outlet stock is a per-outlet allocation ledger. It deliberately does not
-- mutate legacy property-wide hotel_stock_batches quantities.
CREATE TABLE IF NOT EXISTS public.hotel_outlet_stock_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL REFERENCES public.hotel_outlets(id) ON DELETE RESTRICT,
  stock_batch_id uuid NOT NULL REFERENCES public.hotel_stock_batches(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  low_stock numeric(14,3) NOT NULL DEFAULT 0 CHECK (low_stock >= 0),
  last_reason text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (outlet_id, stock_batch_id),
  CHECK (length(last_reason) <= 500)
);
CREATE INDEX IF NOT EXISTS hotel_outlet_stock_levels_hotel_idx
  ON public.hotel_outlet_stock_levels(hotel_id, outlet_id);

CREATE TABLE IF NOT EXISTS public.hotel_outlet_stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE RESTRICT,
  outlet_id uuid NOT NULL REFERENCES public.hotel_outlets(id) ON DELETE RESTRICT,
  stock_batch_id uuid NOT NULL REFERENCES public.hotel_stock_batches(id) ON DELETE RESTRICT,
  level_id uuid REFERENCES public.hotel_outlet_stock_levels(id) ON DELETE SET NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('opening_balance','adjustment')),
  quantity_delta numeric(14,3) NOT NULL,
  quantity_after numeric(14,3) NOT NULL CHECK (quantity_after >= 0),
  reason text NOT NULL DEFAULT '',
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(reason) <= 500)
);
CREATE INDEX IF NOT EXISTS hotel_outlet_stock_movements_hotel_idx
  ON public.hotel_outlet_stock_movements(hotel_id, outlet_id, occurred_at DESC);

ALTER TABLE public.hotel_outlet_stock_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hotel_outlet_stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hotel_outlet_stock_levels_member_select
  ON public.hotel_outlet_stock_levels;
CREATE POLICY hotel_outlet_stock_levels_member_select
  ON public.hotel_outlet_stock_levels
  FOR SELECT TO authenticated
  USING (private.can_access_hotel(hotel_id));
DROP POLICY IF EXISTS hotel_outlet_stock_levels_manager_insert
  ON public.hotel_outlet_stock_levels;
CREATE POLICY hotel_outlet_stock_levels_manager_insert
  ON public.hotel_outlet_stock_levels
  FOR INSERT TO authenticated
  WITH CHECK (private.can_manage_hotel(hotel_id));
DROP POLICY IF EXISTS hotel_outlet_stock_levels_manager_update
  ON public.hotel_outlet_stock_levels;
CREATE POLICY hotel_outlet_stock_levels_manager_update
  ON public.hotel_outlet_stock_levels
  FOR UPDATE TO authenticated
  USING (private.can_manage_hotel(hotel_id))
  WITH CHECK (private.can_manage_hotel(hotel_id));

DROP POLICY IF EXISTS hotel_outlet_stock_movements_manager_select
  ON public.hotel_outlet_stock_movements;
CREATE POLICY hotel_outlet_stock_movements_manager_select
  ON public.hotel_outlet_stock_movements
  FOR SELECT TO authenticated
  USING (private.can_manage_hotel(hotel_id));

GRANT SELECT, INSERT, UPDATE ON public.hotel_outlet_stock_levels TO authenticated;
GRANT SELECT ON public.hotel_outlet_stock_movements TO authenticated;
REVOKE ALL ON public.hotel_outlet_stock_levels,
  public.hotel_outlet_stock_movements FROM anon;

CREATE OR REPLACE FUNCTION private.guard_hotel_outlet_stock_level()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_outlet_hotel uuid;
  v_stock_hotel uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (
       NEW.hotel_id IS DISTINCT FROM OLD.hotel_id
       OR NEW.outlet_id IS DISTINCT FROM OLD.outlet_id
       OR NEW.stock_batch_id IS DISTINCT FROM OLD.stock_batch_id
  ) THEN
    RAISE EXCEPTION 'outlet_stock_identity_is_immutable'
      USING ERRCODE = '23514';
  END IF;
  SELECT o.hotel_id INTO v_outlet_hotel
  FROM public.hotel_outlets o
  WHERE o.id = NEW.outlet_id AND o.active;
  SELECT b.hotel_id INTO v_stock_hotel
  FROM public.hotel_stock_batches b
  WHERE b.id = NEW.stock_batch_id;
  IF v_outlet_hotel IS DISTINCT FROM NEW.hotel_id
     OR v_stock_hotel IS DISTINCT FROM NEW.hotel_id THEN
    RAISE EXCEPTION 'outlet_stock_property_mismatch'
      USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := now();
  IF auth.uid() IS NOT NULL THEN NEW.updated_by := auth.uid(); END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_outlet_stock_level_guard
  ON public.hotel_outlet_stock_levels;
CREATE TRIGGER hotel_outlet_stock_level_guard
BEFORE INSERT OR UPDATE ON public.hotel_outlet_stock_levels
FOR EACH ROW EXECUTE FUNCTION private.guard_hotel_outlet_stock_level();

CREATE OR REPLACE FUNCTION private.audit_hotel_outlet_stock_movement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_delta numeric(14,3);
  v_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_delta := NEW.quantity;
    v_type := 'opening_balance';
  ELSE
    v_delta := NEW.quantity - OLD.quantity;
    v_type := 'adjustment';
  END IF;
  IF v_delta <> 0 THEN
    INSERT INTO public.hotel_outlet_stock_movements
      (hotel_id, outlet_id, stock_batch_id, level_id, movement_type,
       quantity_delta, quantity_after, reason, actor_id)
    VALUES
      (NEW.hotel_id, NEW.outlet_id, NEW.stock_batch_id, NEW.id, v_type,
       v_delta, NEW.quantity, NEW.last_reason,
       coalesce(auth.uid(), NEW.updated_by));
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_outlet_stock_movement_audit
  ON public.hotel_outlet_stock_levels;
CREATE TRIGGER hotel_outlet_stock_movement_audit
AFTER INSERT OR UPDATE OF quantity ON public.hotel_outlet_stock_levels
FOR EACH ROW EXECUTE FUNCTION private.audit_hotel_outlet_stock_movement();

CREATE OR REPLACE FUNCTION private.prevent_outlet_stock_movement_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'outlet_stock_movement_log_is_append_only'
    USING ERRCODE = '42501';
END;
$function$;
DROP TRIGGER IF EXISTS hotel_outlet_stock_movement_append_only
  ON public.hotel_outlet_stock_movements;
CREATE TRIGGER hotel_outlet_stock_movement_append_only
BEFORE UPDATE OR DELETE ON public.hotel_outlet_stock_movements
FOR EACH ROW EXECUTE FUNCTION private.prevent_outlet_stock_movement_mutation();


-- Create the primary POS outlet only after the property entitlement snapshot is
-- synchronized. This avoids the subscription AFTER INSERT trigger observing the
-- hotel's pre-trial Starter snapshot while it creates the Pro-trial outlet.
CREATE OR REPLACE FUNCTION private.ensure_default_hotel_outlet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.plan_tier IN ('pro','enterprise') THEN
    INSERT INTO public.hotel_outlets(hotel_id, name, outlet_type, is_primary, active)
    VALUES (NEW.id, 'Main Outlet', 'restaurant', true, true)
    ON CONFLICT (hotel_id, name) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_subscription_default_outlet
  ON private.hotel_subscriptions;
DROP TRIGGER IF EXISTS hotel_default_outlet_after_entitlement
  ON public.hotels;
CREATE TRIGGER hotel_default_outlet_after_entitlement
AFTER UPDATE OF plan_tier ON public.hotels
FOR EACH ROW WHEN (NEW.plan_tier IN ('pro','enterprise')
  AND OLD.plan_tier IS DISTINCT FROM NEW.plan_tier)
EXECUTE FUNCTION private.ensure_default_hotel_outlet();

-- Materialize the main outlet for legacy Pro/Enterprise properties that were synced
-- before the outlet trigger existed. The unique key makes this safe on reruns.
INSERT INTO public.hotel_outlets(hotel_id, name, outlet_type, is_primary, active)
SELECT h.id, 'Main Outlet', 'restaurant', true, true
FROM public.hotels h
WHERE h.plan_tier IN ('pro','enterprise')
ON CONFLICT (hotel_id, name) DO NOTHING;


-- Explicit grants keep the outlet stock ledger append-only for authenticated users.
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.hotel_outlet_stock_levels FROM authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.hotel_outlet_stock_movements FROM authenticated;
REVOKE ALL ON public.hotel_outlet_stock_levels,
  public.hotel_outlet_stock_movements FROM anon;

-- Owner-driven tier changes are atomic and preserve prior invoice history.
-- The new amount is used for future invoices; any current due invoice must be settled first.
CREATE OR REPLACE FUNCTION public.billing_change_plan(
  p_hotel uuid,
  p_plan_tier text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_sub private.hotel_subscriptions%rowtype;
  v_amount numeric(12,2);
  v_mode text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_plan_tier NOT IN ('starter','pro','enterprise') THEN
    RAISE EXCEPTION 'invalid_subscription_plan' USING ERRCODE = '22023';
  END IF;

  SELECT h.mode INTO v_mode
  FROM public.hotels h
  WHERE h.id = p_hotel AND h.owner_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_plan_tier = 'starter' AND v_mode = 'hotel_and_tables' THEN
    RAISE EXCEPTION 'subscription_property_type_not_included: Starter supports hotel-only or restaurant-only properties'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_sub
  FROM private.hotel_subscriptions s
  WHERE s.hotel_id = p_hotel
  FOR UPDATE;
  IF NOT FOUND OR v_sub.status NOT IN ('trial','active') THEN
    RAISE EXCEPTION 'subscription_not_changeable' USING ERRCODE = '55000';
  END IF;

  -- Keeping the current tier is a no-op. In particular, do not normalize a
  -- grandfathered customer's legacy invoice amount when the owner re-saves it.
  IF p_plan_tier = v_sub.plan_tier THEN
    RETURN jsonb_build_object(
      'hotel_id', p_hotel,
      'plan_tier', v_sub.plan_tier,
      'amount_kes', v_sub.amount_kes,
      'trial_ends_at', v_sub.trial_ends_at,
      'effective_at', now(),
      'unchanged', true
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM private.billing_invoices i
    WHERE i.hotel_id = p_hotel AND i.status = 'due'
  ) THEN
    RAISE EXCEPTION 'subscription_open_invoice_must_be_paid_before_plan_change'
      USING ERRCODE = '55000';
  END IF;

  v_amount := CASE p_plan_tier
    WHEN 'starter' THEN 1200
    WHEN 'pro' THEN 2000
    WHEN 'enterprise' THEN 2700
  END;

  UPDATE private.hotel_subscriptions
  SET plan_tier = p_plan_tier,
      amount_kes = v_amount,
      note = coalesce(note,'') || CASE WHEN note IS NULL OR note = '' THEN '' ELSE E'\n' END
             || 'Plan changed to ' || p_plan_tier || ' by owner on ' || now()::date::text,
      updated_at = now()
  WHERE hotel_id = p_hotel;

  RETURN jsonb_build_object(
    'hotel_id', p_hotel,
    'plan_tier', p_plan_tier,
    'amount_kes', v_amount,
    'trial_ends_at', v_sub.trial_ends_at,
    'effective_at', now()
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.billing_change_plan(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_change_plan(uuid,text) TO authenticated;

-- Staff POS order creation is a tightly scoped RPC because the existing guest QR
-- order table intentionally has no direct authenticated INSERT policy.
CREATE OR REPLACE FUNCTION public.create_pos_order(
  p_hotel uuid,
  p_outlet uuid,
  p_lines jsonb,
  p_settlement_method text,
  p_room_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tier text;
  v_mode text;
  v_is_owner boolean;
  v_is_staff boolean;
  v_item record;
  v_line jsonb;
  v_quantity integer;
  v_lines jsonb := '[]'::jsonb;
  v_total numeric(12,2) := 0;
  v_line_total numeric(12,2);
  v_order_id uuid := gen_random_uuid();
  v_room_number text;
  v_source text;
  v_outlet_hotel uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT h.owner_id = auth.uid(), h.mode
  INTO v_is_owner, v_mode
  FROM public.hotels h
  WHERE h.id = p_hotel AND h.billing_blocked_at IS NULL
    AND h.suspended_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_live' USING ERRCODE = '42501';
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.hotel_staff s
    WHERE s.hotel_id = p_hotel AND s.auth_user_id = auth.uid()
      AND s.active AND s.role IN ('Admin','Manager','Waiter')
  ) INTO v_is_staff;
  IF NOT coalesce(v_is_owner,false) AND NOT v_is_staff THEN
    RAISE EXCEPTION 'pos_role_not_authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT private.hotel_is_live(p_hotel) THEN
    RAISE EXCEPTION 'hotel_not_live' USING ERRCODE = '42501';
  END IF;

  v_tier := private.hotel_plan_tier(p_hotel);
  IF v_tier = 'starter' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: pos'
      USING ERRCODE = '23514';
  END IF;
  IF p_settlement_method IS NULL OR p_settlement_method NOT IN ('cash','mpesa','card','room_charge') THEN
    RAISE EXCEPTION 'invalid_pos_settlement_method' USING ERRCODE = '22023';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) < 1
     OR jsonb_array_length(p_lines) > 100 THEN
    RAISE EXCEPTION 'pos_order_requires_1_to_100_lines' USING ERRCODE = '22023';
  END IF;

  SELECT o.hotel_id INTO v_outlet_hotel
  FROM public.hotel_outlets o
  WHERE o.id = p_outlet AND o.active;
  IF v_outlet_hotel IS DISTINCT FROM p_hotel THEN
    RAISE EXCEPTION 'pos_outlet_property_mismatch' USING ERRCODE = '23514';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    IF jsonb_typeof(v_line) <> 'object'
       OR coalesce(v_line ->> 'menu_item_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
       OR coalesce(v_line ->> 'quantity','') !~ '^[1-9][0-9]{0,2}$' THEN
      RAISE EXCEPTION 'invalid_pos_order_line' USING ERRCODE = '22023';
    END IF;
    v_quantity := (v_line ->> 'quantity')::integer;
    IF v_quantity > 50 THEN
      RAISE EXCEPTION 'pos_quantity_limit_exceeded' USING ERRCODE = '22023';
    END IF;
    SELECT m.id, m.name, m.price, m.available
    INTO v_item
    FROM public.hotel_menu m
    WHERE m.id = (v_line ->> 'menu_item_id')::uuid
      AND m.hotel_id = p_hotel
      AND m.available;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'pos_menu_item_unavailable_or_not_found' USING ERRCODE = '23503';
    END IF;
    v_line_total := round(v_item.price * v_quantity,2);
    v_total := v_total + v_line_total;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'menu_item_id', v_item.id,
      'name', v_item.name,
      'quantity', v_quantity,
      'unit_price', v_item.price,
      'line_total', v_line_total
    ));
  END LOOP;

  IF p_settlement_method = 'room_charge' THEN
    IF p_room_id IS NULL THEN
      RAISE EXCEPTION 'room_charge_requires_room' USING ERRCODE = '23502';
    END IF;
    SELECT r.number INTO v_room_number
    FROM public.hotel_rooms r
    WHERE r.id = p_room_id AND r.hotel_id = p_hotel
      AND r.status = 'Occupied';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'room_charge_requires_an_occupied_room'
        USING ERRCODE = '23514';
    END IF;
    v_source := 'room_pos';
  ELSE
    IF p_room_id IS NOT NULL THEN
      RAISE EXCEPTION 'room_id_not_allowed_for_non_room_charge'
        USING ERRCODE = '22023';
    END IF;
    v_source := 'staff_pos';
    v_room_number := 'POS';
  END IF;

  INSERT INTO public.hotel_orders
    (id, hotel_id, table_id, table_code, items, total, source, outlet_id,
     room_id, settlement_method, room_charge_status, payment_status)
  VALUES
    (v_order_id, p_hotel, NULL, v_room_number, v_lines, v_total, v_source,
     p_outlet, p_room_id, p_settlement_method,
     CASE WHEN v_source = 'room_pos' THEN 'posted' ELSE 'not_applicable' END,
     'unpaid');

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'source', v_source,
    'settlement_method', p_settlement_method,
    'room_charge_status', CASE WHEN v_source = 'room_pos' THEN 'posted' ELSE 'not_applicable' END,
    'payment_status', 'unpaid',
    'message', CASE WHEN v_source = 'room_pos'
      THEN 'Order posted to the room-charge ledger; no payment was collected.'
      ELSE 'Order recorded. Payment remains unverified and unpaid in iHotel.' END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.create_pos_order(uuid,uuid,jsonb,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pos_order(uuid,uuid,jsonb,text,uuid) TO authenticated;

       OR coalesce(v_line ->> 'quantity','') !~ '^[1-9][0-9]{0,2}$' THEN
      RAISE EXCEPTION 'invalid_pos_order_line' USING ERRCODE = '22023';
    END IF;
    v_quantity := (v_line ->> 'quantity')::integer;
    IF v_quantity > 50 THEN
      RAISE EXCEPTION 'pos_quantity_limit_exceeded' USING ERRCODE = '22023';
    END IF;
    SELECT m.id, m.name, m.price, m.available
    INTO v_item
    FROM public.hotel_menu m
    WHERE m.id = (v_line ->> 'menu_item_id')::uuid
      AND m.hotel_id = p_hotel
      AND m.available;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'pos_menu_item_unavailable_or_not_found' USING ERRCODE = '23503';
    END IF;
    v_line_total := round(v_item.price * v_quantity,2);
    v_total := v_total + v_line_total;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'menu_item_id', v_item.id,
      'name', v_item.name,
      'quantity', v_quantity,
      'unit_price', v_item.price,
      'line_total', v_line_total
    ));
  END LOOP;

  IF p_settlement_method = 'room_charge' THEN
    IF p_room_id IS NULL THEN
      RAISE EXCEPTION 'room_charge_requires_room' USING ERRCODE = '23502';
    END IF;
    SELECT r.number INTO v_room_number
    FROM public.hotel_rooms r
    WHERE r.id = p_room_id AND r.hotel_id = p_hotel
      AND r.status = 'Occupied';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'room_charge_requires_an_occupied_room'
        USING ERRCODE = '23514';
    END IF;
    v_source := 'room_pos';
  ELSE
    IF p_room_id IS NOT NULL THEN
      RAISE EXCEPTION 'room_id_not_allowed_for_non_room_charge'
        USING ERRCODE = '22023';
    END IF;
    v_source := 'staff_pos';
    v_room_number := 'POS';
  END IF;

  INSERT INTO public.hotel_orders
    (id, hotel_id, table_id, table_code, items, total, source, outlet_id,
     room_id, settlement_method, room_charge_status, payment_status)
  VALUES
    (v_order_id, p_hotel, NULL, v_room_number, v_lines, v_total, v_source,
     p_outlet, p_room_id, p_settlement_method,
     CASE WHEN v_source = 'room_pos' THEN 'posted' ELSE 'not_applicable' END,
     'unpaid');

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'total', v_total,
    'source', v_source,
    'settlement_method', p_settlement_method,
    'room_charge_status', CASE WHEN v_source = 'room_pos' THEN 'posted' ELSE 'not_applicable' END,
    'payment_status', 'unpaid',
    'message', CASE WHEN v_source = 'room_pos'
      THEN 'Order posted to the room-charge ledger; no payment was collected.'
      ELSE 'Order recorded. Payment remains unverified and unpaid in iHotel.' END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.create_pos_order(uuid,uuid,jsonb,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pos_order(uuid,uuid,jsonb,text,uuid) TO authenticated;


-- Keep the no-argument RPC compatible while allowing the owner to load billing
-- for the property currently selected in the multi-property workspace picker.
CREATE OR REPLACE FUNCTION public.billing_my_status(p_hotel uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_h public.hotels%rowtype;
  v_sub private.hotel_subscriptions%rowtype;
  st private.billing_settings%rowtype;
  v_invoices jsonb;
  v_open jsonb;
  v_properties jsonb;
  v_tier text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_h
  FROM public.hotels h
  WHERE h.owner_id = auth.uid()
    AND h.id = p_hotel
  ORDER BY h.created_at, h.id
  LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'applicable', false,
      'properties', '[]'::jsonb
    );
  END IF;

  SELECT * INTO st FROM private.billing_settings WHERE id = 1;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', h.id,
    'name', h.name,
    'created_at', h.created_at,
    'plan_tier', coalesce(s.plan_tier, 'starter'),
    'status', coalesce(s.status, 'not_started'),
    'amount_kes', coalesce(s.amount_kes, st.default_amount),
    'trial_ends_at', s.trial_ends_at,
    'next_due_at', s.next_due_at,
    'blocked', h.billing_blocked_at IS NOT NULL
  ) ORDER BY h.created_at, h.id), '[]'::jsonb)
  INTO v_properties
  FROM public.hotels h
  LEFT JOIN private.hotel_subscriptions s ON s.hotel_id = h.id
  WHERE h.owner_id = auth.uid();
  SELECT * INTO v_sub FROM private.hotel_subscriptions
  WHERE hotel_id = v_h.id;
  v_tier := coalesce(v_sub.plan_tier, v_h.plan_tier, 'starter');

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'number', i.number, 'amount_kes', i.amount_kes,
    'status', i.status, 'period_start', i.period_start, 'period_end', i.period_end,
    'due_at', i.due_at, 'paid_at', i.paid_at, 'payment_method', i.payment_method
  ) ORDER BY i.period_start DESC), '[]'::jsonb)
  INTO v_invoices
  FROM (
    SELECT * FROM private.billing_invoices
    WHERE hotel_id = v_h.id ORDER BY period_start DESC LIMIT 24
  ) i;

  SELECT to_jsonb(x) INTO v_open
  FROM (
    SELECT i.id, i.number, i.amount_kes, i.status, i.due_at,
      greatest(0, ceil(extract(epoch FROM
        (i.due_at + make_interval(hours => st.grace_hours) - now())) / 3600)) AS hours_left
    FROM private.billing_invoices i
    WHERE i.hotel_id = v_h.id AND i.status = 'due'
    ORDER BY i.due_at LIMIT 1
  ) x;

  RETURN jsonb_build_object(
    'applicable', coalesce(v_sub.status IN ('trial','active','blocked'), false),
    'hotel', v_h.name,
    'hotel_id', v_h.id,
    'status', coalesce(v_sub.status, 'not_started'),
    'plan_tier', v_tier,
    'plan_limits', private.subscription_limits(v_tier),
    'amount_kes', coalesce(v_sub.amount_kes, st.default_amount),
    'next_due_at', v_sub.next_due_at,
    'last_paid_at', v_sub.last_paid_at,
    'trial_ends_at', v_sub.trial_ends_at,
    'trial_days_left', CASE WHEN v_sub.status = 'trial' AND v_sub.trial_ends_at IS NOT NULL
      THEN greatest(0, ceil(extract(epoch FROM (v_sub.trial_ends_at - now())) / 86400))::integer
      ELSE 0 END,
    'blocked', v_h.billing_blocked_at IS NOT NULL,
    'blocked_at', v_h.billing_blocked_at,
    'grace_hours', st.grace_hours,
    'currency', st.currency,
    'gateway_mode', st.gateway_mode,
    'open_invoice', v_open,
    'invoices', v_invoices,
    'properties', v_properties
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.billing_my_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.billing_my_status(uuid) TO authenticated;


-- Enterprise-only server-side operational export. Tax fields are intentionally omitted:
-- this export is not an eTIMS invoice or tax filing and requires separate tax configuration.
CREATE OR REPLACE FUNCTION public.enterprise_order_export(
  p_hotel uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (
  order_id uuid,
  created_at timestamptz,
  source text,
  outlet_name text,
  room_or_table text,
  order_status text,
  payment_status text,
  settlement_method text,
  room_charge_status text,
  amount_kes numeric,
  payment_reference text,
  paid_at timestamptz,
  items jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_manage_hotel(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF private.hotel_plan_tier(p_hotel) <> 'enterprise' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: enterprise_exports'
      USING ERRCODE = '23514';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to <= p_from
     OR p_to > p_from + interval '366 days' THEN
    RAISE EXCEPTION 'invalid_export_date_range: maximum 366 days'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.created_at,
    coalesce(o.source, 'table_qr'),
    coalesce(outlet.name, ''),
    CASE
      WHEN o.source = 'room_pos' THEN 'Room ' || coalesce(o.table_code, '')
      WHEN o.source = 'staff_pos' THEN 'Staff POS'
      ELSE 'Table ' || coalesce(o.table_code, '')
    END,
    o.status,
    o.payment_status,
    o.settlement_method,
    o.room_charge_status,
    o.total,
    o.payment_reference,
    o.paid_at,
    o.items
  FROM public.hotel_orders o
  LEFT JOIN public.hotel_outlets outlet ON outlet.id = o.outlet_id
  WHERE o.hotel_id = p_hotel
    AND o.created_at >= p_from
    AND o.created_at < p_to
  ORDER BY o.created_at
  LIMIT 5000;
END;
$function$;
REVOKE ALL ON FUNCTION public.enterprise_order_export(uuid,timestamptz,timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enterprise_order_export(uuid,timestamptz,timestamptz)
  TO authenticated;


-- Keep super-admin billing tools aligned with the tier model. New manual trials also
-- start as Pro; existing subscriptions retain their current tier when re-trialed.
CREATE OR REPLACE FUNCTION public.super_admin_start_billing(
  p_hotel uuid,
  p_amount numeric,
  p_first_due timestamptz,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_h public.hotels%rowtype;
  v_tier text;
BEGIN
  PERFORM private.require_super_admin(p_reason, 15);
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN
    RAISE EXCEPTION 'invalid_amount' USING ERRCODE = '22023';
  END IF;
  IF p_first_due IS NULL THEN
    RAISE EXCEPTION 'invalid_date' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_h FROM public.hotels WHERE id = p_hotel;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = 'P0002';
  END IF;
  v_tier := CASE
    WHEN v_h.mode = 'hotel_and_tables' THEN 'pro'
    WHEN p_amount >= 2700 THEN 'enterprise'
    WHEN p_amount >= 2000 THEN 'pro'
    ELSE 'starter'
  END;

  INSERT INTO private.hotel_subscriptions
    (hotel_id, status, amount_kes, plan_tier, next_due_at, started_at, note)
  VALUES
    (p_hotel, 'active', p_amount, v_tier, p_first_due, now(), 'Started by super admin')
  ON CONFLICT (hotel_id) DO UPDATE
    SET status = 'active',
        amount_kes = excluded.amount_kes,
        next_due_at = excluded.next_due_at,
        updated_at = now();

  PERFORM private.super_admin_log('start_billing', 'hotel', p_hotel::text, p_reason,
    jsonb_build_object('name', v_h.name, 'amount_kes', p_amount, 'first_due', p_first_due));
  INSERT INTO private.billing_events (hotel_id, event, detail, actor_id)
  VALUES (p_hotel, 'billing_started',
    jsonb_build_object('amount_kes', p_amount, 'first_due', p_first_due), auth.uid());
  RETURN jsonb_build_object('ok', true, 'hotel', v_h.name,
    'amount_kes', p_amount, 'first_due', p_first_due, 'plan_tier', v_tier);
END;
$function$;

CREATE OR REPLACE FUNCTION public.super_admin_start_trial(
  p_hotel uuid,
  p_days integer,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_h public.hotels%rowtype;
  v_days integer;
  v_plan_tier text;
  v_amount numeric(12,2);
BEGIN
  PERFORM private.require_super_admin(p_reason, 15);
  v_days := least(greatest(coalesce(p_days,7),1),90);
  SELECT * INTO v_h FROM public.hotels WHERE id = p_hotel;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT s.plan_tier, s.amount_kes INTO v_plan_tier, v_amount
  FROM private.hotel_subscriptions s WHERE s.hotel_id = p_hotel;
  v_plan_tier := coalesce(v_plan_tier, 'pro');
  v_amount := coalesce(v_amount, 2000);

  INSERT INTO private.hotel_subscriptions
    (hotel_id, status, amount_kes, plan_tier, next_due_at, trial_ends_at, started_at, note)
  VALUES
    (p_hotel, 'trial', v_amount, v_plan_tier,
     now() + make_interval(days => v_days),
     now() + make_interval(days => v_days),
     now(), 'Pro trial granted by super admin')
  ON CONFLICT (hotel_id) DO UPDATE
    SET status = 'trial',
        trial_ends_at = now() + make_interval(days => v_days),
        next_due_at = now() + make_interval(days => v_days),
        blocked_at = null,
        updated_at = now();

  UPDATE public.hotels
  SET billing_blocked_at = null, billing_blocked_reason = null
  WHERE id = p_hotel;
  PERFORM private.super_admin_log('start_trial', 'hotel', p_hotel::text, p_reason,
    jsonb_build_object('name', v_h.name, 'days', v_days));
  INSERT INTO private.billing_events (hotel_id, event, detail, actor_id)
  VALUES (p_hotel, 'trial_started', jsonb_build_object('days', v_days), auth.uid());
  RETURN jsonb_build_object('ok', true, 'hotel', v_h.name, 'days', v_days,
    'trial_ends_at', now() + make_interval(days => v_days),
    'plan_tier', v_plan_tier, 'amount_kes', v_amount);
END;
$function$;


-- Starter properties may keep legacy gateway configuration stored, but must not
-- activate automated M-Pesa/card collection. This is additive and does not rewrite
-- or delete the existing payment settings or merchant credentials.
CREATE OR REPLACE FUNCTION private.enforce_payment_settings_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.enabled
     AND (NEW.mpesa_enabled OR NEW.card_enabled)
     AND private.hotel_plan_tier(NEW.hotel_id) = 'starter' THEN
    RAISE EXCEPTION 'subscription_feature_not_included: automated_payments'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_payment_settings_subscription_gate
  ON public.hotel_payment_settings;
CREATE TRIGGER hotel_payment_settings_subscription_gate
BEFORE INSERT OR UPDATE OF enabled, mpesa_enabled, card_enabled, hotel_id
ON public.hotel_payment_settings
FOR EACH ROW EXECUTE FUNCTION private.enforce_payment_settings_subscription();

-- Guest QR menus must not advertise automated payment methods to Starter users.
-- Existing menu ordering, restaurant content and account credentials remain untouched.
CREATE OR REPLACE FUNCTION public.guest_table_menu(p_table_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'table', jsonb_build_object(
      'code', t.code, 'name', t.name, 'zone', t.zone, 'seats', t.seats
    ),
    'hotel', jsonb_build_object(
      'name', h.name, 'logo', h.logo_data,
      'template', coalesce(d.template, 2), 'banner_path', d.banner_path
    ),
    'ordering_enabled', h.mode IN ('hotel_and_tables', 'fast_food_only'),
    'payment_options', CASE
      WHEN private.hotel_plan_tier(h.id) IN ('pro','enterprise') THEN coalesce((
        SELECT jsonb_agg(
          jsonb_build_object(
            'account_type', a.account_type,
            'label', CASE WHEN a.account_type = 'till'
              THEN 'Buy Goods Till' ELSE 'Paybill' END
          )
          ORDER BY a.account_type
        )
        FROM public.hotel_mpesa_accounts a
        JOIN public.hotel_payment_settings s ON s.hotel_id = a.hotel_id
        WHERE a.hotel_id = h.id
          AND a.enabled = true
          AND s.enabled = true
          AND s.mpesa_enabled = true
      ), '[]'::jsonb)
      ELSE '[]'::jsonb
    END,
    'menu', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', m.id, 'name', m.name, 'category', m.category,
          'price', m.price, 'photo_path', p.photo_path
        )
        ORDER BY m.category, m.name, m.id
      )
      FROM public.hotel_menu m
      LEFT JOIN public.hotel_menu_photos p
        ON p.menu_id = m.id AND p.hotel_id = m.hotel_id
      WHERE m.hotel_id = h.id AND m.available = true
    ), '[]'::jsonb)
  )
  FROM public.hotel_tables t
  JOIN public.hotels h ON h.id = t.hotel_id
  LEFT JOIN public.hotel_menu_design d ON d.hotel_id = h.id
  WHERE t.id = p_table_id
    AND h.suspended_at IS NULL
    AND h.billing_blocked_at IS NULL;
$function$;


-- Pro / Enterprise M-Pesa audit report. Only provider-verified succeeded intents
-- contribute to collected totals. This is not a bank settlement reconciliation.
CREATE OR REPLACE FUNCTION public.hotel_mpesa_audit_report(
  p_hotel uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_total bigint;
  v_succeeded bigint;
  v_failed bigint;
  v_pending bigint;
  v_collected numeric(14,2);
  v_rows jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_manage_hotel(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF private.hotel_plan_tier(p_hotel) NOT IN ('pro','enterprise') THEN
    RAISE EXCEPTION 'subscription_feature_not_included: mpesa_audit'
      USING ERRCODE = '23514';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to <= p_from
     OR p_to > p_from + interval '366 days' THEN
    RAISE EXCEPTION 'invalid_audit_date_range: maximum 366 days'
      USING ERRCODE = '22023';
  END IF;

  SELECT
    count(*),
    count(*) FILTER (WHERE i.status = 'succeeded'),
    count(*) FILTER (WHERE i.status IN ('failed','cancelled')),
    count(*) FILTER (WHERE i.status IN ('created','pending')),
    coalesce(sum(i.amount) FILTER (WHERE i.status = 'succeeded'), 0)
  INTO v_total, v_succeeded, v_failed, v_pending, v_collected
  FROM public.hotel_payment_intents i
  WHERE i.hotel_id = p_hotel
    AND i.payment_method = 'mpesa'
    AND i.provider = 'daraja'
    AND i.created_at >= p_from
    AND i.created_at < p_to;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id,
    'created_at', x.created_at,
    'status', x.status,
    'amount_kes', x.amount,
    'account_type', x.mpesa_account_type,
    'receipt', x.provider_reference,
    'merchant_reference', x.merchant_reference,
    'phone_masked', x.phone_masked
  ) ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      i.id, i.created_at, i.status, i.amount,
      i.mpesa_account_type, i.provider_reference,
      i.merchant_reference,
      CASE WHEN i.phone_number IS NULL THEN NULL
        ELSE '••••••' || right(i.phone_number, 3) END AS phone_masked
    FROM public.hotel_payment_intents i
    WHERE i.hotel_id = p_hotel
      AND i.payment_method = 'mpesa'
      AND i.provider = 'daraja'
      AND i.created_at >= p_from
      AND i.created_at < p_to
    ORDER BY i.created_at DESC
    LIMIT 1000
  ) x;

  RETURN jsonb_build_object(
    'total_attempts', v_total,
    'succeeded', v_succeeded,
    'failed', v_failed,
    'pending', v_pending,
    'collected_kes', v_collected,
    'truncated', v_total > 1000,
    'transactions', v_rows
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_mpesa_audit_report(uuid,timestamptz,timestamptz)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_mpesa_audit_report(uuid,timestamptz,timestamptz)
  TO authenticated;


-- Room-charge and outlet-stock balances are management records, not waiter-facing
-- data. Restrict direct authenticated reads to owners, Admins, and Managers.
DROP POLICY IF EXISTS hotel_room_charge_entries_member_select
  ON public.hotel_room_charge_entries;
CREATE POLICY hotel_room_charge_entries_manager_select
  ON public.hotel_room_charge_entries
  FOR SELECT TO authenticated
  USING (private.can_manage_hotel(hotel_id));

DROP POLICY IF EXISTS hotel_outlet_stock_levels_member_select
  ON public.hotel_outlet_stock_levels;
CREATE POLICY hotel_outlet_stock_levels_manager_select
  ON public.hotel_outlet_stock_levels
  FOR SELECT TO authenticated
  USING (private.can_manage_hotel(hotel_id));


-- The legacy order-mode trigger is for guest QR ordering. Pro/Enterprise staff POS
-- is independent of QR/table-order mode and must also work in hotel-only properties.
CREATE OR REPLACE FUNCTION private.order_mode_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.source IN ('staff_pos','room_pos') THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.hotels h
    WHERE h.id = NEW.hotel_id
      AND h.mode IN ('hotel_and_tables','fast_food_only')
  ) THEN
    RAISE EXCEPTION 'Ordering is not enabled for this hotel';
  END IF;
  RETURN NEW;
END;
$function$;

-- Authenticated direct table writes must be tenant-member scoped. Guest QR orders
-- continue through their existing SECURITY DEFINER RPC; service-role webhooks bypass
-- RLS as before. This closes the legacy broad hotel_live_all cross-tenant policy.
DROP POLICY IF EXISTS hotel_orders_authenticated_member_gate
  ON public.hotel_orders;
CREATE POLICY hotel_orders_authenticated_member_gate
  ON public.hotel_orders
  AS RESTRICTIVE
  FOR ALL TO authenticated
  USING (
    private.can_access_hotel(hotel_id)
    AND (private.hotel_is_live(hotel_id) OR private.billing_owner_read(hotel_id))
  )
  WITH CHECK (
    private.can_access_hotel(hotel_id)
    AND private.hotel_is_live(hotel_id)
  );


CREATE OR REPLACE FUNCTION private.prevent_room_charge_entry_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'room_charge_ledger_is_append_only'
    USING ERRCODE = '42501';
END;
$function$;
DROP TRIGGER IF EXISTS hotel_room_charge_entry_append_only
  ON public.hotel_room_charge_entries;
CREATE TRIGGER hotel_room_charge_entry_append_only
BEFORE UPDATE OR DELETE ON public.hotel_room_charge_entries
FOR EACH ROW EXECUTE FUNCTION private.prevent_room_charge_entry_mutation();


-- Starter manual payment receipts. These records are explicitly staff-entered and
-- never initiate or imply an automated payment-provider confirmation.
CREATE OR REPLACE FUNCTION private.can_record_manual_payment(p_hotel uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.hotels h
            WHERE h.id = p_hotel AND h.owner_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.hotel_staff s
               WHERE s.hotel_id = p_hotel
                 AND s.auth_user_id = auth.uid()
                 AND s.active
                 AND s.role IN ('Admin','Manager','Reception'))
  );
$function$;
REVOKE ALL ON FUNCTION private.can_record_manual_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_record_manual_payment(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.hotel_manual_payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE RESTRICT,
  order_id uuid REFERENCES public.hotel_orders(id) ON DELETE RESTRICT,
  room_id uuid REFERENCES public.hotel_rooms(id) ON DELETE RESTRICT,
  receipt_number text NOT NULL UNIQUE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  payment_method text NOT NULL
    CHECK (payment_method IN ('cash','mpesa_manual','card_manual','bank_transfer','other')),
  reference_number text NOT NULL DEFAULT '' CHECK (length(reference_number) <= 120),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  received_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (order_id IS NOT NULL OR room_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hotel_manual_payment_records_hotel_created_idx
  ON public.hotel_manual_payment_records(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hotel_manual_payment_records_order_idx
  ON public.hotel_manual_payment_records(order_id, created_at DESC)
  WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS hotel_manual_payment_records_room_idx
  ON public.hotel_manual_payment_records(room_id, created_at DESC)
  WHERE room_id IS NOT NULL;

ALTER TABLE public.hotel_manual_payment_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_manual_payment_records_select
  ON public.hotel_manual_payment_records;
CREATE POLICY hotel_manual_payment_records_select
  ON public.hotel_manual_payment_records
  FOR SELECT TO authenticated
  USING (private.can_record_manual_payment(hotel_id));
GRANT SELECT ON public.hotel_manual_payment_records TO authenticated;
REVOKE ALL ON public.hotel_manual_payment_records FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.hotel_manual_payment_records FROM anon, authenticated;

CREATE OR REPLACE FUNCTION private.prevent_manual_payment_record_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'manual_payment_receipts_are_append_only'
    USING ERRCODE = '42501';
END;
$function$;
DROP TRIGGER IF EXISTS hotel_manual_payment_receipt_append_only
  ON public.hotel_manual_payment_records;
CREATE TRIGGER hotel_manual_payment_receipt_append_only
BEFORE UPDATE OR DELETE ON public.hotel_manual_payment_records
FOR EACH ROW EXECUTE FUNCTION private.prevent_manual_payment_record_mutation();

CREATE OR REPLACE FUNCTION public.hotel_manual_payment_options(p_hotel uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rooms jsonb;
  v_orders jsonb;
  v_receipts jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_record_manual_payment(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'number', x.number, 'room_type', x.room_type, 'status', x.status
  ) ORDER BY x.number), '[]'::jsonb)
  INTO v_rooms
  FROM (
    SELECT r.id, r.number, r.room_type, r.status
    FROM public.hotel_rooms r
    WHERE r.hotel_id = p_hotel
    ORDER BY r.number
    LIMIT 250
  ) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id, 'table_code', x.table_code, 'source', x.source,
    'total', x.total, 'payment_status', x.payment_status,
    'created_at', x.created_at
  ) ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT o.id, o.table_code, o.source, o.total,
      o.payment_status, o.created_at
    FROM public.hotel_orders o
    WHERE o.hotel_id = p_hotel
      AND o.status <> 'Cancelled'
      AND o.payment_status NOT IN ('paid','refunded')
    ORDER BY o.created_at DESC
    LIMIT 100
  ) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'receipt_number', x.receipt_number,
    'amount', x.amount,
    'payment_method', x.payment_method,
    'reference_number', x.reference_number,
    'notes', x.notes,
    'created_at', x.created_at,
    'room_number', x.room_number,
    'order_label', x.order_label
  ) ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_receipts
  FROM (
    SELECT r.receipt_number, r.amount, r.payment_method,
      r.reference_number, r.notes, r.created_at,
      rm.number AS room_number,
      CASE WHEN o.source = 'room_pos' THEN 'Room ' || coalesce(o.table_code,'')
           WHEN o.source = 'staff_pos' THEN 'Staff POS'
           WHEN o.id IS NOT NULL THEN 'Table ' || coalesce(o.table_code,'')
           ELSE NULL END AS order_label
    FROM public.hotel_manual_payment_records r
    LEFT JOIN public.hotel_rooms rm ON rm.id = r.room_id
    LEFT JOIN public.hotel_orders o ON o.id = r.order_id
    WHERE r.hotel_id = p_hotel
    ORDER BY r.created_at DESC
    LIMIT 20
  ) x;

  RETURN jsonb_build_object(
    'rooms', v_rooms,
    'orders', v_orders,
    'recent_receipts', v_receipts
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_manual_payment_options(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_manual_payment_options(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_hotel_manual_payment(
  p_hotel uuid,
  p_order_id uuid,
  p_room_id uuid,
  p_amount numeric,
  p_payment_method text,
  p_reference_number text DEFAULT '',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_owner boolean;
  v_live boolean;
  v_order record;
  v_room_hotel uuid;
  v_room_id uuid := p_room_id;
  v_provider_paid numeric(12,2) := 0;
  v_manual_paid numeric(12,2) := 0;
  v_remaining numeric(12,2);
  v_new_paid numeric(12,2);
  v_receipt text;
  v_id uuid := gen_random_uuid();
  v_now timestamptz := now();
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_record_manual_payment(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT private.hotel_is_live(p_hotel) THEN
    RAISE EXCEPTION 'hotel_inactive' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 1000000 THEN
    RAISE EXCEPTION 'invalid_payment_amount' USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IS NULL OR p_payment_method NOT IN
    ('cash','mpesa_manual','card_manual','bank_transfer','other') THEN
    RAISE EXCEPTION 'invalid_manual_payment_method' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_reference_number,'')) > 120
     OR length(coalesce(p_notes,'')) > 500 THEN
    RAISE EXCEPTION 'payment_reference_or_notes_too_long' USING ERRCODE = '22023';
  END IF;
  IF p_order_id IS NULL AND p_room_id IS NULL THEN
    RAISE EXCEPTION 'payment_requires_an_order_or_room' USING ERRCODE = '22023';
  END IF;

  IF p_room_id IS NOT NULL THEN
    SELECT r.hotel_id INTO v_room_hotel
    FROM public.hotel_rooms r
    WHERE r.id = p_room_id;
    IF v_room_hotel IS DISTINCT FROM p_hotel THEN
      RAISE EXCEPTION 'room_property_mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_order_id IS NOT NULL THEN
    SELECT o.hotel_id, o.total, o.payment_status, o.status,
      o.room_id, o.source
    INTO v_order
    FROM public.hotel_orders o
    WHERE o.id = p_order_id AND o.hotel_id = p_hotel
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order_not_found_for_property' USING ERRCODE = '23503';
    END IF;
    IF v_order.status = 'Cancelled' THEN
      RAISE EXCEPTION 'cannot_record_payment_for_cancelled_order'
        USING ERRCODE = '23514';
    END IF;
    IF v_order.payment_status IN ('paid','refunded') THEN
      RAISE EXCEPTION 'order_is_already_paid_or_refunded'
        USING ERRCODE = '23514';
    END IF;
    IF v_order.room_id IS NOT NULL THEN
      IF p_room_id IS NOT NULL AND p_room_id <> v_order.room_id THEN
        RAISE EXCEPTION 'payment_room_does_not_match_order'
          USING ERRCODE = '23514';
      END IF;
      v_room_id := v_order.room_id;
    ELSIF p_room_id IS NOT NULL THEN
      RAISE EXCEPTION 'room_payment_must_use_a_room_order_or_room_only_receipt'
        USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.hotel_payment_intents i
      WHERE i.order_id = p_order_id AND i.hotel_id = p_hotel
        AND i.status IN ('created','pending')
    ) THEN
      RAISE EXCEPTION 'pending_automated_payment_must_resolve_first'
        USING ERRCODE = '55000';
    END IF;
    SELECT coalesce(sum(i.amount),0) INTO v_provider_paid
    FROM public.hotel_payment_intents i
    WHERE i.order_id = p_order_id AND i.hotel_id = p_hotel
      AND i.status = 'succeeded';
    SELECT coalesce(sum(r.amount),0) INTO v_manual_paid
    FROM public.hotel_manual_payment_records r
    WHERE r.order_id = p_order_id;
    v_remaining := v_order.total - v_provider_paid - v_manual_paid;
    IF p_amount > v_remaining THEN
      RAISE EXCEPTION 'manual_payment_exceeds_remaining_balance: % remaining',
        greatest(v_remaining,0) USING ERRCODE = '23514';
    END IF;
  END IF;

  v_receipt := 'IHM-' || to_char(v_now AT TIME ZONE 'Africa/Nairobi','YYYYMMDD')
    || '-' || upper(substr(replace(v_id::text,'-',''),1,8));

  INSERT INTO public.hotel_manual_payment_records(
    id, hotel_id, order_id, room_id, receipt_number, amount,
    payment_method, reference_number, notes, received_by, created_at
  ) VALUES (
    v_id, p_hotel, p_order_id, v_room_id, v_receipt, p_amount,
    p_payment_method, coalesce(p_reference_number,''), coalesce(p_notes,''),
    auth.uid(), v_now
  );

  IF p_order_id IS NOT NULL THEN
    v_new_paid := v_provider_paid + v_manual_paid + p_amount;
    IF v_new_paid >= v_order.total THEN
      UPDATE public.hotel_orders
      SET payment_status = 'paid',
          paid_at = coalesce(paid_at, v_now),
          payment_reference = v_receipt
      WHERE id = p_order_id AND hotel_id = p_hotel;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'id', v_id,
    'receipt_number', v_receipt,
    'hotel_id', p_hotel,
    'order_id', p_order_id,
    'room_id', v_room_id,
    'amount', p_amount,
    'currency', 'KES',
    'payment_method', p_payment_method,
    'reference_number', coalesce(p_reference_number,''),
    'notes', coalesce(p_notes,''),
    'created_at', v_now,
    'order_paid', CASE WHEN p_order_id IS NULL THEN NULL
      ELSE v_new_paid >= v_order.total END,
    'remaining_balance', CASE WHEN p_order_id IS NULL THEN NULL
      ELSE greatest(v_order.total - v_provider_paid - v_manual_paid - p_amount,0) END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.record_hotel_manual_payment(uuid,uuid,uuid,numeric,text,text,text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_hotel_manual_payment(uuid,uuid,uuid,numeric,text,text,text)
  TO authenticated;


-- Starter daily occupancy and cash summaries. Manual receipts and provider-confirmed
-- payments are deliberately reported as separate totals; this is not bank reconciliation.
CREATE OR REPLACE FUNCTION public.hotel_daily_cash_summary(
  p_hotel uuid,
  p_day date DEFAULT ((now() AT TIME ZONE 'Africa/Nairobi')::date)
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_start timestamptz;
  v_end timestamptz;
  v_rooms_total bigint := 0;
  v_rooms_occupied bigint := 0;
  v_rooms_available bigint := 0;
  v_manual_count bigint := 0;
  v_manual_total numeric(14,2) := 0;
  v_manual_methods jsonb := '[]'::jsonb;
  v_verified_count bigint := 0;
  v_verified_total numeric(14,2) := 0;
  v_verified_methods jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_record_manual_payment(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_day IS NULL OR p_day < (now() AT TIME ZONE 'Africa/Nairobi')::date - 366
     OR p_day > (now() AT TIME ZONE 'Africa/Nairobi')::date THEN
    RAISE EXCEPTION 'invalid_report_day' USING ERRCODE = '22023';
  END IF;

  v_start := (p_day::timestamp AT TIME ZONE 'Africa/Nairobi');
  v_end := ((p_day + 1)::timestamp AT TIME ZONE 'Africa/Nairobi');

  SELECT count(*),
    count(*) FILTER (WHERE r.status = 'Occupied'),
    count(*) FILTER (WHERE r.status = 'Available')
  INTO v_rooms_total, v_rooms_occupied, v_rooms_available
  FROM public.hotel_rooms r
  WHERE r.hotel_id = p_hotel;

  SELECT count(*), coalesce(sum(r.amount),0)
  INTO v_manual_count, v_manual_total
  FROM public.hotel_manual_payment_records r
  WHERE r.hotel_id = p_hotel
    AND r.created_at >= v_start AND r.created_at < v_end;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'method', x.payment_method,
    'count', x.receipt_count,
    'amount_kes', x.amount_kes
  ) ORDER BY x.payment_method), '[]'::jsonb)
  INTO v_manual_methods
  FROM (
    SELECT r.payment_method, count(*) AS receipt_count,
      sum(r.amount) AS amount_kes
    FROM public.hotel_manual_payment_records r
    WHERE r.hotel_id = p_hotel
      AND r.created_at >= v_start AND r.created_at < v_end
    GROUP BY r.payment_method
  ) x;

  SELECT count(*), coalesce(sum(i.amount),0)
  INTO v_verified_count, v_verified_total
  FROM public.hotel_payment_intents i
  WHERE i.hotel_id = p_hotel
    AND i.status = 'succeeded'
    AND i.paid_at >= v_start AND i.paid_at < v_end;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'provider', x.provider,
    'method', x.payment_method,
    'count', x.payment_count,
    'amount_kes', x.amount_kes
  ) ORDER BY x.provider, x.payment_method), '[]'::jsonb)
  INTO v_verified_methods
  FROM (
    SELECT i.provider, i.payment_method, count(*) AS payment_count,
      sum(i.amount) AS amount_kes
    FROM public.hotel_payment_intents i
    WHERE i.hotel_id = p_hotel
      AND i.status = 'succeeded'
      AND i.paid_at >= v_start AND i.paid_at < v_end
    GROUP BY i.provider, i.payment_method
  ) x;

  RETURN jsonb_build_object(
    'day', p_day,
    'timezone', 'Africa/Nairobi',
    'currency', 'KES',
    'rooms_total', v_rooms_total,
    'rooms_occupied', v_rooms_occupied,
    'rooms_available', v_rooms_available,
    'manual_receipts_count', v_manual_count,
    'manual_total_kes', v_manual_total,
    'manual_by_method', v_manual_methods,
    'provider_verified_count', v_verified_count,
    'provider_verified_total_kes', v_verified_total,
    'provider_verified_by_method', v_verified_methods,
    'total_recorded_received_kes', v_manual_total + v_verified_total
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_daily_cash_summary(uuid,date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_daily_cash_summary(uuid,date)
  TO authenticated;


-- Pro / Enterprise staff shift records. Staff can start/end their own shifts;
-- owners, Admins and Managers can view a bounded operational report. This is
-- attendance information, not payroll, timesheets approval, or scheduled rosters.
CREATE TABLE IF NOT EXISTS public.hotel_staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES public.hotels(id) ON DELETE RESTRICT,
  staff_id uuid REFERENCES public.hotel_staff(id) ON DELETE SET NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  staff_name text NOT NULL CHECK (length(btrim(staff_name)) BETWEEN 1 AND 120),
  staff_role text NOT NULL CHECK (length(btrim(staff_role)) BETWEEN 1 AND 60),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  start_note text NOT NULL DEFAULT '' CHECK (length(start_note) <= 250),
  end_note text NOT NULL DEFAULT '' CHECK (length(end_note) <= 250),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at > started_at),
  CHECK (staff_id IS NOT NULL OR user_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS hotel_staff_shifts_hotel_started_idx
  ON public.hotel_staff_shifts(hotel_id, started_at DESC);
CREATE INDEX IF NOT EXISTS hotel_staff_shifts_user_started_idx
  ON public.hotel_staff_shifts(user_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS hotel_staff_shift_one_open_per_staff
  ON public.hotel_staff_shifts(hotel_id, staff_id)
  WHERE ended_at IS NULL AND staff_id IS NOT NULL;

ALTER TABLE public.hotel_staff_shifts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS hotel_staff_shifts_self_or_manager_select
  ON public.hotel_staff_shifts;
CREATE POLICY hotel_staff_shifts_self_or_manager_select
  ON public.hotel_staff_shifts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR private.can_manage_hotel(hotel_id));
GRANT SELECT ON public.hotel_staff_shifts TO authenticated;
REVOKE ALL ON public.hotel_staff_shifts FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public.hotel_staff_shifts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.hotel_staff_shift_status(p_hotel uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_staff public.hotel_staff%rowtype;
  v_open jsonb;
  v_recent jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF private.hotel_plan_tier(p_hotel) NOT IN ('pro','enterprise') THEN
    RAISE EXCEPTION 'subscription_feature_not_included: staff_shifts'
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_staff
  FROM public.hotel_staff s
  WHERE s.hotel_id = p_hotel
    AND s.auth_user_id = auth.uid()
    AND s.active
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'active_hotel_staff_account_required'
      USING ERRCODE = '42501';
  END IF;

  SELECT to_jsonb(x) INTO v_open
  FROM (
    SELECT sh.id, sh.started_at, sh.start_note
    FROM public.hotel_staff_shifts sh
    WHERE sh.hotel_id = p_hotel AND sh.staff_id = v_staff.id
      AND sh.ended_at IS NULL
    ORDER BY sh.started_at DESC LIMIT 1
  ) x;

  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.started_at DESC), '[]'::jsonb)
  INTO v_recent
  FROM (
    SELECT sh.id, sh.started_at, sh.ended_at,
      floor(extract(epoch FROM
        (coalesce(sh.ended_at, now()) - sh.started_at)) / 60)::integer AS duration_minutes,
      sh.start_note, sh.end_note
    FROM public.hotel_staff_shifts sh
    WHERE sh.hotel_id = p_hotel AND sh.staff_id = v_staff.id
    ORDER BY sh.started_at DESC LIMIT 10
  ) x;

  RETURN jsonb_build_object(
    'staff', jsonb_build_object('id', v_staff.id, 'name', v_staff.name, 'role', v_staff.role),
    'open_shift', v_open,
    'recent_shifts', v_recent
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_staff_shift_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_staff_shift_status(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_staff_shift_punch(
  p_hotel uuid,
  p_action text,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_staff public.hotel_staff%rowtype;
  v_shift public.hotel_staff_shifts%rowtype;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF private.hotel_plan_tier(p_hotel) NOT IN ('pro','enterprise') THEN
    RAISE EXCEPTION 'subscription_feature_not_included: staff_shifts'
      USING ERRCODE = '23514';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('start','end') THEN
    RAISE EXCEPTION 'invalid_shift_action' USING ERRCODE = '22023';
  END IF;
  IF length(coalesce(p_note,'')) > 250 THEN
    RAISE EXCEPTION 'shift_note_too_long' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_staff
  FROM public.hotel_staff s
  WHERE s.hotel_id = p_hotel
    AND s.auth_user_id = auth.uid()
    AND s.active
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'active_hotel_staff_account_required'
      USING ERRCODE = '42501';
  END IF;

  IF p_action = 'start' THEN
    IF EXISTS (
      SELECT 1 FROM public.hotel_staff_shifts sh
      WHERE sh.hotel_id = p_hotel AND sh.staff_id = v_staff.id
        AND sh.ended_at IS NULL
    ) THEN
      RAISE EXCEPTION 'shift_already_open' USING ERRCODE = '55000';
    END IF;
    INSERT INTO public.hotel_staff_shifts
      (hotel_id, staff_id, user_id, staff_name, staff_role,
       started_at, start_note)
    VALUES
      (p_hotel, v_staff.id, auth.uid(), v_staff.name, v_staff.role,
       v_now, coalesce(p_note,''))
    RETURNING * INTO v_shift;
  ELSE
    SELECT * INTO v_shift
    FROM public.hotel_staff_shifts sh
    WHERE sh.hotel_id = p_hotel
      AND sh.staff_id = v_staff.id
      AND sh.ended_at IS NULL
    ORDER BY sh.started_at DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no_open_shift_to_end' USING ERRCODE = '55000';
    END IF;
    UPDATE public.hotel_staff_shifts
    SET ended_at = v_now,
        end_note = coalesce(p_note,'')
    WHERE id = v_shift.id
    RETURNING * INTO v_shift;
  END IF;

  RETURN jsonb_build_object(
    'id', v_shift.id,
    'action', p_action,
    'staff_name', v_staff.name,
    'staff_role', v_staff.role,
    'started_at', v_shift.started_at,
    'ended_at', v_shift.ended_at,
    'message', CASE WHEN p_action = 'start' THEN 'Shift started.' ELSE 'Shift ended.' END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_staff_shift_punch(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_staff_shift_punch(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_staff_shift_report(
  p_hotel uuid,
  p_from date,
  p_to date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
  v_count bigint;
  v_total_minutes bigint;
  v_from timestamptz;
  v_to timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT private.can_manage_hotel(p_hotel) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;
  IF private.hotel_plan_tier(p_hotel) NOT IN ('pro','enterprise') THEN
    RAISE EXCEPTION 'subscription_feature_not_included: staff_shifts'
      USING ERRCODE = '23514';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from
     OR p_to > p_from + 30
     OR p_to > (now() AT TIME ZONE 'Africa/Nairobi')::date THEN
    RAISE EXCEPTION 'invalid_shift_report_range: maximum 31 days'
      USING ERRCODE = '22023';
  END IF;

  v_from := (p_from::timestamp AT TIME ZONE 'Africa/Nairobi');
  v_to := ((p_to + 1)::timestamp AT TIME ZONE 'Africa/Nairobi');

  SELECT count(*),
    coalesce(sum(floor(extract(epoch FROM
      (coalesce(sh.ended_at, now()) - sh.started_at)) / 60)),0)::bigint
  INTO v_count, v_total_minutes
  FROM public.hotel_staff_shifts sh
  WHERE sh.hotel_id = p_hotel
    AND sh.started_at >= v_from AND sh.started_at < v_to;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', x.id,
    'staff_name', x.staff_name,
    'staff_role', x.staff_role,
    'started_at', x.started_at,
    'ended_at', x.ended_at,
    'duration_minutes', x.duration_minutes,
    'start_note', x.start_note,
    'end_note', x.end_note
  ) ORDER BY x.started_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT sh.id, sh.staff_name, sh.staff_role, sh.started_at,
      sh.ended_at,
      floor(extract(epoch FROM
        (coalesce(sh.ended_at, now()) - sh.started_at)) / 60)::integer AS duration_minutes,
      sh.start_note, sh.end_note
    FROM public.hotel_staff_shifts sh
    WHERE sh.hotel_id = p_hotel
      AND sh.started_at >= v_from AND sh.started_at < v_to
    ORDER BY sh.started_at DESC
    LIMIT 500
  ) x;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'timezone', 'Africa/Nairobi',
    'shift_count', v_count,
    'total_recorded_hours', round(v_total_minutes / 60.0, 2),
    'shifts', v_rows,
    'truncated', v_count > 500
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.hotel_staff_shift_report(uuid,date,date)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_staff_shift_report(uuid,date,date)
  TO authenticated;


-- Enterprise turnover alerts: changing a room from any non-dirty state to Dirty
-- opens an audited housekeeping task. The alert is deliberately triggered by the
-- existing room-status action; it does not infer guest checkout or create reservations.
CREATE OR REPLACE FUNCTION private.create_room_turnover_task()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_task private.care_tasks%rowtype;
  v_staff_ids uuid[];
BEGIN
  IF NEW.status IS DISTINCT FROM 'Dirty'
     OR OLD.status IS NOT DISTINCT FROM 'Dirty' THEN
    RETURN NEW;
  END IF;

  IF private.hotel_plan_tier(NEW.hotel_id) <> 'enterprise' THEN
    RETURN NEW;
  END IF;

  -- Do not duplicate an open cleaning task for a room already awaiting service.
  IF EXISTS (
    SELECT 1
    FROM private.care_tasks t
    WHERE t.hotel_id = NEW.hotel_id
      AND t.room_id = NEW.id
      AND t.kind = 'Cleaning'
      AND t.state IN ('Open','In progress')
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO private.care_tasks (
    hotel_id, room_id, room_number, request_id, kind, title, details,
    priority, assignee, checklist
  ) VALUES (
    NEW.hotel_id,
    NEW.id,
    NEW.number,
    gen_random_uuid(),
    'Cleaning',
    'Room turnover cleaning and inspection',
    'Automatically created when this room was marked Dirty. Complete the checklist before returning the room to Available.',
    'High',
    '',
    jsonb_build_array(
      jsonb_build_object('label','Remove used linen and rubbish','done',false),
      jsonb_build_object('label','Clean and disinfect room surfaces','done',false),
      jsonb_build_object('label','Clean bathroom and replenish amenities','done',false),
      jsonb_build_object('label','Inspect room condition and report maintenance issues','done',false)
    )
  )
  RETURNING * INTO v_task;

  INSERT INTO private.care_task_events (
    hotel_id, task_id, actor_id, action, current
  ) VALUES (
    NEW.hotel_id, v_task.id, auth.uid(), 'created', to_jsonb(v_task)
  );

  SELECT array_agg(s.id ORDER BY s.id)
  INTO v_staff_ids
  FROM public.hotel_staff s
  WHERE s.hotel_id = NEW.hotel_id
    AND s.role = 'Housekeeping'
    AND s.active
    AND s.auth_user_id IS NOT NULL;

  IF coalesce(cardinality(v_staff_ids), 0) > 0 THEN
    BEGIN
      PERFORM private.push_notification(
        NEW.hotel_id,
        'task_assigned',
        'Turnover · Room ' || NEW.number,
        'A room was marked Dirty. A cleaning and inspection task is ready.',
        'housekeeping',
        NULL,
        false,
        v_staff_ids,
        NULL
      );
    EXCEPTION WHEN OTHERS THEN
      -- A transient push-notification failure must never block the room status change.
      NULL;
    END;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS hotel_room_turnover_task_after_status
  ON public.hotel_rooms;
CREATE TRIGGER hotel_room_turnover_task_after_status
AFTER UPDATE OF status ON public.hotel_rooms
FOR EACH ROW
EXECUTE FUNCTION private.create_room_turnover_task();
