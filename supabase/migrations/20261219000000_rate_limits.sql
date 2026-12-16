-- Friendsmas 2026: rate limiting that works across Vercel's serverless instances.
-- Run this AFTER the other migrations. Adds a table and a function; changes no
-- existing data. Safe to run more than once.
--
-- Rows hold a bucket name (an action plus a keyed hash of the visitor's IP; never
-- the IP itself), a time window and a counter. Old rows are cleaned up as it runs.

create table if not exists public.rate_limits (
  bucket       text        not null check (char_length(bucket) <= 100),
  window_start timestamptz not null,
  hits         integer     not null default 0,
  primary key (bucket, window_start)
);

alter table public.rate_limits enable row level security;
-- no policies: nobody but the server (service_role) can touch it
revoke all on public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

create or replace function public.rate_limit_hit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  w timestamptz;
  n integer;
begin
  if p_bucket is null or char_length(p_bucket) > 100 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'invalid rate limit arguments';
  end if;
  w := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  -- occasional clean-up of finished windows
  if random() < 0.02 then
    delete from rate_limits where window_start < now() - interval '1 day';
  end if;

  insert into rate_limits (bucket, window_start, hits)
  values (p_bucket, w, 1)
  on conflict (bucket, window_start) do update set hits = rate_limits.hits + 1
  returning hits into n;

  return n <= p_limit;
end $$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
