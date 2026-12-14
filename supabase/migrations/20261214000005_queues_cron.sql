-- CareerPilot 0005: Supabase Queues (pgmq) + pg_cron + pg_net schedules.
-- Each Edge Function run processes a small batch. Settings needed once per project (see README):
--   select vault.create_secret('<project url>', 'project_url');
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pgmq') then
    create extension if not exists pgmq;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
end $$;

-- Queues: ingest (normalize/extract one raw listing), match (score one user or one listing),
-- notify (fan-out notifications), submit (approved submissions), parse (resume parsing).
do $$
declare q text;
begin
  if exists (select 1 from pg_namespace where nspname = 'pgmq') then
    foreach q in array array['ingest', 'match', 'notify', 'submit', 'parse'] loop
      if not exists (select 1 from pgmq.list_queues() where queue_name = q) then
        perform pgmq.create(q);
      end if;
    end loop;
  end if;
end $$;

/** Enqueue from SQL or from Edge Functions (service role). */
-- plpgsql (not sql) so the migration also loads where pgmq is absent (local tests); calls fail clearly at runtime.
create or replace function public.enqueue(p_queue text, p_message jsonb, p_delay int default 0) returns bigint
language plpgsql security definer set search_path = public, pgmq as $$
begin
  return pgmq.send(p_queue, p_message, p_delay);
end $$;
revoke execute on function public.enqueue(text, jsonb, int) from public, anon, authenticated;

create or replace function public.dequeue(p_queue text, p_vt int default 60, p_qty int default 10)
returns table (msg_id bigint, read_ct int, message jsonb)
language plpgsql security definer set search_path = public, pgmq as $$
begin
  return query select r.msg_id, r.read_ct, r.message from pgmq.read(p_queue, p_vt, p_qty) r;
end $$;
revoke execute on function public.dequeue(text, int, int) from public, anon, authenticated;

create or replace function public.ack(p_queue text, p_msg_id bigint) returns boolean
language plpgsql security definer set search_path = public, pgmq as $$
begin
  return pgmq.archive(p_queue, p_msg_id);
end $$;
revoke execute on function public.ack(text, bigint) from public, anon, authenticated;

create or replace function public.queue_depths() returns jsonb
language plpgsql security definer set search_path = public, pgmq as $$
begin
  return (select coalesce(jsonb_object_agg(queue_name, queue_length), '{}'::jsonb) from pgmq.metrics_all());
end $$;
revoke execute on function public.queue_depths() from public, anon, authenticated;

-- Profile or preference changes re-score that user (debounced by the worker via message key).
create or replace function public.enqueue_user_rematch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pg_namespace where nspname = 'pgmq') then
    perform pgmq.send('match', jsonb_build_object('kind', 'user', 'user_id', new.user_id), 30);
  end if;
  return new;
end $$;
drop trigger if exists preferences_rematch on public.preferences;
create trigger preferences_rematch after update on public.preferences for each row execute function public.enqueue_user_rematch();
drop trigger if exists profiles_rematch on public.profiles;
create trigger profiles_rematch after update of embedding_updated_at on public.profiles for each row
  when (old.embedding_updated_at is distinct from new.embedding_updated_at) execute function public.enqueue_user_rematch();

-- Call an Edge Function from pg_cron (URL and secret from Vault).
create or replace function public.call_function(p_name text, p_body jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public, vault, extensions as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  if base is null or secret is null then
    raise notice 'call_function: project_url / cron_secret not set in Vault, skipping %', p_name;
    return;
  end if;
  perform net.http_post(
    url := base || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', secret),
    body := p_body,
    timeout_milliseconds := 5000
  );
end $$;
revoke execute on function public.call_function(text, jsonb) from public, anon, authenticated;

/** (Re)create one staggered daily cron job per enabled source. Called after source changes. */
create or replace function public.schedule_sources() returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int := 0;
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then return 0; end if;
  perform cron.unschedule(jobname) from cron.job where jobname like 'ingest:%';
  for s in select id, key, schedule_minute, schedule_hour from public.sources where enabled and connector <> 'manual' loop
    perform cron.schedule('ingest:' || s.key, format('%s %s * * *', s.schedule_minute, s.schedule_hour),
      format($c$select public.call_function('ingest-source', jsonb_build_object('source_id', %L))$c$, s.id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.schedule_sources() from public, anon, authenticated;

create or replace function public.sources_reschedule() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.schedule_sources();
  return null;
end $$;
drop trigger if exists sources_reschedule on public.sources;
create trigger sources_reschedule after insert or delete or update of enabled, schedule_minute, schedule_hour on public.sources
  for each statement execute function public.sources_reschedule();

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('process-queue', '* * * * *', $c$select public.call_function('process-queue')$c$);
    perform cron.schedule('verify-listings', '30 4 * * *', $c$select public.call_function('verify-listings')$c$);
    perform cron.schedule('send-notifications', '5 * * * *', $c$select public.call_function('send-notifications')$c$);
    perform cron.schedule('sweep-deadlines', '15 * * * *', $c$select public.sweep_deadlines()$c$);
    perform cron.schedule('cleanup', '0 3 * * *', $c$
      delete from public.login_codes where expires_at < now() - interval '1 day';
      delete from public.oauth_states where expires_at < now();
      delete from public.verified_sessions where verified_at < now() - interval '30 days';
    $c$);
    perform public.schedule_sources();
  end if;
end $$;
