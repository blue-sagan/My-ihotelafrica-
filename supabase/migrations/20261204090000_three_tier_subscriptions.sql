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

-- Prevent property owners from writing the entitlement snapshot directly.
CREATE OR REPLACE FUNCTION private.guard_hotel_plan_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF auth.role() = 'authenticated'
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

-- A Pro trial receives its single outlet automatically; Enterprise properties may add
-- further outlets within their unlimited entitlement.
CREATE OR REPLACE FUNCTION private.ensure_default_hotel_outlet()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.plan_tier IN ('pro','enterprise') THEN
    INSERT INTO public.hotel_outlets(hotel_id, name, outlet_type, is_primary, active)
    VALUES (NEW.hotel_id, 'Main Outlet', 'restaurant', true, true)
    ON CONFLICT (hotel_id, name) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS hotel_subscription_default_outlet ON private.hotel_subscriptions;
CREATE TRIGGER hotel_subscription_default_outlet
AFTER INSERT OR UPDATE OF plan_tier ON private.hotel_subscriptions
FOR EACH ROW EXECUTE FUNCTION private.ensure_default_hotel_outlet();

-- Backfill one default outlet for currently subscribed Pro/Enterprise properties.
INSERT INTO public.hotel_outlets(hotel_id, name, outlet_type, is_primary, active)
SELECT h.id, 'Main Outlet', 'restaurant', true, true
FROM public.hotels h
WHERE h.plan_tier IN ('pro','enterprise')
ON CONFLICT (hotel_id, name) DO NOTHING;

-- Keep the current table-QR path intact; add staff POS and room-charge orders beside it.
ALTER TABLE public.hotel_orders
  ADD COLUMN IF NOT EXISTS outlet_id uuid REFERENCES public.hotel_outlets(id) ON DELETE SET NULL,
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
      OR (source = 'staff_pos' AND room_id IS NULL
        AND settlement_method <> 'room_charge')
      OR (source = 'room_pos' AND table_id IS NULL AND room_id IS NOT NULL
        AND settlement_method = 'room_charge')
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
       OR NEW.settlement_method IS DISTINCT FROM OLD.settlement_method) THEN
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
