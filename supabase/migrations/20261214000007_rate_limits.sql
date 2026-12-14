-- CareerPilot 0007: fixed-window rate limiting for Edge Function endpoints (auth endpoints also use Supabase Auth limits).

create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;  -- no policies: service role only

create or replace function public.rate_hit(p_key text, p_max int, p_window int) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window) * p_window);
  n int;
begin
  insert into public.rate_limits (key, window_start, hits) values (p_key, w, 1)
  on conflict (key, window_start) do update set hits = public.rate_limits.hits + 1
  returning hits into n;
  return n <= p_max;
end $$;
revoke execute on function public.rate_hit(text, int, int) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('rate-limit-cleanup', '17 * * * *', $c$delete from public.rate_limits where window_start < now() - interval '1 day'$c$);
  end if;
end $$;
