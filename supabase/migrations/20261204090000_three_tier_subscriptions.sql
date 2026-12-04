-- Three-tier subscription catalogue and transaction-safe resource limits.
-- Existing subscription amounts and invoice history are deliberately preserved.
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
