-- Persist only a hash of a random guest capability token for this order.
-- The 4-argument RPC mirrors the existing order validation and attaches access
-- in the same transaction, so retries cannot claim another guest's order.
CREATE TABLE IF NOT EXISTS public.hotel_guest_order_access (
  order_id uuid PRIMARY KEY,
  hotel_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT hotel_guest_order_access_hotel_order_fkey
    FOREIGN KEY (hotel_id, order_id)
    REFERENCES public.hotel_orders (hotel_id, id)
    ON DELETE CASCADE
);

ALTER TABLE public.hotel_guest_order_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.hotel_guest_order_access FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.hotel_guest_order_access TO service_role;

CREATE OR REPLACE FUNCTION public.submit_table_order(
  p_table_id uuid,
  p_request_id uuid,
  p_lines jsonb,
  p_guest_token_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_hotel uuid;
  v_code text;
  line jsonb;
  v_menu public.hotel_menu%ROWTYPE;
  v_qty integer;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  existing public.hotel_orders%ROWTYPE;
  v_menu_id uuid;
  v_existing_token_hash text;
BEGIN
  IF p_table_id IS NULL OR p_request_id IS NULL
     OR p_guest_token_hash IS NULL
     OR p_guest_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid request';
  END IF;

  SELECT t.hotel_id, t.code
    INTO v_hotel, v_code
  FROM public.hotel_tables t
  JOIN public.hotels h ON h.id = t.hotel_id
  WHERE t.id = p_table_id
    AND h.suspended_at IS NULL
    AND h.billing_blocked_at IS NULL
    AND h.mode IN ('hotel_and_tables', 'fast_food_only');
  IF v_hotel IS NULL THEN RAISE EXCEPTION 'Table unavailable'; END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_table_id::text, 9182));

  SELECT * INTO existing FROM public.hotel_orders WHERE id = p_request_id;
  IF FOUND THEN
    SELECT a.token_hash INTO v_existing_token_hash
    FROM public.hotel_guest_order_access a
    WHERE a.hotel_id = existing.hotel_id AND a.order_id = existing.id;
    IF existing.table_id <> p_table_id
       OR existing.hotel_id <> v_hotel
       OR v_existing_token_hash IS DISTINCT FROM p_guest_token_hash THEN
      RAISE EXCEPTION 'Invalid request';
    END IF;
    RETURN jsonb_build_object(
      'order_id', existing.id, 'table', existing.table_code, 'items', existing.items,
      'total', existing.total, 'created_at', existing.created_at, 'status', existing.status
    );
  END IF;

  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid order'; END IF;
  IF jsonb_array_length(p_lines) < 1 OR jsonb_array_length(p_lines) > 20 THEN
    RAISE EXCEPTION 'Order must contain 1 to 20 different items';
  END IF;
  IF (SELECT count(*) FROM public.hotel_orders
      WHERE table_id = p_table_id AND created_at > pg_catalog.now() - interval '10 minutes') >= 20 THEN
    RAISE EXCEPTION 'Too many orders for this table; please ask staff for assistance';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) x
    WHERE jsonb_typeof(x) IS DISTINCT FROM 'object'
      OR coalesce(x->>'menu_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR coalesce(x->>'quantity', '') !~ '^([1-9]|[1-4][0-9]|50)$'
      OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number'
  ) THEN RAISE EXCEPTION 'Invalid order item or quantity'; END IF;
  IF (SELECT count(DISTINCT lower(x->>'menu_id')) FROM jsonb_array_elements(p_lines) x)
     <> jsonb_array_length(p_lines) THEN RAISE EXCEPTION 'Duplicate menu item'; END IF;

  FOR line IN SELECT x FROM jsonb_array_elements(p_lines) x ORDER BY x->>'menu_id' LOOP
    v_menu_id := (line->>'menu_id')::uuid;
    v_qty := (line->>'quantity')::integer;
    SELECT * INTO v_menu FROM public.hotel_menu
    WHERE id = v_menu_id AND hotel_id = v_hotel AND available FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'An item is unavailable or does not belong to this hotel. Refresh the menu.'; END IF;
    v_total := v_total + (v_menu.price * v_qty);
    IF v_total > 999999999999.99 THEN RAISE EXCEPTION 'Order total too large'; END IF;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'name', v_menu.name, 'quantity', v_qty, 'unit_price', v_menu.price,
      'line_total', v_menu.price * v_qty
    ));
  END LOOP;

  INSERT INTO public.hotel_orders(id, hotel_id, table_id, table_code, items, total)
  VALUES (p_request_id, v_hotel, p_table_id, v_code, v_items, v_total)
  RETURNING * INTO existing;
  INSERT INTO public.hotel_guest_order_access(hotel_id, order_id, token_hash)
  VALUES (v_hotel, existing.id, p_guest_token_hash);

  RETURN jsonb_build_object(
    'order_id', existing.id, 'table', existing.table_code, 'items', existing.items,
    'total', existing.total, 'created_at', existing.created_at, 'status', existing.status
  );
END
$function$;

REVOKE ALL ON FUNCTION public.submit_table_order(uuid, uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_table_order(uuid, uuid, jsonb, text) TO anon, authenticated;
