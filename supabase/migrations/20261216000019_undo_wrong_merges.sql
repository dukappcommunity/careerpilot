-- Repair: the near-duplicate check merged different jobs from the same board (shared "About us" text looked alike),
-- so ~125 postings were attached to another listing instead of getting their own. Fixed in code (a source never
-- duplicates itself; text similarity also needs matching titles). Here: detach those wrong links and make each
-- affected source fetch its whole board on its next run, so the postings come back as their own listings.
-- No listing, application or user data is deleted: only the wrong source links.
with wrong as (
  select os.opportunity_id, os.source_id, os.external_id
  from public.opportunity_sources os
  join public.opportunities o on o.id = os.opportunity_id
  where os.source_id = o.source_id and o.external_id is not null and os.external_id <> o.external_id
), fixed as (
  delete from public.opportunity_sources os using wrong w
  where os.opportunity_id = w.opportunity_id and os.source_id = w.source_id and os.external_id = w.external_id
  returning os.source_id
)
update public.sources set last_run_at = null, etag = null, last_modified = null
where id in (select distinct source_id from fixed);
