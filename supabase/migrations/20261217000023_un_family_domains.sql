-- UN Careers lists every UN entity's jobs under un.org; the International Trade Centre receives applications at
-- intracen.org, and its posting quotes ITC's warning that it never asks for bank details. Both flags were false
-- (checked against the live posting on 2026-12-17); the scam check now treats UN-system domains as one organization.
update public.opportunities o set flags = '{}', status = 'open', last_verified = now()
from public.sources s
where s.id = o.source_id and s.key = 'un_careers' and o.status = 'flagged'
  and o.flags <@ '{bank_details,domain_mismatch}'::text[] and o.apply_email like '%@intracen.org';
