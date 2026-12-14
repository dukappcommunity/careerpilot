-- CareerPilot 0013: reminders and alerts, monitoring (AI cost, job runs), exchange-rate source, support grants.

-- ----------------------------------------------------------------------------- notification types
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type in (
  'new_matches', 'needs_information', 'awaiting_approval', 'deadline', 'submitted', 'failed', 'reply', 'document_expiring',
  'weekly_summary', 'system', 'reminder', 'saved_search', 'admin_alert', 'support_access'));

-- Follow-up reminders on application notes are sent once.
alter table public.application_notes add column if not exists notified_at timestamptz;
create index if not exists application_notes_due_idx on public.application_notes (due_at) where due_at is not null and notified_at is null;
create index if not exists matches_remind_idx on public.matches (remind_at) where remind_at is not null;

-- Saved-search alerts look only at listings first seen since the last alert.
create or replace function public.search_opportunities(p jsonb)
returns table (
  id uuid, type text, slug text, title text, organization text, logo_url text, category text, posted_at timestamptz,
  deadline timestamptz, status text, remote_type text, employment_type text, seniority text, salary_min numeric,
  salary_max numeric, salary_currency text, salary_period text, skills text[], locations text[], allowed_timezones text[],
  degree_levels text[], host_country text, funding_type text, score int, reasons jsonb, match_state text, match_id uuid, total bigint
)
language sql stable security invoker set search_path = public as $$
  with f as (
    select coalesce(p ->> 'type', 'job') as type,
           nullif(p ->> 'q', '') as q,
           coalesce((p ->> 'min_score')::int, 0) as min_score,
           nullif(p ->> 'salary_min', '')::numeric as salary_min,
           nullif(p ->> 'salary_max', '')::numeric as salary_max,
           nullif(p ->> 'posted_within_days', '')::int as posted_within,
           coalesce(p ->> 'sort', 'score') as sort,
           least(coalesce((p ->> 'limit')::int, 24), 48) as lim,
           coalesce((p ->> 'offset')::int, 0) as off
  ), rows as (
    select o.*, m.score, m.reasons, m.state as match_state, m.id as match_id
    from public.opportunities o
    cross join f
    left join public.matches m on m.opportunity_id = o.id and m.user_id = auth.uid()
    where o.type = f.type
      and o.status in ('open', 'closing_soon', 'unverified')
      and (o.deadline is null or o.deadline > now())
      and (f.q is null or o.search @@ websearch_to_tsquery('simple', f.q))
      and (f.min_score = 0 or coalesce(m.score, 0) >= f.min_score)
      and coalesce(m.state, 'new') <> 'dismissed'
      and (not (p ? 'categories') or o.category = any (array(select jsonb_array_elements_text(p -> 'categories'))))
      and (not (p ? 'employment_types') or o.employment_type = any (array(select jsonb_array_elements_text(p -> 'employment_types'))))
      and (not (p ? 'remote_types') or o.remote_type = any (array(select jsonb_array_elements_text(p -> 'remote_types'))))
      and (not (p ? 'seniority') or o.seniority = any (array(select jsonb_array_elements_text(p -> 'seniority'))))
      and (not (p ? 'salary_period') or o.salary_period = p ->> 'salary_period')
      and (f.salary_min is null or coalesce(o.salary_max, o.salary_min) >= f.salary_min)
      and (f.salary_max is null or coalesce(o.salary_min, o.salary_max) <= f.salary_max)
      and (f.posted_within is null or o.posted_at >= now() - make_interval(days => f.posted_within))
      and (not (p ? 'first_seen_after') or o.first_seen > (p ->> 'first_seen_after')::timestamptz)
      and (not (p ? 'degree_levels') or o.degree_levels && array(select jsonb_array_elements_text(p -> 'degree_levels')))
      and (not (p ? 'host_country') or o.host_country = p ->> 'host_country')
      and (not (p ? 'funding_type') or o.funding_type = p ->> 'funding_type')
      and (not (p ? 'deadline_before') or o.deadline <= (p ->> 'deadline_before')::timestamptz)
      and (not (p ? 'timezone') or cardinality(o.allowed_timezones) = 0 or p ->> 'timezone' = any (o.allowed_timezones))
  )
  select r.id, r.type, r.slug, r.title, r.organization, r.logo_url, r.category, r.posted_at, r.deadline, r.status,
         r.remote_type, r.employment_type, r.seniority, r.salary_min, r.salary_max, r.salary_currency, r.salary_period,
         r.skills, r.locations, r.allowed_timezones, r.degree_levels, r.host_country, r.funding_type,
         r.score, r.reasons, r.match_state, r.match_id, count(*) over () as total
  from rows r, f
  order by
    case when f.sort = 'deadline' then r.deadline end asc nulls last,
    case when f.sort = 'newest' then r.posted_at end desc nulls last,
    case when f.sort = 'salary' then r.salary_max end desc nulls last,
    r.score desc nulls last, r.posted_at desc nulls last
  limit (select lim from f) offset (select off from f);
$$;
grant execute on function public.search_opportunities(jsonb) to anon, authenticated;

-- ----------------------------------------------------------------------------- monitoring
-- AI usage per call (tokens only; never prompts or outputs) for cost per user.
create table if not exists public.llm_usage (
  id bigint generated always as identity primary key,
  user_id uuid references public.users (id) on delete set null,
  feature text not null,          -- resume-parse, listing-extract, draft, reply-classify
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists llm_usage_created_idx on public.llm_usage (created_at desc);
create index if not exists llm_usage_user_idx on public.llm_usage (user_id);
alter table public.llm_usage enable row level security;  -- service role / admin RPC only

-- Scheduled function runs (duration against the Edge Function limits, items processed, errors).
create table if not exists public.job_runs (
  id bigint generated always as identity primary key,
  fn text not null,
  started_at timestamptz not null default now(),
  duration_ms int not null,
  items int not null default 0,
  error text
);
create index if not exists job_runs_fn_idx on public.job_runs (fn, started_at desc);
alter table public.job_runs enable row level security;

-- Prices per million tokens (USD). Update when the model or prices change.
create table if not exists public.llm_prices (
  model text primary key,
  input_per_mtok numeric not null,
  output_per_mtok numeric not null
);
alter table public.llm_prices enable row level security;
insert into public.llm_prices (model, input_per_mtok, output_per_mtok) values
  ('claude-opus-5-5', 4, 20), ('claude-sonnet-5-5', 2, 10), ('claude-haiku-5-5', 0.10, 0.50)
on conflict (model) do nothing;

/** Admin health numbers for the last p_days: AI cost (total, per active user, top users), job durations, submissions. */
create or replace function public.monitoring_summary(p_days int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with u as (
    select l.user_id, sum(l.input_tokens * coalesce(p.input_per_mtok, 4) / 1e6 + l.output_tokens * coalesce(p.output_per_mtok, 20) / 1e6) cost, count(*) calls
    from public.llm_usage l left join public.llm_prices p on p.model = l.model
    where l.created_at > now() - make_interval(days => p_days)
    group by l.user_id
  ), j as (
    select fn, count(*) runs, round(avg(duration_ms)) avg_ms, max(duration_ms) max_ms,
           count(*) filter (where duration_ms > 120000) near_timeout, count(*) filter (where error is not null) errors
    from public.job_runs where started_at > now() - make_interval(days => p_days) group by fn
  ), s as (
    select count(*) filter (where status in ('submitted', 'acknowledged', 'interview', 'offer')) ok,
           count(*) filter (where status in ('send_manually', 'needs_check')) failed
    from public.applications where route in ('api', 'email') and updated_at > now() - make_interval(days => p_days)
  )
  select jsonb_build_object(
    'days', p_days,
    'ai_cost_usd', (select round(coalesce(sum(cost), 0)::numeric, 2) from u),
    'ai_calls', (select coalesce(sum(calls), 0) from u),
    'ai_cost_per_user_usd', (select round(coalesce(avg(cost), 0)::numeric, 4) from u where user_id is not null),
    'ai_cost_system_usd', (select round(coalesce(sum(cost), 0)::numeric, 2) from u where user_id is null),
    'ai_top_users', (select coalesce(jsonb_agg(x), '[]') from (select user_id, round(cost::numeric, 3) cost, calls from u where user_id is not null order by cost desc limit 5) x),
    'jobs', (select coalesce(jsonb_agg(j order by fn), '[]') from j),
    'submissions_ok', (select ok from s), 'submissions_failed', (select failed from s),
    'submission_error_rate', (select case when ok + failed = 0 then 0 else round(failed::numeric / (ok + failed), 3) end from s)
  );
$$;
revoke execute on function public.monitoring_summary(int) from public, anon, authenticated;

-- ----------------------------------------------------------------------------- exchange rates
alter table public.fx_rates add column if not exists source text not null default 'seed';

-- ----------------------------------------------------------------------------- support grants
-- A user grants an admin time-limited access to their documents (every access is in their activity log).
drop policy if exists support_grants_own on public.support_grants;
create policy support_grants_own on public.support_grants for all to authenticated
  using (public.owns(user_id) or public.is_admin()) with check (public.owns(user_id) and expires_at <= now() + interval '7 days');

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('monitoring-cleanup', '35 4 * * *', $c$
      delete from public.llm_usage where created_at < now() - interval '180 days';
      delete from public.job_runs where started_at < now() - interval '60 days';
    $c$);
  end if;
end $$;
