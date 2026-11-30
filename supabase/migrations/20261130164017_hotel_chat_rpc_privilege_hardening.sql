-- Restrict hotel team-chat SECURITY DEFINER RPCs to signed-in hotel members.
-- Trigger functions are internal implementation details and must not be exposed as RPCs.

revoke all privileges on function public.create_hotel_chat(uuid, text, text, uuid[])
  from public, anon;
grant execute on function public.create_hotel_chat(uuid, text, text, uuid[])
  to authenticated;

revoke all privileges on function public.add_hotel_chat_members(uuid, uuid[])
  from public, anon;
grant execute on function public.add_hotel_chat_members(uuid, uuid[])
  to authenticated;

revoke all privileges on function public.hotel_chat_contacts(uuid)
  from public, anon;
grant execute on function public.hotel_chat_contacts(uuid)
  to authenticated;

revoke all privileges on function public.seed_hotel_general_chat()
  from public, anon, authenticated;

revoke all privileges on function public.sync_staff_general_chat_membership()
  from public, anon, authenticated;

-- Avoid re-evaluating auth.uid() for each row visited by these two chat policies.
drop policy if exists hotel_chat_members_self_update
  on public.hotel_chat_channel_members;
create policy hotel_chat_members_self_update
  on public.hotel_chat_channel_members
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and private.chat_user_in_hotel(hotel_id)
  )
  with check (
    user_id = (select auth.uid())
    and private.chat_user_in_hotel(hotel_id)
  );

drop policy if exists hotel_chat_messages_member_insert
  on public.hotel_chat_messages;
create policy hotel_chat_messages_member_insert
  on public.hotel_chat_messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.chat_user_in_hotel(hotel_id)
    and exists (
      select 1
      from public.hotel_chat_channels c
      join public.hotel_chat_channel_members m
        on m.channel_id = c.id
      where c.id = hotel_chat_messages.channel_id
        and c.hotel_id = hotel_chat_messages.hotel_id
        and m.user_id = (select auth.uid())
    )
  );
