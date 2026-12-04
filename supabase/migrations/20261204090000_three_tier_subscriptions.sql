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

  SELECT h.mode INTO v_mode
  FROM public.hotels h
  WHERE h.id = v_hotel
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'hotel_not_found' USING ERRCODE = '23503';
  END IF;

  v_tier := private.hotel_plan_tier(v_hotel);
  v_limits := private.subscription_limits(v_tier);

  IF TG_TABLE_SCHEMA = 'public' AND TG_TABLE_NAME = 'hotel_rooms' THEN
    IF v_mode = 'fast_food_only' THEN
      RAISE EXCEPTION 'rooms_not_available_for_restaurant_property' USING ERRCODE = '23514';
    END IF;
    v_limit := (v_limits ->> 'rooms')::integer;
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
    v_limit := (v_limits ->> 'cameras')::integer;
    IF v_limit = 0 THEN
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
  v_tier := private.hotel_plan_tier(NEW.id);
  IF NEW.mode = 'hotel_and_tables' AND v_tier = 'starter' THEN
    RAISE EXCEPTION 'subscription_property_type_not_included: choose hotel or restaurant, or upgrade to Pro'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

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

  RETURN jsonb_build_object(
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
