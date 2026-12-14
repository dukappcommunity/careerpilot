-- CareerPilot 0006: source-level structured-data permission, private calendar feed token, notification helpers.

-- Some sources forbid passing their jobs on to Google Jobs (e.g. Remotive), so JobPosting markup is per source.
alter table public.sources add column if not exists allow_structured_data boolean not null default true;
update public.sources set allow_structured_data = false where connector = 'remotive';

-- Private .ics feed: /functions/v1/calendar-feed?token=...  (rotatable)
alter table public.users add column if not exists calendar_token uuid not null default gen_random_uuid();
create unique index if not exists users_calendar_token_idx on public.users (calendar_token);

create or replace function public.rotate_calendar_token() returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid := gen_random_uuid();
begin
  if not public.session_ok() then raise exception 'permission denied'; end if;
  update public.users set calendar_token = t where id = auth.uid();
  return t;
end $$;
grant execute on function public.rotate_calendar_token() to authenticated;

drop view if exists public.public_opportunities cascade;
create view public.public_opportunities with (security_invoker = true) as
select o.id, o.type, o.slug, o.title, o.organization, o.organization_domain, o.logo_url, o.category,
       o.source_url, o.application_url, o.summary, o.description_md, o.republish_allowed, o.requirements,
       o.posted_at, o.deadline, o.deadline_tz, o.locations, o.eligible_countries, o.languages, o.last_verified,
       o.status, o.closed_at, o.remote_type, o.allowed_timezones, o.employment_type, o.seniority,
       o.salary_min, o.salary_max, o.salary_currency, o.salary_period, o.skills, o.visa_sponsorship,
       o.degree_levels, o.fields_of_study, o.host_country, o.host_institution, o.funding_type, o.coverage,
       o.eligibility, o.required_documents, o.number_of_awards, o.apply_routes, o.updated_at,
       s.name as source_name, s.attribution as source_attribution, coalesce(s.allow_structured_data, true) as allow_structured_data
from public.opportunities o
left join public.sources s on s.id = o.source_id
where o.status in ('open', 'closing_soon', 'closed', 'unverified');
grant select on public.public_opportunities to anon, authenticated;
grant select (allow_structured_data) on public.sources to anon;

create or replace function public.similar_open(p_id uuid, p_limit int default 6)
returns setof public.public_opportunities
language sql stable security invoker set search_path = public, extensions as $$
  select po.* from public.public_opportunities po
  join public.opportunities o on o.id = po.id
  cross join (select type, category, embedding from public.opportunities where id = p_id) ref
  where po.id <> p_id and po.status in ('open', 'closing_soon') and po.type = ref.type
  order by case when ref.embedding is not null and o.embedding is not null then o.embedding <=> ref.embedding else 2 end,
           (po.category = ref.category) desc, po.posted_at desc nulls last
  limit least(p_limit, 12);
$$;
grant execute on function public.similar_open(uuid, int) to anon, authenticated;

-- search_opportunities() left-joins matches; anon has no RLS policy on matches, so it always sees zero match rows.
grant select on public.matches to anon;
