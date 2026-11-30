-- Enforce the same guest-order availability rules in the database RPC as in the QR menu.
-- The RPC is intentionally executable by anon guests, so UI-only gating is insufficient.

create or replace function public.submit_table_order(
  p_table_id uuid,
  p_request_id uuid,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_hotel uuid;
  v_code text;
  line jsonb;
  v_menu public.hotel_menu%rowtype;
  v_qty integer;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  existing public.hotel_orders%rowtype;
  v_menu_id uuid;
begin
  if p_table_id is null or p_request_id is null then
    raise exception 'Invalid request';
  end if;

  select t.hotel_id, t.code
    into v_hotel, v_code
  from public.hotel_tables t
  join public.hotels h on h.id = t.hotel_id
  where t.id = p_table_id
    and h.suspended_at is null
    and h.billing_blocked_at is null
    and h.mode in ('hotel_and_tables', 'fast_food_only');

  if v_hotel is null then
    raise exception 'Table unavailable';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_table_id::text, 9182));

  select * into existing from public.hotel_orders where id = p_request_id;
  if found then
    if existing.table_id <> p_table_id then
      raise exception 'Invalid request';
    end if;
    return jsonb_build_object(
      'order_id', existing.id,
      'table', existing.table_code,
      'items', existing.items,
      'total', existing.total,
      'created_at', existing.created_at,
      'status', existing.status
    );
  end if;

  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Invalid order';
  end if;
  if jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 20 then
    raise exception 'Order must contain 1 to 20 different items';
  end if;
  if (
    select count(*)
    from public.hotel_orders
    where table_id = p_table_id
      and created_at > now() - interval '10 minutes'
  ) >= 20 then
    raise exception 'Too many orders for this table; please ask staff for assistance';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_lines) x
    where jsonb_typeof(x) is distinct from 'object'
      or coalesce(x->>'menu_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(x->>'quantity', '') !~ '^([1-9]|[1-4][0-9]|50)$'
      or jsonb_typeof(x->'quantity') is distinct from 'number'
  ) then
    raise exception 'Invalid order item or quantity';
  end if;
  if (
    select count(distinct lower(x->>'menu_id'))
    from jsonb_array_elements(p_lines) x
  ) <> jsonb_array_length(p_lines) then
    raise exception 'Duplicate menu item';
  end if;

  for line in
    select x from jsonb_array_elements(p_lines) x order by x->>'menu_id'
  loop
    v_menu_id := (line->>'menu_id')::uuid;
    v_qty := (line->>'quantity')::integer;
    select * into v_menu
    from public.hotel_menu
    where id = v_menu_id
      and hotel_id = v_hotel
      and available
    for share;
    if not found then
      raise exception 'An item is unavailable or does not belong to this hotel. Refresh the menu.';
    end if;
    v_total := v_total + (v_menu.price * v_qty);
    if v_total > 999999999999.99 then
      raise exception 'Order total too large';
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'name', v_menu.name,
      'quantity', v_qty,
      'unit_price', v_menu.price,
      'line_total', v_menu.price * v_qty
    ));
  end loop;

  insert into public.hotel_orders(id, hotel_id, table_id, table_code, items, total)
  values (p_request_id, v_hotel, p_table_id, v_code, v_items, v_total)
  returning * into existing;

  return jsonb_build_object(
    'order_id', existing.id,
    'table', existing.table_code,
    'items', existing.items,
    'total', existing.total,
    'created_at', existing.created_at,
    'status', existing.status
  );
end
$function$;
