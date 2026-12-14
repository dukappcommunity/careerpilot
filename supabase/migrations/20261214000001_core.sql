-- CareerPilot 0001: extensions, helpers, accounts and profile data.
-- Every table, index, RLS policy, function and trigger lives in a migration (never the dashboard).

create extension if not exists vector with schema extensions;

-- ----------------------------------------------------------------------------- helpers

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ----------------------------------------------------------------------------- users
-- One row per auth user. Created by trigger on auth.users; role can only be changed by the service role.
create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  auth_provider text not null default 'email',
  mfa_enabled boolean not null default false,
  two_step_enabled boolean not null default true,
  time_zone text not null default 'Africa/Kigali',
  locale text not null default 'en' check (locale in ('en', 'fr', 'rw')),
  currency text not null default 'USD',
  automation_level text not null default 'approve_each' check (automation_level in ('approve_each', 'rules')),
  automation_paused boolean not null default false,
  onboarding_step text not null default 'consent',
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
drop trigger if exists users_updated on public.users;
create trigger users_updated before update on public.users for each row execute function public.set_updated_at();

-- Sessions that passed the two-step email code (Basai-style login check, enforced in RLS).
create table if not exists public.verified_sessions (
  session_id uuid primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  verified_at timestamptz not null default now()
);
create index if not exists verified_sessions_user_idx on public.verified_sessions (user_id);

create table if not exists public.login_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  session_id uuid not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists login_codes_user_idx on public.login_codes (user_id);

/** True for admins with MFA (aal2). Admin screens and admin-only rows depend on it. */
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'admin' and u.deleted_at is null)
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

/**
 * The session may read and write the user's data: either MFA (aal2), a non-password login (OAuth),
 * two-step disabled for the user, or the session passed the emailed login code.
 */
create or replace function public.session_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (
      select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) a where a ->> 'method' = 'password'
    ) and jsonb_array_length(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) > 0
    or exists (select 1 from public.users u where u.id = auth.uid() and not u.two_step_enabled)
    or exists (
      select 1 from public.verified_sessions v
      where v.user_id = auth.uid() and v.session_id::text = auth.jwt() ->> 'session_id'
    )
  );
$$;

/** Row belongs to the caller and the session is fully signed in. */
create or replace function public.owns(row_user uuid) returns boolean
language sql stable as $$
  select row_user = auth.uid() and public.session_ok();
$$;

-- New auth user -> users row (+ preferences). Metadata never grants a role.
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.users (id, email, full_name, auth_provider)
  values (
    new.id, coalesce(new.email, ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.raw_app_meta_data ->> 'provider', 'email')
  )
  on conflict (id) do nothing;
  insert into public.preferences (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.profiles (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

-- ----------------------------------------------------------------------------- profile

create table if not exists public.profiles (
  user_id uuid primary key references public.users (id) on delete cascade,
  headline text,
  summary text,
  -- { contact, experience[], education[], skills[], languages[], certifications[], publications[], awards[], volunteer[], interests[] }
  data jsonb not null default '{}'::jsonb,
  -- Paths the parser was unsure about, e.g. ["experience.1.start_date"]
  uncertain jsonb not null default '[]'::jsonb,
  confirmed_sections text[] not null default '{}',
  years_experience numeric,
  embedding extensions.vector(512),
  embedding_updated_at timestamptz,
  updated_at timestamptz not null default now()
);
drop trigger if exists profiles_updated on public.profiles;
create trigger profiles_updated before update on public.profiles for each row execute function public.set_updated_at();

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null check (type in ('resume', 'cover_letter', 'transcript', 'certificate', 'recommendation', 'passport', 'language_test', 'other')),
  version_label text not null default 'Default',
  file_name text not null,
  storage_key text not null,
  mime text not null,
  size_bytes int not null check (size_bytes > 0 and size_bytes <= 10485760),
  checksum text,
  scan_status text not null default 'pending' check (scan_status in ('pending', 'clean', 'infected', 'error')),
  parse_status text not null default 'none' check (parse_status in ('none', 'queued', 'parsing', 'parsed', 'failed')),
  is_default boolean not null default false,
  default_for text[] not null default '{}', -- e.g. {job, scholarship}
  expires_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists documents_user_idx on public.documents (user_id);
create index if not exists documents_expires_idx on public.documents (expires_at) where expires_at is not null;
drop trigger if exists documents_updated on public.documents;
create trigger documents_updated before update on public.documents for each row execute function public.set_updated_at();

create table if not exists public.portfolio_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null default 'website' check (type in ('github', 'behance', 'dribbble', 'website', 'linkedin', 'google_scholar', 'orcid', 'other')),
  url text not null check (url ~* '^https?://'),
  status text not null default 'pending' check (status in ('pending', 'ok', 'broken')),
  verified_at timestamptz,
  enrichment jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists portfolio_links_user_idx on public.portfolio_links (user_id);

create table if not exists public.preferences (
  user_id uuid primary key references public.users (id) on delete cascade,
  wants_jobs boolean not null default true,
  wants_scholarships boolean not null default true,
  -- target_titles[], seniority[], employment_types[], remote_only, acceptable_timezones[], work_countries[],
  -- min_salary, salary_currency, salary_period, industries[], excluded_companies[], languages[], must_have[]
  job jsonb not null default '{}'::jsonb,
  -- degree_levels[], fields[], countries[], start_term, fully_funded_only, citizenships[], residence_country, birth_year, test_scores{}
  scholarship jsonb not null default '{}'::jsonb,
  -- Stored separately, only used for filtering: { authorized_countries[], needs_sponsorship }
  work_authorization jsonb not null default '{}'::jsonb,
  interests text[] not null default '{}',
  match_threshold int not null default 70 check (match_threshold between 0 and 100),
  -- { digest_hour, channels: { new_matches: {email, in_app}, ... }, quiet_hours: {start, end}, instant_90 }
  notifications jsonb not null default '{"digest_hour": 8, "instant_90": true, "quiet_hours": {"start": 22, "end": 7}}'::jsonb,
  personal_weights jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
drop trigger if exists preferences_updated on public.preferences;
create trigger preferences_updated before update on public.preferences for each row execute function public.set_updated_at();

create table if not exists public.answer_bank (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  question_key text not null,
  label text,
  answer text not null default '',
  document_id uuid references public.documents (id) on delete set null,
  is_sensitive boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, question_key)
);
create index if not exists answer_bank_user_idx on public.answer_bank (user_id);
create index if not exists answer_bank_document_idx on public.answer_bank (document_id);
drop trigger if exists answer_bank_updated on public.answer_bank;
create trigger answer_bank_updated before update on public.answer_bank for each row execute function public.set_updated_at();

-- Sensitive keys can never be stored as reusable auto-fill answers.
create or replace function public.answer_bank_guard() returns trigger
language plpgsql as $$
begin
  if new.question_key in ('gender', 'ethnicity', 'race', 'disability', 'veteran_status', 'criminal_record', 'visa_status', 'sexual_orientation', 'religion') then
    new.is_sensitive = true;
  end if;
  return new;
end $$;
drop trigger if exists answer_bank_sensitive on public.answer_bank;
create trigger answer_bank_sensitive before insert or update on public.answer_bank for each row execute function public.answer_bank_guard();

-- Explicit consent per processing purpose (GDPR / Rwanda Law 058/2021).
create table if not exists public.consents (
  user_id uuid not null references public.users (id) on delete cascade,
  purpose text not null check (purpose in ('matching', 'ai_drafting', 'email_access', 'employer_sharing', 'reply_tracking')),
  granted boolean not null,
  policy_version text not null default '2026-12-14',
  updated_at timestamptz not null default now(),
  primary key (user_id, purpose)
);

-- Referees for scholarship recommendation letters.
create table if not exists public.referees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null,
  email text not null,
  relationship text,
  created_at timestamptz not null default now()
);
create index if not exists referees_user_idx on public.referees (user_id);

-- Admin access to a user's documents requires a time-limited grant from that user.
create table if not exists public.support_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  reason text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists support_grants_user_idx on public.support_grants (user_id);

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'on_auth_user_created') then
    create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_auth_user();
  end if;
end $$;

-- ----------------------------------------------------------------------------- RLS

alter table public.users enable row level security;
alter table public.verified_sessions enable row level security;
alter table public.login_codes enable row level security;
alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.portfolio_links enable row level security;
alter table public.preferences enable row level security;
alter table public.answer_bank enable row level security;
alter table public.consents enable row level security;
alter table public.referees enable row level security;
alter table public.support_grants enable row level security;

-- users: read own row with any session (needed to show the two-step screen), update a safe subset.
drop policy if exists users_select on public.users;
create policy users_select on public.users for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists users_update on public.users;
create policy users_update on public.users for update to authenticated using (public.owns(id)) with check (public.owns(id));
revoke update on public.users from authenticated;
grant update (full_name, time_zone, locale, currency, automation_level, automation_paused, onboarding_step, last_seen_at, two_step_enabled)
  on public.users to authenticated;

-- verified_sessions / login_codes: service role only (no policies).

do $$
declare t text;
begin
  foreach t in array array['profiles', 'documents', 'portfolio_links', 'preferences', 'answer_bank', 'consents', 'referees'] loop
    execute format('drop policy if exists %1$s_own on public.%1$s', t);
    execute format('create policy %1$s_own on public.%1$s for all to authenticated using (public.owns(user_id)) with check (public.owns(user_id))', t);
  end loop;
end $$;

drop policy if exists support_grants_own on public.support_grants;
create policy support_grants_own on public.support_grants for all to authenticated
  using (public.owns(user_id) or public.is_admin()) with check (public.owns(user_id));

grant select, insert, update, delete on public.profiles, public.documents, public.portfolio_links, public.preferences,
  public.answer_bank, public.consents, public.referees, public.support_grants to authenticated;
grant select on public.users to authenticated;
