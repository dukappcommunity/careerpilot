-- Scheduled calls: accept project_url in Vault with or without a trailing slash or a copied "/rest/v1" suffix
-- (the Data API page shows https://<ref>.supabase.co/rest/v1). Calls then always reach /functions/v1/<name>.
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
  base := regexp_replace(btrim(base), '(/rest/v1)?/*$', '');
  perform net.http_post(
    url := base || '/functions/v1/' || p_name,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', btrim(secret)),
    body := p_body,
    timeout_milliseconds := 5000
  );
end $$;
revoke execute on function public.call_function(text, jsonb) from public, anon, authenticated;
