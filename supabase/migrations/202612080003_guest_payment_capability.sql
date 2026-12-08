-- Payment credentials moved to Cloudflare's encrypted store, so the guest menu
-- must advertise only the configured account capability from hotel settings.
-- Never return shortcodes, credentials, or other merchant configuration here.
CREATE OR REPLACE FUNCTION public.guest_table_menu(p_table_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'table', jsonb_build_object('code', t.code, 'name', t.name, 'zone', t.zone, 'seats', t.seats),
    'hotel', jsonb_build_object('name', h.name, 'logo', h.logo_data, 'template', coalesce(d.template, 2), 'banner_path', d.banner_path),
    'ordering_enabled', h.mode IN ('hotel_and_tables', 'fast_food_only'),
    'payment_options', CASE
      WHEN s.enabled IS TRUE AND s.mpesa_enabled IS TRUE AND s.mpesa_account_type IN ('paybill', 'till')
        THEN jsonb_build_array(jsonb_build_object(
          'account_type', s.mpesa_account_type,
          'label', CASE WHEN s.mpesa_account_type = 'till' THEN 'Buy Goods Till' ELSE 'Paybill' END
        ))
      ELSE '[]'::jsonb
    END,
    'menu', coalesce((
      SELECT jsonb_agg(
        jsonb_build_object('id', m.id, 'name', m.name, 'category', m.category, 'price', m.price, 'photo_path', p.photo_path)
        ORDER BY m.category, m.name, m.id
      )
      FROM public.hotel_menu m
      LEFT JOIN public.hotel_menu_photos p ON p.menu_id = m.id AND p.hotel_id = m.hotel_id
      WHERE m.hotel_id = h.id AND m.available = true
    ), '[]'::jsonb)
  )
  FROM public.hotel_tables t
  JOIN public.hotels h ON h.id = t.hotel_id
  LEFT JOIN public.hotel_menu_design d ON d.hotel_id = h.id
  LEFT JOIN public.hotel_payment_settings s ON s.hotel_id = h.id
  WHERE t.id = p_table_id
    AND h.suspended_at IS NULL
    AND h.billing_blocked_at IS NULL;
$function$;
