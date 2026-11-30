-- iHotel Team Chat: hotel-scoped channels, private DMs, and RLS-protected messages.
create table if not exists public.hotel_chat_channels (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null default 'channel' check (kind in ('channel','direct')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (id, hotel_id)
);
create table if not exists public.hotel_chat_channel_members (
  channel_id uuid not null,
  hotel_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (channel_id,user_id),
  foreign key (channel_id,hotel_id) references public.hotel_chat_channels(id,hotel_id) on delete cascade
);
create table if not exists public.hotel_chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null,
  hotel_id uuid not null,
  sender_id uuid not null references auth.users(id),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (channel_id,hotel_id) references public.hotel_chat_channels(id,hotel_id) on delete cascade
);
create index if not exists hotel_chat_channels_hotel_idx on public.hotel_chat_channels(hotel_id,created_at);
create index if not exists hotel_chat_members_user_idx on public.hotel_chat_channel_members(hotel_id,user_id);
create index if not exists hotel_chat_messages_channel_time_idx on public.hotel_chat_messages(channel_id,created_at desc);

create or replace function private.chat_user_in_hotel(p_hotel uuid)
returns boolean language sql stable security definer
set search_path=pg_catalog,public,auth as $$
 select private.hotel_is_live(p_hotel) and (exists(select 1 from public.hotels h where h.id=p_hotel and h.owner_id=auth.uid())
 or exists(select 1 from public.hotel_staff s where s.hotel_id=p_hotel and s.auth_user_id=auth.uid() and s.active));
$$;
create or replace function private.chat_is_channel_member(p_channel uuid)
returns boolean language sql stable security definer
set search_path=pg_catalog,public,auth as $$
 select exists(select 1 from public.hotel_chat_channel_members m where m.channel_id=p_channel and m.user_id=auth.uid());
$$;

create or replace function public.create_hotel_chat(p_hotel uuid,p_name text default null,p_kind text default 'channel',p_member_ids uuid[] default '{}'::uuid[])
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,private,auth as $$
declare v_user uuid:=auth.uid(); v_channel uuid; v_name text; v_member uuid;
begin
 if v_user is null or not private.chat_user_in_hotel(p_hotel) then raise exception 'You are not a member of this hotel.' using errcode='42501'; end if;
 if coalesce(p_kind,'') not in ('channel','direct') then raise exception 'Invalid conversation type.'; end if;
 if p_kind='channel' then
  if not exists(select 1 from public.hotels h where h.id=p_hotel and h.owner_id=v_user) and not private.staff_has_role(p_hotel,'Manager') then
   raise exception 'Only hotel administrators and managers can create channels.' using errcode='42501';
  end if;
  v_name:=left(btrim(coalesce(p_name,'')),80);
  if char_length(v_name)<1 then raise exception 'Channel name is required.'; end if;
 else
  if (select count(distinct x) from unnest(coalesce(p_member_ids,'{}'::uuid[])||array[v_user]) x)<>2 then raise exception 'A direct message must have exactly two participants.'; end if;
 end if;
 insert into public.hotel_chat_channels(hotel_id,name,kind,created_by)
 values(p_hotel,case when p_kind='channel' then v_name else 'Direct message' end,p_kind,v_user) returning id into v_channel;
 if p_kind='channel' then
  insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id)
  select v_channel,p_hotel,v_user
  union select v_channel,p_hotel,s.auth_user_id from public.hotel_staff s where s.hotel_id=p_hotel and s.active and s.auth_user_id is not null
  union select v_channel,p_hotel,h.owner_id from public.hotels h where h.id=p_hotel
  on conflict do nothing;
 else
  foreach v_member in array(coalesce(p_member_ids,'{}'::uuid[])||array[v_user]) loop
   if not exists(select 1 from public.hotels h where h.id=p_hotel and h.owner_id=v_member)
   and not exists(select 1 from public.hotel_staff s where s.hotel_id=p_hotel and s.auth_user_id=v_member and s.active) then
    raise exception 'Conversation participant is not an active member of this hotel.' using errcode='42501';
   end if;
   insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id) values(v_channel,p_hotel,v_member) on conflict do nothing;
  end loop;
 end if;
 return v_channel;
end; $$;

create or replace function public.add_hotel_chat_members(p_channel uuid,p_user_ids uuid[])
returns integer language plpgsql security definer
set search_path=pg_catalog,public,private,auth as $$
declare v_hotel uuid; v_count integer;
begin
 select hotel_id into v_hotel from public.hotel_chat_channels where id=p_channel and kind='channel';
 if v_hotel is null or not private.chat_user_in_hotel(v_hotel) then raise exception 'Channel not found.' using errcode='42501'; end if;
 if not exists(select 1 from public.hotels h where h.id=v_hotel and h.owner_id=auth.uid()) and not private.staff_has_role(v_hotel,'Manager') then
  raise exception 'Only hotel administrators and managers can add members.' using errcode='42501';
 end if;
 insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id)
 select p_channel,v_hotel,s.auth_user_id from public.hotel_staff s
 where s.hotel_id=v_hotel and s.active and s.auth_user_id=any(coalesce(p_user_ids,'{}'::uuid[]))
 union select p_channel,v_hotel,h.owner_id from public.hotels h
 where h.id=v_hotel and h.owner_id=any(coalesce(p_user_ids,'{}'::uuid[]))
 on conflict do nothing;
 get diagnostics v_count=row_count; return v_count;
end; $$;

create or replace function public.hotel_chat_contacts(p_hotel uuid)
returns table(user_id uuid,display_name text,role text)
language plpgsql stable security definer set search_path=pg_catalog,public,private,auth as $$
begin
 if not private.chat_user_in_hotel(p_hotel) then raise exception 'You are not a member of this hotel.' using errcode='42501'; end if;
 return query
 select h.owner_id,h.name||' (Admin)','Admin'::text from public.hotels h where h.id=p_hotel
 union
 select s.auth_user_id,s.name,s.role from public.hotel_staff s where s.hotel_id=p_hotel and s.active and s.auth_user_id is not null
 order by 2;
end; $$;

create or replace function public.seed_hotel_general_chat()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,auth as $$
declare v_channel uuid;
begin
 insert into public.hotel_chat_channels(hotel_id,name,kind,created_by) values(new.id,'general','channel',new.owner_id) returning id into v_channel;
 insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id) values(v_channel,new.id,new.owner_id) on conflict do nothing;
 return new;
end; $$;
drop trigger if exists hotel_general_chat_after_insert on public.hotels;
create trigger hotel_general_chat_after_insert after insert on public.hotels for each row execute function public.seed_hotel_general_chat();

create or replace function public.sync_staff_general_chat_membership()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.active and new.auth_user_id is not null then
  insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id)
  select c.id,new.hotel_id,new.auth_user_id from public.hotel_chat_channels c
  where c.hotel_id=new.hotel_id and c.kind='channel' and c.name='general' on conflict do nothing;
 end if;
 return new;
end; $$;
drop trigger if exists staff_general_chat_membership on public.hotel_staff;
create trigger staff_general_chat_membership after insert or update of auth_user_id,active,hotel_id on public.hotel_staff for each row execute function public.sync_staff_general_chat_membership();

alter table public.hotel_chat_channels enable row level security;
alter table public.hotel_chat_channel_members enable row level security;
alter table public.hotel_chat_messages enable row level security;
create policy hotel_chat_channels_member_read on public.hotel_chat_channels for select to authenticated
using(private.chat_user_in_hotel(hotel_id) and private.chat_is_channel_member(id));
create policy hotel_chat_members_member_read on public.hotel_chat_channel_members for select to authenticated
using(private.chat_user_in_hotel(hotel_id) and private.chat_is_channel_member(channel_id));
create policy hotel_chat_members_self_update on public.hotel_chat_channel_members for update to authenticated
using(user_id=auth.uid() and private.chat_user_in_hotel(hotel_id))
with check(user_id=auth.uid() and private.chat_user_in_hotel(hotel_id));
create policy hotel_chat_messages_member_read on public.hotel_chat_messages for select to authenticated
using(private.chat_user_in_hotel(hotel_id) and private.chat_is_channel_member(channel_id));
create policy hotel_chat_messages_member_insert on public.hotel_chat_messages for insert to authenticated
with check(sender_id=auth.uid() and private.chat_user_in_hotel(hotel_id) and exists(
 select 1 from public.hotel_chat_channels c join public.hotel_chat_channel_members m on m.channel_id=c.id
 where c.id=hotel_chat_messages.channel_id and c.hotel_id=hotel_chat_messages.hotel_id and m.user_id=auth.uid()
));
grant select on public.hotel_chat_channels,public.hotel_chat_channel_members,public.hotel_chat_messages to authenticated;
grant insert on public.hotel_chat_messages to authenticated;
grant update(last_read_at) on public.hotel_chat_channel_members to authenticated;
grant execute on function public.create_hotel_chat(uuid,text,text,uuid[]) to authenticated;
grant execute on function public.add_hotel_chat_members(uuid,uuid[]) to authenticated;
grant execute on function public.hotel_chat_contacts(uuid) to authenticated;

do $$ declare h record; v_channel uuid; begin
 for h in select id,owner_id from public.hotels loop
  v_channel:=null;
  select id into v_channel from public.hotel_chat_channels where hotel_id=h.id and kind='channel' and name='general' limit 1;
  if v_channel is null then insert into public.hotel_chat_channels(hotel_id,name,kind,created_by) values(h.id,'general','channel',h.owner_id) returning id into v_channel; end if;
  insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id) values(v_channel,h.id,h.owner_id) on conflict do nothing;
  insert into public.hotel_chat_channel_members(channel_id,hotel_id,user_id)
  select v_channel,h.id,s.auth_user_id from public.hotel_staff s where s.hotel_id=h.id and s.active and s.auth_user_id is not null on conflict do nothing;
 end loop;
end $$;

do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  alter publication supabase_realtime add table public.hotel_chat_messages;
  alter publication supabase_realtime add table public.hotel_chat_channel_members;
 end if;
exception when duplicate_object then null;
end $$;
