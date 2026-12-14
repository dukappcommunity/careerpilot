-- CareerPilot 0002: sources, opportunities (jobs + scholarships), ingestion runs, matches.

create table if not exists public.sources (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,                      -- connector module name, e.g. 'greenhouse:gitlab'
  connector text not null,                       -- 'greenhouse' | 'lever' | 'remotive' | 'manual' ...
  name text not null,
  type text not null check (type in ('job', 'scholarship', 'mixed')),
  access_method text not null check (access_method in ('official_api', 'feed', 'licensed_provider', 'permitted_crawl', 'manual_curation')),
  config jsonb not null default '{}'::jsonb,     -- e.g. { "board": "gitlab" }
  tos_url text,
  tos_reviewed_at date,
  tos_notes text,                                -- what is allowed
  republish_allowed boolean not null default false,
  attribution text,                              -- e.g. 'Source: Remotive (link back required)'
  rate_limit_per_min int not null default 30,
  schedule_minute int not null default 0 check (schedule_minute between 0 and 59),
  schedule_hour int not null default 2 check (schedule_hour between 0 and 23),
  etag text,
  last_modified text,
  last_run_at timestamptz,
  consecutive_failures int not null default 0,
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- A source cannot be enabled without a recorded terms review.
  constraint sources_reviewed_before_enable check (not enabled or (tos_url is not null and tos_reviewed_at is not null))
);
drop trigger if exists sources_updated on public.sources;
create trigger sources_updated before update on public.sources for each row execute function public.set_updated_at();

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('job', 'scholarship')),
  slug text not null unique,
  title text not null,
  organization text not null,
  organization_domain text,
  logo_url text,
  category text not null default 'other',
  source_id uuid references public.sources (id) on delete set null,
  source_url text,
  application_url text,
  apply_email text,
  apply_routes text[] not null default '{link}',  -- subset of {api, email, link}
  apply_instructions text,                       -- e.g. "Put REF-123 in the subject, PDF only"
  description_md text,
  summary text,                                  -- our own 2-3 sentence factual summary
  requirements jsonb not null default '[]'::jsonb,
  posted_at timestamptz,
  deadline timestamptz,
  deadline_tz text,
  locations text[] not null default '{}',
  eligible_countries text[] not null default '{}',  -- ISO 3166 alpha-2; empty = worldwide
  languages text[] not null default '{}',
  first_seen timestamptz not null default now(),
  last_verified timestamptz,
  link_ok boolean,
  status text not null default 'open' check (status in ('open', 'closing_soon', 'closed', 'unverified', 'pending_review', 'flagged')),
  flags text[] not null default '{}',
  content_hash text,
  closed_at timestamptz,
  republish_allowed boolean not null default false,
  -- jobs
  remote_type text check (remote_type in ('fully_remote', 'remote_regions', 'hybrid', 'onsite')),
  allowed_timezones text[] not null default '{}',
  employment_type text check (employment_type in ('full_time', 'part_time', 'contract', 'freelance', 'internship', 'temporary')),
  seniority text check (seniority in ('intern', 'junior', 'mid', 'senior', 'lead', 'executive')),
  min_years_experience numeric,
  salary_min numeric,
  salary_max numeric,
  salary_currency text,
  salary_period text check (salary_period in ('hour', 'day', 'week', 'month', 'year')),
  skills text[] not null default '{}',
  preferred_skills text[] not null default '{}',
  visa_sponsorship boolean,
  -- scholarships
  degree_levels text[] not null default '{}',
  fields_of_study text[] not null default '{}',
  host_country text,
  host_institution text,
  funding_type text check (funding_type in ('full', 'partial')),
  coverage jsonb not null default '{}'::jsonb,     -- { tuition, stipend: {amount, currency, period}, travel, insurance, housing }
  eligibility jsonb not null default '{}'::jsonb,  -- { citizenships[], min_age, max_age, min_gpa, work_experience_years, language_tests{} }
  required_documents text[] not null default '{}',
  number_of_awards int,
  ai_essay_policy text,
  -- search & matching
  embedding extensions.vector(512),
  search tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(organization, '')), 'B') ||
    setweight(to_tsvector('simple', coalesce(summary, '')), 'C')
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists opportunities_status_idx on public.opportunities (status);
create index if not exists opportunities_type_status_idx on public.opportunities (type, status, posted_at desc);
create index if not exists opportunities_deadline_idx on public.opportunities (deadline);
create index if not exists opportunities_category_idx on public.opportunities (category);
create index if not exists opportunities_source_idx on public.opportunities (source_id);
create index if not exists opportunities_remote_idx on public.opportunities (remote_type);
create index if not exists opportunities_salary_idx on public.opportunities (salary_max);
create index if not exists opportunities_host_country_idx on public.opportunities (host_country);
create index if not exists opportunities_funding_idx on public.opportunities (funding_type);
create index if not exists opportunities_skills_idx on public.opportunities using gin (skills);
create index if not exists opportunities_degree_idx on public.opportunities using gin (degree_levels);
create index if not exists opportunities_search_idx on public.opportunities using gin (search);
create index if not exists opportunities_dedupe_idx on public.opportunities (lower(organization), lower(title));
create index if not exists opportunities_embedding_idx on public.opportunities using hnsw (embedding extensions.vector_cosine_ops);
drop trigger if exists opportunities_updated on public.opportunities;
create trigger opportunities_updated before update on public.opportunities for each row execute function public.set_updated_at();

create table if not exists public.opportunity_sources (
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  source_id uuid not null references public.sources (id) on delete cascade,
  external_id text not null,
  source_url text,
  last_seen timestamptz not null default now(),
  primary key (source_id, external_id)
);
create index if not exists opportunity_sources_opp_idx on public.opportunity_sources (opportunity_id);

create table if not exists public.ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.sources (id) on delete cascade,
  kind text not null default 'ingest' check (kind in ('ingest', 'verify')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  fetched int not null default 0,
  new int not null default 0,
  updated int not null default 0,
  closed int not null default 0,
  flagged int not null default 0,
  errors jsonb not null default '[]'::jsonb,
  status text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed'))
);
create index if not exists ingestion_runs_source_idx on public.ingestion_runs (source_id, started_at desc);

-- Admin notes for common application portals (Workday, Taleo, ...), shown on guided pages.
create table if not exists public.platform_notes (
  id uuid primary key default gen_random_uuid(),
  platform text not null unique,
  url_pattern text not null,          -- regex matched against application_url
  steps jsonb not null default '[]'::jsonb,
  gotchas text,
  minutes_to_complete int,
  last_verified date,
  updated_at timestamptz not null default now()
);

-- Public evergreen guides (/guides/[slug]).
create table if not exists public.guides (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  description text not null,
  answer text not null,               -- 2-3 sentence factual opener (GEO)
  body_md text not null,
  sources jsonb not null default '[]'::jsonb,   -- [{label, url}]
  author text not null default 'CareerPilot editorial team',
  published boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.fx_rates (
  currency text primary key,
  usd_rate numeric not null,          -- 1 USD = usd_rate units of currency
  as_of date not null
);

-- ----------------------------------------------------------------------------- matches

create table if not exists public.weights_versions (
  version int primary key,
  kind text not null check (kind in ('job', 'scholarship')),
  weights jsonb not null,
  created_at timestamptz not null default now(),
  unique (version, kind)
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  score int not null check (score between 0 and 100),
  breakdown jsonb not null default '{}'::jsonb,
  reasons jsonb not null default '[]'::jsonb,
  gaps jsonb not null default '[]'::jsonb,
  weights_version int not null default 1,
  state text not null default 'new' check (state in ('new', 'seen', 'saved', 'dismissed')),
  dismiss_reason text,
  remind_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, opportunity_id)
);
create index if not exists matches_user_score_idx on public.matches (user_id, score desc);
create index if not exists matches_opportunity_idx on public.matches (opportunity_id);
create index if not exists matches_user_state_idx on public.matches (user_id, state);
drop trigger if exists matches_updated on public.matches;
create trigger matches_updated before update on public.matches for each row execute function public.set_updated_at();

-- Users may only change a match's state, dismiss reason and reminder.
create or replace function public.matches_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and (
    new.score is distinct from old.score or new.breakdown is distinct from old.breakdown or
    new.reasons is distinct from old.reasons or new.gaps is distinct from old.gaps or
    new.user_id is distinct from old.user_id or new.opportunity_id is distinct from old.opportunity_id
  ) then
    raise exception 'permission denied: match scores are computed by the system';
  end if;
  return new;
end $$;
drop trigger if exists matches_guard on public.matches;
create trigger matches_guard before update on public.matches for each row execute function public.matches_guard();

create table if not exists public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null,
  type text not null check (type in ('job', 'scholarship')),
  query jsonb not null default '{}'::jsonb,
  alert text not null default 'daily' check (alert in ('off', 'instant', 'daily', 'weekly')),
  last_alerted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists saved_searches_user_idx on public.saved_searches (user_id);

-- ----------------------------------------------------------------------------- RLS

alter table public.sources enable row level security;
alter table public.opportunities enable row level security;
alter table public.opportunity_sources enable row level security;
alter table public.ingestion_runs enable row level security;
alter table public.platform_notes enable row level security;
alter table public.guides enable row level security;
alter table public.fx_rates enable row level security;
alter table public.weights_versions enable row level security;
alter table public.matches enable row level security;
alter table public.saved_searches enable row level security;

-- Listings: anyone can read published listings; flagged / pending review rows only admins.
drop policy if exists opportunities_public on public.opportunities;
create policy opportunities_public on public.opportunities for select to anon, authenticated
  using (status in ('open', 'closing_soon', 'closed', 'unverified') or public.is_admin());
drop policy if exists opportunities_admin on public.opportunities;
create policy opportunities_admin on public.opportunities for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists sources_read on public.sources;
create policy sources_read on public.sources for select to anon, authenticated using (true);  -- names + attribution are public
drop policy if exists sources_admin on public.sources;
create policy sources_admin on public.sources for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke select on public.sources from anon;
grant select (id, name, type, attribution, tos_url) on public.sources to anon;

drop policy if exists opportunity_sources_read on public.opportunity_sources;
create policy opportunity_sources_read on public.opportunity_sources for select to anon, authenticated using (true);

drop policy if exists ingestion_runs_admin on public.ingestion_runs;
create policy ingestion_runs_admin on public.ingestion_runs for select to authenticated using (public.is_admin());

drop policy if exists platform_notes_read on public.platform_notes;
create policy platform_notes_read on public.platform_notes for select to authenticated using (true);
drop policy if exists platform_notes_admin on public.platform_notes;
create policy platform_notes_admin on public.platform_notes for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists guides_public on public.guides;
create policy guides_public on public.guides for select to anon, authenticated using (published or public.is_admin());
drop policy if exists guides_admin on public.guides;
create policy guides_admin on public.guides for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists fx_read on public.fx_rates;
create policy fx_read on public.fx_rates for select to anon, authenticated using (true);
drop policy if exists weights_read on public.weights_versions;
create policy weights_read on public.weights_versions for select to authenticated using (true);

drop policy if exists matches_select on public.matches;
create policy matches_select on public.matches for select to authenticated using (public.owns(user_id));
drop policy if exists matches_update on public.matches;
create policy matches_update on public.matches for update to authenticated using (public.owns(user_id)) with check (public.owns(user_id));

drop policy if exists saved_searches_own on public.saved_searches;
create policy saved_searches_own on public.saved_searches for all to authenticated using (public.owns(user_id)) with check (public.owns(user_id));

grant select on public.opportunities, public.opportunity_sources, public.guides, public.fx_rates to anon, authenticated;
grant select on public.sources, public.ingestion_runs, public.platform_notes, public.weights_versions to authenticated;
grant insert, update, delete on public.opportunities, public.sources, public.platform_notes, public.guides to authenticated;
grant select, update on public.matches to authenticated;
grant select, insert, update, delete on public.saved_searches to authenticated;
