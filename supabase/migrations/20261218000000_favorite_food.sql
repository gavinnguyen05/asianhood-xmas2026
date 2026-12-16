-- Friendsmas 2026: "What's your favorite food?" on the last step.
-- Run this AFTER the other three migrations. Safe to run more than once.

alter table public.participants add column if not exists favorite_food text;
alter table public.participants drop constraint if exists participants_favorite_food_check;
alter table public.participants add constraint participants_favorite_food_check
  check (favorite_food is null or char_length(favorite_food) <= 120);

-- The two registration functions gain a p_favorite_food parameter. Drop the
-- old versions so there is only one copy of each.
drop function if exists public.register_participant(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb);
drop function if exists public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, text, jsonb, jsonb);

create or replace function public.register_participant(
  p_id               uuid,
  p_idempotency_key  uuid,
  p_name             text,
  p_secret_santa     boolean,
  p_availability_note text,
  p_notes            text,
  p_food_preference text,
  p_favorite_food text,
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
  insert into participants (id, idempotency_key, name, secret_santa, availability_note, notes, food_preference, favorite_food, portrait_path)
  values (p_id, p_idempotency_key, p_name, p_secret_santa, p_availability_note, p_notes, p_food_preference, p_favorite_food, p_portrait_path)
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

create or replace function public.edit_own_registration(
  p_id                uuid,
  p_edit_key          uuid,
  p_name              text,
  p_secret_santa      boolean,
  p_availability_note text,
  p_notes             text,
  p_food_preference text,
  p_favorite_food text,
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
         favorite_food = p_favorite_food,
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

revoke all on function public.register_participant(uuid, uuid, text, boolean, text, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.register_participant(uuid, uuid, text, boolean, text, text, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, text, text, jsonb, jsonb) to service_role;
