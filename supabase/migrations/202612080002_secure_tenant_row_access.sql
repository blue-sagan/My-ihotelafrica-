-- A hotel being active is not proof that the current user belongs to it.
-- Keep the existing per-table grants and workflows, but require an active hotel
-- membership (or hotel ownership) for every row reached through this policy.
-- Suspended billing owners retain read-only access through billing_owner_read.
DO $migration$
DECLARE
  table_name text;
  hotel_member_check text := $check$
    private.staff_has_role(hotel_id)
    OR EXISTS (
      SELECT 1
      FROM public.hotels h
      WHERE h.id = hotel_id
        AND h.owner_id = (SELECT auth.uid())
    )
  $check$;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'hotel_activity_log',
    'hotel_guests',
    'hotel_menu',
    'hotel_menu_design',
    'hotel_menu_photos',
    'hotel_orders',
    'hotel_reservations',
    'hotel_rooms',
    'hotel_staff',
    'hotel_stock_batches',
    'hotel_stock_log',
    'hotel_tables'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS hotel_live_all ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY hotel_live_all ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
       USING (
         (private.hotel_is_live(hotel_id) AND (%s))
         OR private.billing_owner_read(hotel_id)
       )
       WITH CHECK (
         private.hotel_is_live(hotel_id) AND (%s)
       )',
      table_name,
      hotel_member_check,
      hotel_member_check
    );
  END LOOP;
END
$migration$;
