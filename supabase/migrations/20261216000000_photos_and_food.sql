-- Friendsmas 2026: optional photo per wishlist item, and the food question.
-- Run this AFTER 20261215000000_friendsmas_init.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Food: potluck, eat out beforehand, or none.
-- ---------------------------------------------------------------------------
alter table public.participants add column if not exists food_preference text;
alter table public.participants drop constraint if exists participants_food_preference_check;
alter table public.participants add constraint participants_food_preference_check
  check (food_preference is null or food_preference in ('potluck', 'eat_out', 'none'));

-- ---------------------------------------------------------------------------
-- Column: storage path "<participant id>/<random id>.jpg", always inside the
-- participant's own folder.
-- ---------------------------------------------------------------------------
alter table public.wishlist_items add column if not exists photo_path text;

alter table public.wishlist_items drop constraint if exists wishlist_items_photo_path_check;
alter table public.wishlist_items add constraint wishlist_items_photo_path_check check (
  photo_path is null
  or (
    photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
    and split_part(photo_path, '/', 1) = participant_id::text
  )
);

-- ---------------------------------------------------------------------------
-- The write functions, now also storing photo_path and food_preference.
-- The two that gained a parameter are dropped and recreated (a different
-- parameter list would otherwise add a second copy next to the old one).
-- ---------------------------------------------------------------------------
drop function if exists public.register_participant(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb);
drop function if exists public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb);

create or replace function public.register_participant(
  p_id               uuid,
  p_idempotency_key  uuid,
  p_name             text,
  p_secret_santa     boolean,
  p_availability_note text,
  p_notes            text,
  p_food_preference text,
  p_portrait_path    text,
  p_availability     jsonb,  -- ["2026-12-18", "2026-12-19", ...]
  p_wishlist         jsonb   -- [{"name":"...","url":null,"price":12.5}, ...]
) returns table (out_id uuid, out_created boolean)
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into participants (id, idempotency_key, name, secret_santa, availability_note, notes, food_preference, portrait_path)
  values (p_id, p_idempotency_key, p_name, p_secret_santa, p_availability_note, p_notes, p_food_preference, p_portrait_path)
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select p.id into v_id from participants p where p.idempotency_key = p_idempotency_key;
    return query select v_id, false;
    return;
  end if;

  insert into availability (participant_id, available_date)
  select v_id, d::date
  from jsonb_array_elements_text(coalesce(p_availability, '[]'::jsonb)) as d;

  insert into wishlist_items (participant_id, position, name, url, price, photo_path)
  select v_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric, nullif(t.w ->> 'photo_path', '')
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);

  return query select v_id, true;
end $$;

create or replace function public.update_participant(
  p_id               uuid,
  p_name             text,
  p_secret_santa     boolean,
  p_availability_note text,
  p_notes            text,
  p_wishlist         jsonb
) returns boolean
language plpgsql
set search_path = public
as $$
begin
  update participants
     set name = p_name,
         secret_santa = p_secret_santa,
         availability_note = p_availability_note,
         notes = p_notes
   where id = p_id;
  if not found then
    return false;
  end if;

  delete from wishlist_items where participant_id = p_id;
  insert into wishlist_items (participant_id, position, name, url, price, photo_path)
  select p_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric, nullif(t.w ->> 'photo_path', '')
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);
  return true;
end $$;

create or replace function public.edit_own_registration(
  p_id                uuid,
  p_edit_key          uuid,
  p_name              text,
  p_secret_santa      boolean,
  p_availability_note text,
  p_notes             text,
  p_food_preference text,
  p_portrait_path     text,
  p_availability      jsonb,
  p_wishlist          jsonb
) returns boolean
language plpgsql
set search_path = public
as $$
begin
  update participants
     set name = p_name,
         secret_santa = p_secret_santa,
         availability_note = p_availability_note,
         notes = p_notes,
         food_preference = p_food_preference,
         portrait_path = p_portrait_path
   where id = p_id and idempotency_key = p_edit_key;
  if not found then
    return false;
  end if;

  delete from availability where participant_id = p_id;
  insert into availability (participant_id, available_date)
  select p_id, d::date
  from jsonb_array_elements_text(coalesce(p_availability, '[]'::jsonb)) as d;

  delete from wishlist_items where participant_id = p_id;
  insert into wishlist_items (participant_id, position, name, url, price, photo_path)
  select p_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric, nullif(t.w ->> 'photo_path', '')
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);
  return true;
end $$;

revoke all on function public.register_participant(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.update_participant(uuid, text, boolean, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.register_participant(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.update_participant(uuid, text, boolean, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private "wishlist-photos" bucket, JPEG only, 400 KB max per photo
-- (the browser shrinks photos before sending). Clients can never touch it;
-- the organizer sees photos through short-lived signed links.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wishlist-photos', 'wishlist-photos', false, 409600, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "wishlist-photos: no client access" on storage.objects;
create policy "wishlist-photos: no client access"
  on storage.objects
  as restrictive
  for all
  to anon, authenticated
  using (bucket_id <> 'wishlist-photos')
  with check (bucket_id <> 'wishlist-photos');
