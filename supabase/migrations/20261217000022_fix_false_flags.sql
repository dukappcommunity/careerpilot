-- False scam flags found on 2026-12-17.
-- 1. Zipline's Greenhouse board applies on zipline.com; the source was registered with flyzipline.com, so every
--    Zipline job was flagged as a domain mismatch.
update public.sources set config = config || '{"domain": "zipline.com"}'::jsonb where key = 'greenhouse:flyzipline';

update public.opportunities o set flags = '{}', status = 'open', last_verified = now()
from public.sources s
where s.id = o.source_id and s.key = 'greenhouse:flyzipline' and o.status = 'flagged'
  and o.flags = '{domain_mismatch}' and o.application_url ~ '^https://(www\.)?zipline\.com/';

-- 2. Remote OK jobs from JumpCloud, Twilio and Salsify quote the employers' own scam warnings ("we will never ask
--    for bank details"); the scam check now ignores such warnings. Checked against the live postings.
update public.opportunities o set flags = '{}', status = 'open', last_verified = now()
from public.sources s
where s.id = o.source_id and s.key = 'remoteok' and o.status = 'flagged'
  and o.flags = '{bank_details}' and o.organization in ('JumpCloud', 'Twilio', 'Salsify');
