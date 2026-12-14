-- CareerPilot 0008: pipeline helpers (run counters, user candidates for a new listing, daily matching fan-out).

create or replace function public.bump_run(p_run uuid, p_field text, p_n int default 1) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_field not in ('fetched', 'new', 'updated', 'closed', 'flagged') then raise exception 'bad field'; end if;
  execute format('update public.ingestion_runs set %I = %I + $1 where id = $2', p_field, p_field) using p_n, p_run;
end $$;
revoke execute on function public.bump_run(uuid, text, int) from public, anon, authenticated;

create or replace function public.add_run_error(p_run uuid, p_error jsonb) returns void
language sql security definer set search_path = public as $$
  update public.ingestion_runs set errors = errors || jsonb_build_array(p_error) where id = p_run;
$$;
revoke execute on function public.add_run_error(uuid, jsonb) from public, anon, authenticated;

/** Users whose profile is closest to a new listing (vector search), active in the last 60 days and wanting this type. */
create or replace function public.users_for_listing(p_opportunity uuid, p_limit int default 2000)
returns table (user_id uuid, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select p.user_id, case when p.embedding is null or o.embedding is null then 0 else 1 - (p.embedding <=> o.embedding) end
  from public.profiles p
  join public.users u on u.id = p.user_id and u.deleted_at is null and coalesce(u.last_seen_at, u.created_at) > now() - interval '60 days'
  join public.preferences pr on pr.user_id = p.user_id
  cross join (select type, embedding from public.opportunities where id = p_opportunity) o
  where (o.type = 'job' and pr.wants_jobs) or (o.type = 'scholarship' and pr.wants_scholarships)
  order by case when p.embedding is null or o.embedding is null then 2 else p.embedding <=> o.embedding end
  limit least(p_limit, 10000);
$$;
revoke execute on function public.users_for_listing(uuid, int) from public, anon, authenticated;

/** Daily full re-match for active users (each user = one small queue message). */
create or replace function public.enqueue_daily_matching() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r record;
begin
  if not exists (select 1 from pg_namespace where nspname = 'pgmq') then return 0; end if;
  for r in select id from public.users where deleted_at is null and coalesce(last_seen_at, created_at) > now() - interval '60 days' loop
    perform pgmq.send('match', jsonb_build_object('kind', 'user', 'user_id', r.id), (n / 50) * 10);  -- spread over time
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.enqueue_daily_matching() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('daily-matching', '0 5 * * *', $c$select public.enqueue_daily_matching()$c$);
  end if;
end $$;

-- Robots.txt cache for link checks / permitted crawls.
create table if not exists public.robots_cache (
  host text primary key,
  body text,
  fetched_at timestamptz not null default now()
);
alter table public.robots_cache enable row level security;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('email-replies', '*/30 * * * *', $c$select public.call_function('email-replies')$c$);
  end if;
end $$;
