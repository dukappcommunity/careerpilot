-- CareerPilot 0003: applications, approvals, automation rules, email, notifications, audit log.

create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null,
  -- { types: ['job'], routes: ['api'|'email'], min_score: 85, sources: ['greenhouse','lever'], resume_document_id, categories: [] }
  scope jsonb not null,
  daily_cap int not null default 5 check (daily_cap between 1 and 20),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists automation_rules_user_idx on public.automation_rules (user_id);
drop trigger if exists automation_rules_updated on public.automation_rules;
create trigger automation_rules_updated before update on public.automation_rules for each row execute function public.set_updated_at();

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  match_id uuid references public.matches (id) on delete set null,
  route text not null default 'manual' check (route in ('api', 'email', 'manual')),
  status text not null default 'saved' check (status in (
    'discovered', 'saved', 'needs_information', 'ready_for_review', 'approved', 'submitted', 'acknowledged',
    'interview', 'offer', 'rejected', 'withdrawn', 'expired', 'needs_check', 'send_manually')),
  resume_document_id uuid references public.documents (id) on delete set null,
  -- Exactly what will be sent: { fields: [{key,label,value,state,limit}], files: [{document_id,name}], email: {to,subject,body}, cover_letter }
  payload jsonb not null default '{}'::jsonb,
  payload_hash text,
  missing_items jsonb not null default '[]'::jsonb,
  -- Guided application progress: { steps: {id: done}, documents: {...} }
  guided_progress jsonb not null default '{}'::jsonb,
  submitted_at timestamptz,
  confirmation text,
  confirmation_document_id uuid references public.documents (id) on delete set null,
  last_error text,
  attempts int not null default 0,
  remind_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, opportunity_id)   -- 1 application per listing
);
create index if not exists applications_user_status_idx on public.applications (user_id, status);
create index if not exists applications_opportunity_idx on public.applications (opportunity_id);
create index if not exists applications_match_idx on public.applications (match_id);
create index if not exists applications_resume_idx on public.applications (resume_document_id);
create index if not exists applications_confirmation_doc_idx on public.applications (confirmation_document_id);
create index if not exists applications_submitted_idx on public.applications (user_id, submitted_at);
drop trigger if exists applications_updated on public.applications;
create trigger applications_updated before update on public.applications for each row execute function public.set_updated_at();

/**
 * Users edit their applications freely (notes, payload drafts, manual statuses), but the statuses that
 * mean "the system sent this" are reserved for the service role. A manual application may be marked submitted.
 * Any edit to the payload invalidates its hash, so an earlier approval no longer matches.
 */
create or replace function public.applications_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' then
    if new.user_id is distinct from old.user_id or new.opportunity_id is distinct from old.opportunity_id then
      raise exception 'permission denied: cannot move an application';
    end if;
    if new.status is distinct from old.status and new.status in ('approved', 'needs_check')
       or (new.status is distinct from old.status and new.status = 'submitted' and new.route <> 'manual' and old.status <> 'send_manually') then
      raise exception 'permission denied: status % is set by the approval gate', new.status;
    end if;
    if new.payload_hash is distinct from old.payload_hash or new.attempts is distinct from old.attempts or new.last_error is distinct from old.last_error then
      raise exception 'permission denied: system fields are read-only';
    end if;
    if new.payload is distinct from old.payload then
      new.payload_hash = null;
      if new.status = 'approved' then new.status = 'ready_for_review'; end if;
    end if;
    if new.status = 'submitted' and old.status <> 'submitted' and new.submitted_at is null then
      new.submitted_at = now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists applications_guard on public.applications;
create trigger applications_guard before update on public.applications for each row execute function public.applications_guard();

create or replace function public.applications_insert_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and new.status not in ('discovered', 'saved', 'needs_information', 'ready_for_review') then
    -- Tracking an application the user already sent elsewhere is allowed for manual routes.
    if not (new.route = 'manual' and new.status in ('submitted', 'acknowledged', 'interview', 'offer', 'rejected', 'withdrawn')) then
      raise exception 'permission denied: status % is set by the approval gate', new.status;
    end if;
  end if;
  if current_user = 'authenticated' then
    new.payload_hash = null;
    new.attempts = 0;
    new.last_error = null;
  end if;
  return new;
end $$;
drop trigger if exists applications_insert_guard on public.applications;
create trigger applications_insert_guard before insert on public.applications for each row execute function public.applications_insert_guard();

-- Approval records are written only by Edge Functions (service role) after checking the caller.
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  rule_id uuid references public.automation_rules (id) on delete set null,
  payload_hash text not null,
  approved_at timestamptz not null default now(),
  ip text,
  user_agent text,
  used_at timestamptz                 -- set when a submission consumed this approval (one approval = one send)
);
create index if not exists approvals_application_idx on public.approvals (application_id);
create index if not exists approvals_user_idx on public.approvals (user_id);
create index if not exists approvals_rule_idx on public.approvals (rule_id);

create table if not exists public.application_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'contact', 'interview', 'follow_up')),
  body text not null,
  due_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists application_notes_app_idx on public.application_notes (application_id);
create index if not exists application_notes_user_idx on public.application_notes (user_id);

-- Recommendation letters per scholarship application.
create table if not exists public.recommendation_requests (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  referee_id uuid not null references public.referees (id) on delete cascade,
  requested_at date,
  status text not null default 'not_requested' check (status in ('not_requested', 'requested', 'received', 'submitted')),
  created_at timestamptz not null default now()
);
create index if not exists recommendation_requests_app_idx on public.recommendation_requests (application_id);
create index if not exists recommendation_requests_user_idx on public.recommendation_requests (user_id);
create index if not exists recommendation_requests_referee_idx on public.recommendation_requests (referee_id);

-- ----------------------------------------------------------------------------- email

create table if not exists public.email_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  provider text not null check (provider in ('gmail', 'outlook')),
  address text not null,
  scopes text[] not null default '{}',
  refresh_token_secret_id uuid,      -- Supabase Vault secret id; the token itself never sits in a normal column
  reply_tracking boolean not null default false,
  status text not null default 'connected' check (status in ('connected', 'revoked', 'error')),
  last_error text,
  created_at timestamptz not null default now(),
  unique (user_id, provider, address)
);
create index if not exists email_accounts_user_idx on public.email_accounts (user_id);

create table if not exists public.oauth_states (
  state text primary key,
  user_id uuid not null references public.users (id) on delete cascade,
  provider text not null,
  scopes text[] not null,
  code_verifier text not null,
  redirect_to text,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index if not exists oauth_states_user_idx on public.oauth_states (user_id);

create table if not exists public.email_messages (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  email_account_id uuid references public.email_accounts (id) on delete set null,
  provider_message_id text,
  thread_id text,
  direction text not null check (direction in ('outbound', 'inbound')),
  status text not null default 'draft' check (status in ('draft', 'sent', 'failed', 'received')),
  subject text,
  snippet text,
  classified_as text check (classified_as in ('acknowledgement', 'interview_request', 'rejection', 'information_request', 'other')),
  suggested_status text,
  created_at timestamptz not null default now()
);
create index if not exists email_messages_app_idx on public.email_messages (application_id);
create index if not exists email_messages_user_idx on public.email_messages (user_id);
create index if not exists email_messages_account_idx on public.email_messages (email_account_id);
create index if not exists email_messages_thread_idx on public.email_messages (thread_id);

-- ----------------------------------------------------------------------------- notifications & audit

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  type text not null check (type in ('new_matches', 'needs_information', 'awaiting_approval', 'deadline', 'submitted', 'failed',
                                     'reply', 'document_expiring', 'weekly_summary', 'system')),
  channel text not null default 'in_app' check (channel in ('in_app', 'email')),
  title text not null,
  body text,
  link text,
  payload jsonb not null default '{}'::jsonb,
  dedupe_key text,
  scheduled_for timestamptz not null default now(),
  sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, channel, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_pending_idx on public.notifications (scheduled_for) where sent_at is null;

-- Append-only: who did what, when, what was sent and to where.
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.users (id) on delete set null,
  actor text not null check (actor in ('user', 'system', 'admin')),
  action text not null,
  target text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_user_idx on public.audit_log (user_id, created_at desc);

create or replace function public.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  -- Account deletion nulls user_id (ON DELETE SET NULL); every other change is refused.
  if tg_op = 'UPDATE' and new.user_id is null and old.user_id is not null
     and new.action = old.action and new.details = old.details and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'audit_log is append-only';
end $$;
drop trigger if exists audit_log_append_only on public.audit_log;
create trigger audit_log_append_only before update or delete on public.audit_log for each row execute function public.audit_log_append_only();

/** Users log their own actions (e.g. manual "mark as submitted"); system entries come from Edge Functions. */
create or replace function public.log_action(p_action text, p_target text, p_details jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.session_ok() then raise exception 'permission denied'; end if;
  insert into public.audit_log (user_id, actor, action, target, details) values (auth.uid(), 'user', p_action, p_target, coalesce(p_details, '{}'::jsonb));
end $$;

-- ----------------------------------------------------------------------------- RLS

alter table public.automation_rules enable row level security;
alter table public.applications enable row level security;
alter table public.approvals enable row level security;
alter table public.application_notes enable row level security;
alter table public.recommendation_requests enable row level security;
alter table public.email_accounts enable row level security;
alter table public.oauth_states enable row level security;
alter table public.email_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;

do $$
declare t text;
begin
  foreach t in array array['automation_rules', 'applications', 'application_notes', 'recommendation_requests'] loop
    execute format('drop policy if exists %1$s_own on public.%1$s', t);
    execute format('create policy %1$s_own on public.%1$s for all to authenticated using (public.owns(user_id)) with check (public.owns(user_id))', t);
  end loop;
  foreach t in array array['approvals', 'email_accounts', 'email_messages', 'audit_log'] loop
    execute format('drop policy if exists %1$s_read on public.%1$s', t);
    execute format('create policy %1$s_read on public.%1$s for select to authenticated using (public.owns(user_id))', t);
  end loop;
end $$;

drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for select to authenticated using (public.owns(user_id));
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for update to authenticated using (public.owns(user_id)) with check (public.owns(user_id));

-- Users may toggle reply tracking off (turning it on needs a new OAuth consent, done in the Edge Function).
drop policy if exists email_accounts_update on public.email_accounts;
create policy email_accounts_update on public.email_accounts for update to authenticated using (public.owns(user_id)) with check (public.owns(user_id) and not reply_tracking);

grant select, insert, update, delete on public.automation_rules, public.applications, public.application_notes, public.recommendation_requests to authenticated;
grant select on public.approvals, public.email_accounts, public.email_messages, public.audit_log, public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant update (reply_tracking) on public.email_accounts to authenticated;
grant execute on function public.log_action(text, text, jsonb) to authenticated;
