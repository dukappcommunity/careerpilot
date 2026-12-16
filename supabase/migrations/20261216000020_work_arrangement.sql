-- Work-arrangement categories for every job (existing and new), structured description sections, and filters.
-- No data is changed: the category is computed from the remote type and employment type each listing already has.

-- ----------------------------------------------------------------------------- work arrangement
-- remote | hybrid | onsite | part_time. Part-time wins (a part-time remote job is filed as part-time; the remote
-- filter still finds it). Hybrid is never counted as remote or on-site. Null when the source does not say.
alter table public.opportunities add column if not exists work_arrangement text generated always as (
  case
    when employment_type = 'part_time' then 'part_time'
    when remote_type in ('fully_remote', 'remote_regions') then 'remote'
    when remote_type = 'hybrid' then 'hybrid'
    when remote_type = 'onsite' then 'onsite'
  end
) stored;
create index if not exists opportunities_work_idx on public.opportunities (work_arrangement) where type = 'job';

-- ----------------------------------------------------------------------------- description sections
-- Written by the AI step from the original posting only: { about_company, responsibilities[], requirements[], offer[] }.
alter table public.opportunities add column if not exists description_sections jsonb;

-- Public view: same columns and filter as before, two appended.
create or replace view public.public_opportunities with (security_invoker = true) as
select o.id, o.type, o.slug, o.title, o.organization, o.organization_domain, o.logo_url, o.category,
       o.source_url, o.application_url, o.summary, o.requirements,
       o.posted_at, o.deadline, o.deadline_tz, o.locations, o.eligible_countries, o.languages, o.last_verified,
       o.status, o.closed_at, o.remote_type, o.allowed_timezones, o.employment_type, o.seniority,
       o.salary_min, o.salary_max, o.salary_currency, o.salary_period, o.skills, o.visa_sponsorship,
       o.degree_levels, o.fields_of_study, o.host_country, o.host_institution, o.funding_type, o.coverage,
       o.eligibility, o.required_documents, o.number_of_awards, o.apply_routes, o.updated_at,
       s.name as source_name, s.attribution as source_attribution, coalesce(s.allow_structured_data, true) as allow_structured_data,
       o.region_rank,
       coalesce(s.follow_links, false) as source_follow_links,
       o.work_arrangement,
       o.description_sections
from public.opportunities o
left join public.sources s on s.id = o.source_id
where o.status in ('open', 'closing_soon', 'unverified') and (o.deadline is null or o.deadline > now());
grant select on public.public_opportunities to anon, authenticated;

-- ----------------------------------------------------------------------------- search: work filter, Rwanda-first tie-break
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
      -- Work arrangement (any of): remote | hybrid | onsite (not part-time) | part_time
      and (not (p ? 'work') or exists (select 1 from jsonb_array_elements_text(p -> 'work') w(v) where
            (w.v = 'remote' and o.remote_type in ('fully_remote', 'remote_regions'))
         or (w.v = 'hybrid' and o.remote_type = 'hybrid')
         or (w.v = 'onsite' and o.remote_type = 'onsite' and coalesce(o.employment_type, '') <> 'part_time')
         or (w.v = 'part_time' and o.employment_type = 'part_time')))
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
    r.score desc nulls last, r.region_rank desc, r.posted_at desc nulls last
  limit (select lim from f) offset (select off from f);
$$;
grant execute on function public.search_opportunities(jsonb) to anon, authenticated;
