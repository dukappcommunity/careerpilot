-- CareerPilot 0010: account lockout after repeated failed sign-ins (Basai pattern).
-- Enable in Supabase → Authentication → Hooks → "Password verification attempt" → public.hook_password_verification_attempt
-- Breached-password checks: enable "Leaked password protection" in Authentication → Providers → Email.

alter table public.users add column if not exists locked_until timestamptz;

create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  user_id uuid,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_user_idx on public.login_attempts (user_id, created_at desc);
alter table public.login_attempts enable row level security;  -- no policies: service role / hook only

create or replace function public.hook_password_verification_attempt(event jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := (event ->> 'user_id')::uuid;
  ok boolean := coalesce((event ->> 'valid')::boolean, false);
  locked timestamptz;
  failures int;
begin
  select locked_until into locked from public.users where id = uid;
  if locked is not null and locked > now() then
    return jsonb_build_object('decision', 'reject', 'message', 'Too many failed sign-in attempts. Try again in 15 minutes.', 'should_logout_user', true);
  end if;
  insert into public.login_attempts (user_id, success) values (uid, ok);
  if ok then
    update public.users set locked_until = null where id = uid and locked_until is not null;
    return jsonb_build_object('decision', 'continue');
  end if;
  select count(*) into failures from public.login_attempts where user_id = uid and not success and created_at > now() - interval '15 minutes';
  if failures >= 5 then
    update public.users set locked_until = now() + interval '15 minutes' where id = uid;
    insert into public.notifications (user_id, type, channel, title, body, link, dedupe_key)
    values (uid, 'system', 'email', 'Sign-in paused for 15 minutes', 'We noticed 5 failed sign-in attempts. If this was not you, reset your password.', '/auth/reset', 'lockout:' || to_char(now(), 'YYYYMMDDHH24MI'))
    on conflict do nothing;
    return jsonb_build_object('decision', 'reject', 'message', 'Too many failed sign-in attempts. Try again in 15 minutes.', 'should_logout_user', true);
  end if;
  return jsonb_build_object('decision', 'continue');
end $$;
revoke execute on function public.hook_password_verification_attempt(jsonb) from authenticated, anon, public;
do $$ begin
  grant execute on function public.hook_password_verification_attempt(jsonb) to supabase_auth_admin;
  grant usage on schema public to supabase_auth_admin;
exception when undefined_object then null; end $$;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('login-attempts-cleanup', '23 4 * * *', $c$delete from public.login_attempts where created_at < now() - interval '30 days'$c$);
  end if;
end $$;
