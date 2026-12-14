-- CareerPilot 0009: search results carry the caller's match id (bookmark / dismiss from the Find pages).
drop function if exists public.search_opportunities(jsonb);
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
