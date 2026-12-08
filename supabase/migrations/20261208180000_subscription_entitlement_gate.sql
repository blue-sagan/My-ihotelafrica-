-- Make the subscription's trial/active state the database source of truth for
-- operational access. Existing tenant RLS policies and guest RPCs call this
-- function, so this gate cannot be bypassed by hiding or changing the UI.
CREATE OR REPLACE FUNCTION private.hotel_is_live(p_hotel uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.hotels h
    JOIN private.hotel_subscriptions s ON s.hotel_id = h.id
    WHERE h.id = p_hotel
      AND h.suspended_at IS NULL
      AND h.billing_blocked_at IS NULL
      AND s.status IN ('trial', 'active')
  );
$function$;
