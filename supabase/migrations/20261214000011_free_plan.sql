-- CareerPilot 0011: fit the Supabase Free plan (500 MB database, 2 s CPU per Edge Function request).

-- Queue messages are deleted after processing instead of archived (pgmq archive tables grow forever).
create or replace function public.ack(p_queue text, p_msg_id bigint) returns boolean
language plpgsql security definer set search_path = public, pgmq as $$
begin
  return pgmq.delete(p_queue, p_msg_id);
end $$;
revoke execute on function public.ack(text, bigint) from public, anon, authenticated;

-- Score a new listing against users in pages of 100 (one queue message per page) so each run stays short.
drop function if exists public.users_for_listing(uuid, int);
create or replace function public.users_for_listing(p_opportunity uuid, p_limit int default 100, p_offset int default 0)
returns table (user_id uuid, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select p.user_id, case when p.embedding is null or o.embedding is null then 0 else 1 - (p.embedding <=> o.embedding) end
  from public.profiles p
  join public.users u on u.id = p.user_id and u.deleted_at is null and coalesce(u.last_seen_at, u.created_at) > now() - interval '60 days'
  join public.preferences pr on pr.user_id = p.user_id
  cross join (select type, embedding from public.opportunities where id = p_opportunity) o
  where (o.type = 'job' and pr.wants_jobs) or (o.type = 'scholarship' and pr.wants_scholarships)
  order by case when p.embedding is null or o.embedding is null then 2 else p.embedding <=> o.embedding end, p.user_id
  limit least(p_limit, 500) offset p_offset;
$$;
revoke execute on function public.users_for_listing(uuid, int, int) from public, anon, authenticated;

/**
 * Daily retention: keeps the database small and follows the spec's retention limits.
 * - matches: drop unsaved matches for listings closed 30+ days ago; keep at most 300 unsaved matches per user
 * - listings closed 90+ days: drop the copied description and embedding (keep the row for applications and the 410 page)
 * - read notifications older than 90 days, ingestion runs older than 90 days, rate-limit windows, robots cache
 */
create or replace function public.run_retention() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m1 int; m2 int; o1 int; n1 int; r1 int;
begin
  delete from public.matches m using public.opportunities o
   where o.id = m.opportunity_id and o.status = 'closed' and o.closed_at < now() - interval '30 days'
     and m.state <> 'saved' and not exists (select 1 from public.applications a where a.user_id = m.user_id and a.opportunity_id = m.opportunity_id);
  get diagnostics m1 = row_count;

  delete from public.matches m using (
    select id from (
      select id, row_number() over (partition by user_id order by score desc, created_at desc) rn
      from public.matches where state in ('new', 'seen', 'dismissed')
    ) ranked where rn > 300
  ) extra where m.id = extra.id;
  get diagnostics m2 = row_count;

  update public.opportunities set description_md = null, embedding = null
   where status = 'closed' and closed_at < now() - interval '90 days' and (description_md is not null or embedding is not null);
  get diagnostics o1 = row_count;

  delete from public.notifications where created_at < now() - interval '90 days' and (read_at is not null or channel = 'email');
  get diagnostics n1 = row_count;
  delete from public.ingestion_runs where started_at < now() - interval '90 days';
  get diagnostics r1 = row_count;
  delete from public.robots_cache where fetched_at < now() - interval '30 days';
  return jsonb_build_object('matches_closed', m1, 'matches_over_cap', m2, 'listings_trimmed', o1, 'notifications', n1, 'runs', r1);
end $$;
revoke execute on function public.run_retention() from public, anon, authenticated;

-- Database size, for the admin health screen (Free plan limit: 500 MB).
create or replace function public.database_size_mb() returns numeric
language sql stable security definer set search_path = public as $$
  select round(pg_database_size(current_database()) / 1024.0 / 1024.0, 1);
$$;
revoke execute on function public.database_size_mb() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('retention', '40 3 * * *', $c$select public.run_retention()$c$);
    -- Free-plan Edge Functions get 2 s CPU per request: the queue worker runs every minute with small batches.
  end if;
end $$;
