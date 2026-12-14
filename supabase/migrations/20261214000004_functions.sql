-- CareerPilot 0004: database functions (RPCs), public views, storage buckets, realtime.

-- ----------------------------------------------------------------------------- public listing view
-- Read by the edge renderer with the anon key. Only open/closed listings, no embeddings, no user data.
create or replace view public.public_opportunities with (security_invoker = true) as
select o.id, o.type, o.slug, o.title, o.organization, o.organization_domain, o.logo_url, o.category,
       o.source_url, o.application_url, o.summary, o.description_md, o.republish_allowed, o.requirements,
       o.posted_at, o.deadline, o.deadline_tz, o.locations, o.eligible_countries, o.languages, o.last_verified,
       o.status, o.closed_at, o.remote_type, o.allowed_timezones, o.employment_type, o.seniority,
       o.salary_min, o.salary_max, o.salary_currency, o.salary_period, o.skills, o.visa_sponsorship,
       o.degree_levels, o.fields_of_study, o.host_country, o.host_institution, o.funding_type, o.coverage,
       o.eligibility, o.required_documents, o.number_of_awards, o.apply_routes, o.updated_at,
       s.name as source_name, s.attribution as source_attribution
from public.opportunities o
left join public.sources s on s.id = o.source_id
where o.status in ('open', 'closing_soon', 'closed', 'unverified');
grant select on public.public_opportunities to anon, authenticated;

/** Open listings similar to a (closed) listing, for the "Closed" banner page. */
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

/** Sitemap rows per type (jobs, scholarships, guides). */
create or replace function public.sitemap_entries(p_kind text)
returns table (path text, lastmod timestamptz)
language sql stable security invoker set search_path = public as $$
  select case when type = 'job' then '/jobs/' else '/scholarships/' end || slug, updated_at
    from public.opportunities
   where p_kind in ('jobs', 'scholarships') and type = case p_kind when 'jobs' then 'job' else 'scholarship' end
     and status in ('open', 'closing_soon', 'unverified')
  union all
  select '/guides/' || slug, updated_at from public.guides where p_kind = 'guides' and published;
$$;
grant execute on function public.sitemap_entries(text) to anon, authenticated;

-- ----------------------------------------------------------------------------- search with match scores
/**
 * Find jobs / Find scholarships. All filters in one call, backed by indexes, 24 per page.
 * Signed-in callers get their own match score (RLS on matches applies: security invoker).
 */
create or replace function public.search_opportunities(p jsonb)
returns table (
  id uuid, type text, slug text, title text, organization text, logo_url text, category text, posted_at timestamptz,
  deadline timestamptz, status text, remote_type text, employment_type text, seniority text, salary_min numeric,
  salary_max numeric, salary_currency text, salary_period text, skills text[], locations text[], allowed_timezones text[],
  degree_levels text[], host_country text, funding_type text, score int, reasons jsonb, match_state text, total bigint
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
    select o.*, m.score, m.reasons, m.state as match_state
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
         r.score, r.reasons, r.match_state, count(*) over () as total
  from rows r, f
  order by
    case when f.sort = 'deadline' then r.deadline end asc nulls last,
    case when f.sort = 'newest' then r.posted_at end desc nulls last,
    case when f.sort = 'salary' then r.salary_max end desc nulls last,
    r.score desc nulls last, r.posted_at desc nulls last
  limit (select lim from f) offset (select off from f);
$$;
grant execute on function public.search_opportunities(jsonb) to anon, authenticated;

-- ----------------------------------------------------------------------------- dashboard summary (one call)
create or replace function public.dashboard_summary(p_year int default extract(year from now())::int)
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  since timestamptz;
  result jsonb;
begin
  if not public.session_ok() then raise exception 'permission denied'; end if;
  select coalesce(last_seen_at, created_at) into since from public.users where id = uid;
  select jsonb_build_object(
    'new_matches', (select count(*) from public.matches m where m.user_id = uid and m.created_at > since and m.state = 'new'
                      and m.score >= (select match_threshold from public.preferences where user_id = uid)),
    'new_matches_today', (select count(*) from public.matches m where m.user_id = uid and m.created_at > now() - interval '24 hours'
                      and m.score >= (select match_threshold from public.preferences where user_id = uid)),
    'submitted_month', (select count(*) from public.applications a where a.user_id = uid and a.submitted_at >= date_trunc('month', now())),
    'submitted_all', (select count(*) from public.applications a where a.user_id = uid and a.submitted_at is not null),
    'pending_approval', (select count(*) from public.applications a where a.user_id = uid and a.status = 'ready_for_review'),
    'needs_information', (select count(*) from public.applications a where a.user_id = uid and a.status = 'needs_information'),
    'interviews', (select count(*) from public.applications a where a.user_id = uid and a.status in ('interview', 'offer')),
    'deadlines_7d', (select count(*) from public.applications a join public.opportunities o on o.id = a.opportunity_id
                      where a.user_id = uid and a.status in ('saved', 'needs_information', 'ready_for_review', 'approved', 'send_manually')
                        and o.deadline between now() and now() + interval '7 days'),
    'by_month', (select coalesce(jsonb_agg(x order by x.month), '[]'::jsonb) from (
                    select g.month,
                           count(a.*) filter (where a.status in ('submitted', 'acknowledged')) as submitted,
                           count(a.*) filter (where a.status in ('interview', 'offer')) as progressing,
                           count(a.*) filter (where a.status in ('rejected', 'withdrawn', 'expired')) as closed
                    from generate_series(1, 12) as g(month)
                    left join public.applications a on a.user_id = uid and a.submitted_at is not null
                      and extract(year from a.submitted_at) = p_year and extract(month from a.submitted_at) = g.month
                    group by g.month) x),
    'action_needed', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                    select a.id, a.status, a.missing_items, o.title, o.organization, o.deadline, o.type, o.category
                    from public.applications a join public.opportunities o on o.id = a.opportunity_id
                    where a.user_id = uid and a.status in ('needs_information', 'ready_for_review', 'needs_check', 'send_manually')
                    order by o.deadline asc nulls last limit 10) x),
    'in_progress', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                    select a.id, a.status, o.title, o.organization, o.deadline, o.category, a.guided_progress
                    from public.applications a join public.opportunities o on o.id = a.opportunity_id
                    where a.user_id = uid and a.status in ('saved', 'needs_information', 'ready_for_review', 'approved')
                    order by a.updated_at desc limit 4) x),
    'automation', (select jsonb_build_object('paused', u.automation_paused, 'level', u.automation_level,
                      'rules', (select count(*) from public.automation_rules r where r.user_id = uid and r.active))
                   from public.users u where u.id = uid)
  ) into result;
  return result;
end $$;
grant execute on function public.dashboard_summary(int) to authenticated;

-- ----------------------------------------------------------------------------- matching helpers (service role)

/** Top-N open listings by vector similarity to the user's profile embedding (pre-filter before full scoring). */
create or replace function public.match_candidates(p_user uuid, p_type text, p_limit int default 500)
returns table (opportunity_id uuid, similarity double precision)
language sql stable security definer set search_path = public, extensions as $$
  select o.id, case when p.embedding is null or o.embedding is null then 0 else 1 - (o.embedding <=> p.embedding) end
  from public.opportunities o
  cross join (select embedding from public.profiles where user_id = p_user) p
  where o.type = p_type
    and o.status in ('open', 'closing_soon', 'unverified')
    and (o.deadline is null or o.deadline > now())
  order by case when p.embedding is null or o.embedding is null then 2 else o.embedding <=> p.embedding end, o.posted_at desc nulls last
  limit least(p_limit, 1000);
$$;
revoke execute on function public.match_candidates(uuid, text, int) from public, anon, authenticated;

/** Submission caps: per day, per listing, per employer per week. */
create or replace function public.submission_counts(p_user uuid, p_organization text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'today', (select count(*) from public.applications where user_id = p_user and route in ('api', 'email')
               and submitted_at >= date_trunc('day', now())),
    'employer_week', (select count(*) from public.applications a join public.opportunities o on o.id = a.opportunity_id
               where a.user_id = p_user and lower(o.organization) = lower(p_organization) and a.route in ('api', 'email')
                 and a.submitted_at >= now() - interval '7 days')
  );
$$;
revoke execute on function public.submission_counts(uuid, text) from public, anon, authenticated;

/** Daily status sweep: closing soon (7 days), closed when the deadline passed. */
create or replace function public.sweep_deadlines() returns jsonb
language plpgsql security definer set search_path = public as $$
declare closed int; soon int; expired int;
begin
  update public.opportunities set status = 'closed', closed_at = now()
   where status in ('open', 'closing_soon', 'unverified') and deadline < now();
  get diagnostics closed = row_count;
  update public.opportunities set status = 'closing_soon'
   where status = 'open' and deadline between now() and now() + interval '7 days';
  get diagnostics soon = row_count;
  update public.applications a set status = 'expired'
    from public.opportunities o
   where o.id = a.opportunity_id and o.status = 'closed' and o.deadline < now()
     and a.status in ('discovered', 'saved', 'needs_information', 'ready_for_review');
  get diagnostics expired = row_count;
  return jsonb_build_object('closed', closed, 'closing_soon', soon, 'applications_expired', expired);
end $$;
revoke execute on function public.sweep_deadlines() from public, anon, authenticated;

-- ----------------------------------------------------------------------------- Vault (email refresh tokens)

create or replace function public.store_email_token(p_account uuid, p_token text) returns void
language plpgsql security definer set search_path = public, vault as $$
declare sid uuid;
begin
  select refresh_token_secret_id into sid from public.email_accounts where id = p_account;
  if sid is null then
    sid := vault.create_secret(p_token, 'email_refresh_' || p_account::text, 'CareerPilot mailbox refresh token');
    update public.email_accounts set refresh_token_secret_id = sid where id = p_account;
  else
    perform vault.update_secret(sid, p_token);
  end if;
end $$;

create or replace function public.read_email_token(p_account uuid) returns text
language sql stable security definer set search_path = public, vault as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds
  join public.email_accounts a on a.refresh_token_secret_id = ds.id
  where a.id = p_account and a.status = 'connected';
$$;

create or replace function public.delete_email_token(p_account uuid) returns void
language plpgsql security definer set search_path = public, vault as $$
begin
  delete from vault.secrets where id = (select refresh_token_secret_id from public.email_accounts where id = p_account);
  update public.email_accounts set refresh_token_secret_id = null, status = 'revoked' where id = p_account;
end $$;

revoke execute on function public.store_email_token(uuid, text) from public, anon, authenticated;
revoke execute on function public.read_email_token(uuid) from public, anon, authenticated;
revoke execute on function public.delete_email_token(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------- storage (private buckets)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('documents', 'documents', false, 10485760, array[
              'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'image/png', 'image/jpeg', 'image/webp']),
           ('exports', 'exports', false, 104857600, array['application/json', 'application/zip'])
    on conflict (id) do nothing;

    -- Files live at <user_id>/<uuid>-<name>; a user only ever reaches their own folder.
    drop policy if exists "documents own read" on storage.objects;
    create policy "documents own read" on storage.objects for select to authenticated
      using (bucket_id in ('documents', 'exports') and (storage.foldername(name))[1] = auth.uid()::text and public.session_ok());
    drop policy if exists "documents own write" on storage.objects;
    create policy "documents own write" on storage.objects for insert to authenticated
      with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text and public.session_ok());
    drop policy if exists "documents own delete" on storage.objects;
    create policy "documents own delete" on storage.objects for delete to authenticated
      using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text and public.session_ok());
  end if;
end $$;

-- ----------------------------------------------------------------------------- realtime
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.matches; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.applications; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
  end if;
end $$;
