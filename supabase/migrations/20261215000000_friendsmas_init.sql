-- Friendsmas 2026, Phase 1: registration.
-- One consolidated migration: tables, constraints, indexes, RLS, functions,
-- the private portraits bucket and its storage policy.
--
-- Access model: participants have no accounts. Every read and write goes
-- through Next.js server routes using the service-role key, which bypasses
-- RLS. RLS is enabled on every table with NO policies, so the anon and
-- authenticated roles can read or write nothing directly.

-- gen_random_uuid() is built into Postgres 13+.

-- ---------------------------------------------------------------------------
-- event_settings: exactly one row
-- ---------------------------------------------------------------------------
create table if not exists public.event_settings (
  id                  smallint primary key default 1 check (id = 1),
  registration_open   boolean not null default true,
  final_date          date,
  final_time          text check (char_length(final_time) <= 60),
  final_location      text check (char_length(final_location) <= 200),
  final_instructions  text check (char_length(final_instructions) <= 2000),
  published           boolean not null default false,
  updated_at          timestamptz not null default now(),
  constraint event_settings_publish_needs_date check (not published or final_date is not null)
);

insert into public.event_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- participants
-- ---------------------------------------------------------------------------
create table if not exists public.participants (
  id               uuid primary key default gen_random_uuid(),
  idempotency_key  uuid not null unique,
  name             text not null check (char_length(name) between 1 and 80),
  secret_santa     boolean not null,
  availability_note          text check (char_length(availability_note) <= 500),
  notes            text check (char_length(notes) <= 1000),
  portrait_path    text check (portrait_path is null or portrait_path ~ '^[0-9a-f-]{36}\.png$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists participants_created_at_idx on public.participants (created_at);

-- ---------------------------------------------------------------------------
-- availability: one row per participant per day they're free.
-- Every day means the same fixed time: evening, after 7:00pm Pacific.
-- ---------------------------------------------------------------------------
create table if not exists public.availability (
  participant_id uuid not null references public.participants (id) on delete cascade,
  available_date date not null,
  created_at     timestamptz not null default now(),
  primary key (participant_id, available_date),
  constraint availability_in_range check (available_date between date '2026-12-18' and date '2027-01-03'),
  constraint availability_not_holiday check (available_date not in (date '2026-12-25', date '2027-01-01'))
);

create index if not exists availability_date_idx on public.availability (available_date);

-- ---------------------------------------------------------------------------
-- wishlist_items
-- ---------------------------------------------------------------------------
create table if not exists public.wishlist_items (
  id             uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants (id) on delete cascade,
  position       smallint not null check (position between 0 and 4),
  name           text not null check (char_length(name) between 1 and 120),
  url            text check (url is null or (char_length(url) <= 500 and url ~* '^https?://')),
  price          numeric(7, 2) check (price is null or (price >= 0 and price <= 10000)),
  created_at     timestamptz not null default now(),
  unique (participant_id, position)
);

-- (No Secret Santa assignment table yet: the draw is Phase 2.)

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists participants_touch on public.participants;
create trigger participants_touch before update on public.participants
  for each row execute function public.touch_updated_at();

drop trigger if exists event_settings_touch on public.event_settings;
create trigger event_settings_touch before update on public.event_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- RLS: on everywhere, no policies => no anon/authenticated access.
-- ---------------------------------------------------------------------------
alter table public.event_settings enable row level security;
alter table public.participants   enable row level security;
alter table public.availability   enable row level security;
alter table public.wishlist_items enable row level security;


revoke all on public.event_settings, public.participants, public.availability, public.wishlist_items
  from anon, authenticated;

-- The server (service role) is the only thing that touches these tables.
-- Newer Supabase projects don't grant table access to service_role
-- automatically, so grant it explicitly.
grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.event_settings, public.participants, public.availability, public.wishlist_items
  to service_role;

-- ---------------------------------------------------------------------------
-- register_participant: inserts a participant with availability and wishlist
-- in one transaction. Idempotent on idempotency_key: a repeated key returns
-- the existing participant with created = false. A repeated NAME is a new
-- participant on purpose.
-- ---------------------------------------------------------------------------
create or replace function public.register_participant(
  p_id               uuid,
  p_idempotency_key  uuid,
  p_name             text,
  p_secret_santa     boolean,
  p_availability_note text,
  p_notes            text,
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
  insert into participants (id, idempotency_key, name, secret_santa, availability_note, notes, portrait_path)
  values (p_id, p_idempotency_key, p_name, p_secret_santa, p_availability_note, p_notes, p_portrait_path)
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

  insert into wishlist_items (participant_id, position, name, url, price)
  select v_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);

  return query select v_id, true;
end $$;

-- ---------------------------------------------------------------------------
-- update_participant: organizer edit. Replaces text fields and the wishlist
-- in one transaction. Availability is left alone.
-- ---------------------------------------------------------------------------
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
  insert into wishlist_items (participant_id, position, name, url, price)
  select p_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- edit_own_registration: a participant changing their own answers. Only
-- works when p_edit_key matches the idempotency key they registered with
-- (it never leaves their browser and the server never returns it).
-- Replaces text fields, availability and wishlist in one transaction.
-- ---------------------------------------------------------------------------
create or replace function public.edit_own_registration(
  p_id                uuid,
  p_edit_key          uuid,
  p_name              text,
  p_secret_santa      boolean,
  p_availability_note text,
  p_notes             text,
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
  insert into wishlist_items (participant_id, position, name, url, price)
  select p_id, (t.ord - 1)::smallint, t.w ->> 'name', nullif(t.w ->> 'url', ''), (t.w ->> 'price')::numeric
  from jsonb_array_elements(coalesce(p_wishlist, '[]'::jsonb)) with ordinality as t (w, ord);
  return true;
end $$;

revoke all on function public.register_participant(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.update_participant(uuid, text, boolean, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.register_participant(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.update_participant(uuid, text, boolean, text, text, jsonb) to service_role;
revoke all on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.edit_own_registration(uuid, uuid, text, boolean, text, text, text, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Storage: private "portraits" bucket, PNG only, 2 MB max.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portraits', 'portraits', false, 2097152, array['image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Storage RLS is on by default in Supabase. With no permissive policy the
-- bucket is already closed to clients; this RESTRICTIVE policy keeps it closed
-- even if someone later adds a broad permissive policy. The service role
-- (server code only) bypasses RLS.
drop policy if exists "portraits: no client access" on storage.objects;
create policy "portraits: no client access"
  on storage.objects
  as restrictive
  for all
  to anon, authenticated
  using (bucket_id <> 'portraits')
  with check (bucket_id <> 'portraits');
