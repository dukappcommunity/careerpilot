-- CareerPilot 0012: the database is a user and application management system, not a listing repository.
--
-- * `opportunities` is a short-lived CACHE of what the external sources currently list. It holds only compact fields
--   needed for cards, filters, matching and SEO key facts. Full descriptions are NOT stored: they are fetched live from
--   the source when someone opens a listing (Edge Function `listing-details`).
-- * Cache rows are refreshed by the daily ingestion. They leave the cache when the source stops listing them, or when
--   they have not been seen for 3 days. Past-deadline listings are hidden at once (status 'expired') and are never
--   presented as active. Curated scholarships (no feed to re-fetch) leave the cache 30 days after their deadline.
-- * Applications and saved opportunities never depend on the cache: they store the ORIGINAL SOURCE ID
--   (source_key + external_id) and a small snapshot, so history survives when a listing disappears.

-- ----------------------------------------------------------------------------- statuses
alter table public.opportunities drop constraint if exists opportunities_status_check;
alter table public.opportunities add constraint opportunities_status_check
  check (status in ('open', 'closing_soon', 'closed', 'expired', 'unverified', 'pending_review', 'flagged'));

-- ----------------------------------------------------------------------------- slim the cache
drop view if exists public.public_opportunities cascade;  -- also drops similar_open(); recreated below
alter table public.opportunities drop column if exists description_md;
alter table public.opportunities drop column if exists republish_allowed;
alter table public.opportunities add column if not exists external_id text;
alter table public.opportunities add column if not exists last_seen_at timestamptz not null default now();
alter table public.opportunities add column if not exists cache_expires_at timestamptz;
create unique index if not exists opportunities_source_external_idx on public.opportunities (source_id, external_id) where external_id is not null;
create index if not exists opportunities_cache_expiry_idx on public.opportunities (cache_expires_at) where cache_expires_at is not null;

-- ----------------------------------------------------------------------------- applications & saved items keep the source ID
alter table public.applications alter column opportunity_id drop not null;
alter table public.applications drop constraint if exists applications_opportunity_id_fkey;
alter table public.applications add constraint applications_opportunity_id_fkey
  foreign key (opportunity_id) references public.opportunities (id) on delete set null;
alter table public.applications add column if not exists source_key text;      -- e.g. 'greenhouse:gitlab'
alter table public.applications add column if not exists external_id text;     -- the job / scholarship ID at the source
alter table public.applications add column if not exists opportunity_snapshot jsonb;
create index if not exists applications_external_idx on public.applications (source_key, external_id);

alter table public.matches alter column opportunity_id drop not null;
alter table public.matches drop constraint if exists matches_opportunity_id_fkey;
alter table public.matches add constraint matches_opportunity_id_fkey
  foreign key (opportunity_id) references public.opportunities (id) on delete set null;
alter table public.matches add column if not exists opportunity_snapshot jsonb;

/** The minimum a user needs to recognise an opportunity in their history (no descriptions). */
create or replace function public.opportunity_snapshot(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', o.id, 'type', o.type, 'slug', o.slug, 'title', o.title, 'organization', o.organization, 'category', o.category,
    'deadline', o.deadline, 'application_url', o.application_url, 'source_url', o.source_url, 'apply_email', o.apply_email,
    'host_country', o.host_country, 'remote_type', o.remote_type, 'employment_type', o.employment_type, 'funding_type', o.funding_type,
    'degree_levels', to_jsonb(o.degree_levels), 'salary_min', o.salary_min, 'salary_max', o.salary_max, 'salary_currency', o.salary_currency,
    'salary_period', o.salary_period, 'source_key', s.key, 'source_name', s.name, 'external_id', o.external_id, 'captured_at', now())
  from public.opportunities o left join public.sources s on s.id = o.source_id
  where o.id = p_id;
$$;
revoke execute on function public.opportunity_snapshot(uuid) from public, anon;
grant execute on function public.opportunity_snapshot(uuid) to authenticated;  -- used by the triggers below

/** Record the source ID and a snapshot whenever an application is linked to a cached listing. */
-- Trigger functions run as the caller (not security definer) so current_user tells users and the system apart.
create or replace function public.applications_capture_source() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.opportunity_id is not null then
    new.opportunity_snapshot := public.opportunity_snapshot(new.opportunity_id);
    new.source_key := new.opportunity_snapshot ->> 'source_key';
    new.external_id := new.opportunity_snapshot ->> 'external_id';
  elsif tg_op = 'UPDATE' and current_user = 'authenticated' then
    -- History is read-only for users once the listing is gone.
    new.opportunity_snapshot := old.opportunity_snapshot;
    new.source_key := old.source_key;
    new.external_id := old.external_id;
  end if;
  return new;
end $$;
drop trigger if exists applications_capture_source on public.applications;
create trigger applications_capture_source before insert or update on public.applications
  for each row execute function public.applications_capture_source();

create or replace function public.matches_capture_saved() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.state = 'saved' and new.opportunity_id is not null and (tg_op = 'INSERT' or old.state is distinct from 'saved' or old.opportunity_snapshot is null) then
    new.opportunity_snapshot := public.opportunity_snapshot(new.opportunity_id);
  elsif tg_op = 'UPDATE' and current_user = 'authenticated' then
    new.opportunity_snapshot := old.opportunity_snapshot;
  end if;
  return new;
end $$;
drop trigger if exists matches_capture_saved on public.matches;
create trigger matches_capture_saved before insert or update on public.matches
  for each row execute function public.matches_capture_saved();

-- ----------------------------------------------------------------------------- public view (active listings only)
create view public.public_opportunities with (security_invoker = true) as
select o.id, o.type, o.slug, o.title, o.organization, o.organization_domain, o.logo_url, o.category,
       o.source_url, o.application_url, o.summary, o.requirements,
       o.posted_at, o.deadline, o.deadline_tz, o.locations, o.eligible_countries, o.languages, o.last_verified,
       o.status, o.closed_at, o.remote_type, o.allowed_timezones, o.employment_type, o.seniority,
       o.salary_min, o.salary_max, o.salary_currency, o.salary_period, o.skills, o.visa_sponsorship,
       o.degree_levels, o.fields_of_study, o.host_country, o.host_institution, o.funding_type, o.coverage,
       o.eligibility, o.required_documents, o.number_of_awards, o.apply_routes, o.updated_at,
       s.name as source_name, s.attribution as source_attribution, coalesce(s.allow_structured_data, true) as allow_structured_data
from public.opportunities o
left join public.sources s on s.id = o.source_id
where o.status in ('open', 'closing_soon', 'unverified') and (o.deadline is null or o.deadline > now());
grant select on public.public_opportunities to anon, authenticated;

create or replace function public.similar_open(p_id uuid, p_limit int default 6)
returns setof public.public_opportunities
language sql stable security invoker set search_path = public, extensions as $$
  select po.* from public.public_opportunities po
  join public.opportunities o on o.id = po.id
  cross join (select type, category, embedding from public.opportunities where id = p_id) ref
  where po.id <> p_id and po.type = ref.type
  order by case when ref.embedding is not null and o.embedding is not null then o.embedding <=> ref.embedding else 2 end,
           (po.category = ref.category) desc, po.posted_at desc nulls last
  limit least(p_limit, 12);
$$;
grant execute on function public.similar_open(uuid, int) to anon, authenticated;

-- Anonymous visitors only ever see active listings; signed-in users can still open a closed one they applied to.
drop policy if exists opportunities_public on public.opportunities;
create policy opportunities_public on public.opportunities for select to anon
  using (status in ('open', 'closing_soon', 'unverified'));
drop policy if exists opportunities_signed_in on public.opportunities;
create policy opportunities_signed_in on public.opportunities for select to authenticated
  using (status in ('open', 'closing_soon', 'unverified', 'closed', 'expired') or public.is_admin());

-- ----------------------------------------------------------------------------- cache maintenance (hourly)
create or replace function public.maintain_listing_cache() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_expired int; n_soon int; n_apps int; n_evicted int;
begin
  -- Never presented as active once the deadline has passed.
  update public.opportunities set status = 'expired', closed_at = coalesce(closed_at, deadline)
   where deadline is not null and deadline < now() and status not in ('expired', 'closed');
  get diagnostics n_expired = row_count;
  update public.opportunities set status = 'closing_soon'
   where status = 'open' and deadline between now() and now() + interval '7 days';
  get diagnostics n_soon = row_count;
  -- Applications never sent before the deadline: marked expired, kept.
  update public.applications a set status = 'expired'
    from public.opportunities o
   where o.id = a.opportunity_id and o.status in ('expired', 'closed')
     and a.status in ('discovered', 'saved', 'needs_information', 'ready_for_review');
  get diagnostics n_apps = row_count;

  -- Leave the cache: removed from the source, not seen for 3 days, or a curated scholarship 30 days past deadline.
  drop table if exists _evict;
  create temporary table _evict on commit drop as
    select o.id from public.opportunities o left join public.sources s on s.id = o.source_id
     where o.status = 'closed'
        or (o.cache_expires_at is not null and o.cache_expires_at < now())
        or (coalesce(s.connector, 'manual') = 'manual' and o.status = 'expired' and o.deadline < now() - interval '30 days');

  -- Refresh history snapshots one last time, then detach (applications/saved items are never deleted).
  update public.applications a set opportunity_snapshot = public.opportunity_snapshot(a.opportunity_id)
   where a.opportunity_id in (select id from _evict);
  update public.matches m set opportunity_snapshot = public.opportunity_snapshot(m.opportunity_id)
   where m.state = 'saved' and m.opportunity_id in (select id from _evict);
  delete from public.matches where state <> 'saved' and opportunity_id in (select id from _evict);  -- computed scores only
  delete from public.opportunities where id in (select id from _evict);
  get diagnostics n_evicted = row_count;
  return jsonb_build_object('expired', n_expired, 'closing_soon', n_soon, 'applications_expired', n_apps, 'evicted', n_evicted);
end $$;
revoke execute on function public.maintain_listing_cache() from public, anon, authenticated;

-- The hourly 'sweep-deadlines' cron job (0005) and verify-listings call sweep_deadlines(): route it to the cache maintenance.
create or replace function public.sweep_deadlines() returns jsonb
language sql security definer set search_path = public as $$ select public.maintain_listing_cache(); $$;
revoke execute on function public.sweep_deadlines() from public, anon, authenticated;

-- run_retention (0011) without the description trimming (descriptions are no longer stored) and without listing
-- deletion (the cache maintenance owns that).
create or replace function public.run_retention() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m2 int; n1 int; r1 int;
begin
  delete from public.matches m using (
    select id from (
      select id, row_number() over (partition by user_id order by score desc, created_at desc) rn
      from public.matches where state in ('new', 'seen', 'dismissed')
    ) ranked where rn > 300
  ) extra where m.id = extra.id;
  get diagnostics m2 = row_count;
  delete from public.notifications where created_at < now() - interval '90 days' and (read_at is not null or channel = 'email');
  get diagnostics n1 = row_count;
  delete from public.ingestion_runs where started_at < now() - interval '90 days';
  get diagnostics r1 = row_count;
  delete from public.robots_cache where fetched_at < now() - interval '30 days';
  return jsonb_build_object('matches_over_cap', m2, 'notifications', n1, 'runs', r1);
end $$;
revoke execute on function public.run_retention() from public, anon, authenticated;

-- Sitemap entries only for active listings.
create or replace function public.sitemap_entries(p_kind text)
returns table (path text, lastmod timestamptz)
language sql stable security invoker set search_path = public as $$
  select case when type = 'job' then '/jobs/' else '/scholarships/' end || slug, updated_at
    from public.public_opportunities
   where p_kind in ('jobs', 'scholarships') and type = case p_kind when 'jobs' then 'job' else 'scholarship' end
  union all
  select '/guides/' || slug, updated_at from public.guides where p_kind = 'guides' and published;
$$;
grant execute on function public.sitemap_entries(text) to anon, authenticated;
