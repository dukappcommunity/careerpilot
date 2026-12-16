-- More sources (jobs in Rwanda / East Africa / Africa, NGO and international-organization jobs, remote roles, and
-- official scholarship pages), Rwanda-first ordering, and more frequent fetching.
-- Every new source is added DISABLED and unreviewed: an admin records the terms review and switches it on in
-- Admin -> Sources. Existing rows and data are never changed or removed (except adding the new columns).

-- ----------------------------------------------------------------------------- region ordering
-- 3 = Rwanda, 2 = East Africa, 1 = elsewhere in Africa or open worldwide, 0 = other. Set by ingestion and review.
alter table public.opportunities add column if not exists region_rank smallint not null default 0;
create index if not exists opportunities_public_order_idx on public.opportunities (type, region_rank desc, posted_at desc nulls last)
  where status in ('open', 'closing_soon', 'unverified');

-- Remote OK's terms require a followed link back (no rel=nofollow) on the source link. Public: readable by guests.
alter table public.sources add column if not exists follow_links boolean not null default false;
grant select (follow_links) on public.sources to anon;

-- Appends two columns to the public view (same columns and filter as before, in the same order).
create or replace view public.public_opportunities with (security_invoker = true) as
select o.id, o.type, o.slug, o.title, o.organization, o.organization_domain, o.logo_url, o.category,
       o.source_url, o.application_url, o.summary, o.requirements,
       o.posted_at, o.deadline, o.deadline_tz, o.locations, o.eligible_countries, o.languages, o.last_verified,
       o.status, o.closed_at, o.remote_type, o.allowed_timezones, o.employment_type, o.seniority,
       o.salary_min, o.salary_max, o.salary_currency, o.salary_period, o.skills, o.visa_sponsorship,
       o.degree_levels, o.fields_of_study, o.host_country, o.host_institution, o.funding_type, o.coverage,
       o.eligibility, o.required_documents, o.number_of_awards, o.apply_routes, o.updated_at,
       s.name as source_name, s.attribution as source_attribution, coalesce(s.allow_structured_data, true) as allow_structured_data,
       o.region_rank,
       coalesce(s.follow_links, false) as source_follow_links
from public.opportunities o
left join public.sources s on s.id = o.source_id
where o.status in ('open', 'closing_soon', 'unverified') and (o.deadline is null or o.deadline > now());
grant select on public.public_opportunities to anon, authenticated;

-- ----------------------------------------------------------------------------- schedule: every N hours
alter table public.sources add column if not exists schedule_every_hours int not null default 24;
do $$ begin
  alter table public.sources add constraint sources_schedule_every_hours_check check (schedule_every_hours in (1, 2, 3, 4, 6, 8, 12, 24));
exception when duplicate_object then null; end $$;

create or replace function public.schedule_sources() returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int := 0;
begin
  if not exists (select 1 from pg_namespace where nspname = 'cron') then return 0; end if;
  perform cron.unschedule(jobname) from cron.job where jobname like 'ingest:%';
  for s in select id, key, schedule_minute, schedule_hour, schedule_every_hours from public.sources where enabled and connector <> 'manual' loop
    perform cron.schedule('ingest:' || s.key,
      format('%s %s * * *', s.schedule_minute, case when s.schedule_every_hours >= 24 then s.schedule_hour::text else '*/' || s.schedule_every_hours end),
      format($c$select public.call_function('ingest-source', jsonb_build_object('source_id', %L))$c$, s.id));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.schedule_sources() from public, anon, authenticated;

drop trigger if exists sources_reschedule on public.sources;
create trigger sources_reschedule after insert or delete or update of enabled, schedule_minute, schedule_hour, schedule_every_hours on public.sources
  for each statement execute function public.sources_reschedule();

-- The two existing employer boards: every 6 hours once enabled (Remotive stays daily: its terms allow few calls).
update public.sources set schedule_every_hours = 6 where key in ('greenhouse:gitlab', 'greenhouse:automattic') and schedule_every_hours = 24;

-- ----------------------------------------------------------------------------- new sources (all disabled)
insert into public.sources (key, connector, name, type, access_method, config, tos_url, tos_notes, republish_allowed, attribution, rate_limit_per_min, schedule_minute, schedule_hour, schedule_every_hours, allow_structured_data, follow_links)
values
  -- Employers' own public job boards (checked 16 Dec 2026: each board exists and lists open roles).
  ('greenhouse:alu', 'greenhouse', 'African Leadership University (Greenhouse board)', 'job', 'official_api', '{"board": "alu", "company": "African Leadership University", "domain": "alueducation.com"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 12, 0, 6, false, false),
  ('greenhouse:oneacrefund', 'greenhouse', 'One Acre Fund (Greenhouse board)', 'job', 'official_api', '{"board": "oneacrefund", "company": "One Acre Fund", "domain": "oneacrefund.org"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 14, 0, 6, false, false),
  ('greenhouse:givedirectly', 'greenhouse', 'GiveDirectly (Greenhouse board)', 'job', 'official_api', '{"board": "givedirectly", "company": "GiveDirectly", "domain": "givedirectly.org"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 16, 0, 6, false, false),
  ('greenhouse:educate', 'greenhouse', 'Educate! (Greenhouse board)', 'job', 'official_api', '{"board": "educate", "company": "Educate!", "domain": "experienceeducate.org"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 18, 0, 6, false, false),
  ('greenhouse:flyzipline', 'greenhouse', 'Zipline (Greenhouse board, Africa and remote roles)', 'job', 'official_api', '{"board": "flyzipline", "company": "Zipline", "domain": "flyzipline.com", "scope": "africa_or_remote"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only. Most roles are in the US: only Africa and remote roles are kept.', false, null, 30, 20, 0, 6, false, false),
  ('greenhouse:moniepoint', 'greenhouse', 'Moniepoint (Greenhouse board, Africa and remote roles)', 'job', 'official_api', '{"board": "moniepoint", "company": "Moniepoint", "scope": "africa_or_remote"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 22, 0, 6, false, false),
  ('greenhouse:jumia', 'greenhouse', 'Jumia (Greenhouse board, Africa and remote roles)', 'job', 'official_api', '{"board": "jumia", "company": "Jumia", "scope": "africa_or_remote"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Link-out only.', false, null, 30, 24, 0, 6, false, false),
  ('ashby:idinsight', 'ashby', 'IDinsight (Ashby board, Africa and remote roles)', 'job', 'official_api', '{"board": "idinsight", "company": "IDinsight", "domain": "idinsight.org", "scope": "africa_or_remote"}',
   'https://developers.ashbyhq.com/docs/public-job-posting-api', 'Public Job Posting API (GET, listed postings only). Link-out only.', false, null, 30, 26, 0, 6, false, false),
  ('workable:kuda', 'workable', 'Kuda (Workable)', 'job', 'official_api', '{"account": "kuda", "domain": "kuda.com"}',
   'https://help.workable.com/hc/en-us/articles/115012771647', 'Public jobs widget API (GET). Link-out only.', false, null, 10, 28, 0, 12, false, false),
  ('smartrecruiters:palmpay', 'smartrecruiters', 'PalmPay (SmartRecruiters)', 'job', 'official_api', '{"company_id": "PalmPay"}',
   'https://developers.smartrecruiters.com/docs/endpoints', 'Public Posting API (GET, PUBLIC postings). Link-out only.', false, null, 30, 30, 0, 12, false, false),
  -- NGO, UN and international-organization jobs in Rwanda and East Africa. Needs an appname approved by ReliefWeb.
  ('reliefweb:eastafrica', 'reliefweb', 'ReliefWeb (UN OCHA): jobs in Rwanda and East Africa', 'job', 'official_api', '{"countries": ["RWA", "KEN", "UGA", "TZA", "BDI", "COD", "ETH", "SSD", "SOM"], "limit": 200}',
   'https://reliefweb.int/terms-conditions', 'API v2 needs an approved appname on every request (request one at https://apidoc.reliefweb.int/ and add it as config.appname). Name ReliefWeb as the source and link to the ReliefWeb page.', false,
   'Listing via ReliefWeb (reliefweb.int), a service of UN OCHA', 10, 32, 0, 12, false, false),
  -- Remote job boards.
  ('remoteok', 'remoteok', 'Remote OK', 'job', 'official_api', '{}',
   'https://remoteok.com/legal', 'Public API. Terms (in the API response): link back to the Remote OK URL with a followed link (no nofollow) and name Remote OK as the source; do not use the Remote OK logo.', false,
   'Listing via Remote OK (remoteok.com)', 2, 34, 0, 12, false, true),
  ('arbeitnow', 'arbeitnow', 'Arbeitnow (remote roles only)', 'job', 'official_api', '{"pages": 3, "scope": "remote"}',
   'https://www.arbeitnow.com/blog/job-board-api', 'Free public API; do not abuse it and link back to Arbeitnow. Mostly Europe-based roles: only remote roles are kept.', false,
   'Listing via Arbeitnow (arbeitnow.com)', 5, 36, 0, 12, false, false),
  -- Official scholarship programme pages (checked 16 Dec 2026: each loads and robots.txt allows reading it).
  -- Facts are extracted from the official page; every new listing waits for an admin review (review_new).
  ('official:scholarships', 'official_pages', 'Official scholarship pages', 'scholarship', 'permitted_crawl', $json${
    "review_new": true,
    "pages": [
      {"url": "https://mastercardfdn.org/en/what-we-do/our-programs/mastercard-foundation-scholars-program/", "title": "Mastercard Foundation Scholars Program", "organization": "Mastercard Foundation"},
      {"url": "https://www.chevening.org/scholarships/", "title": "Chevening Scholarships (UK master's)", "organization": "UK Government (FCDO)"},
      {"url": "https://cscuk.fcdo.gov.uk/scholarships/commonwealth-masters-scholarships/", "title": "Commonwealth Master's Scholarships", "organization": "Commonwealth Scholarship Commission in the UK"},
      {"url": "https://cscuk.fcdo.gov.uk/scholarships/commonwealth-phd-scholarships-for-least-developed-countries-and-fragile-states/", "title": "Commonwealth PhD Scholarships (least developed countries and fragile states)", "organization": "Commonwealth Scholarship Commission in the UK"},
      {"url": "https://www.mext.go.jp/en/policy/education/highered/title02/detail02/sdetail02/1373897.htm", "title": "MEXT Japanese Government Scholarship", "organization": "Government of Japan (MEXT)"},
      {"url": "https://mandelarhodes.org/scholarship/", "title": "Mandela Rhodes Scholarship", "organization": "Mandela Rhodes Foundation"},
      {"url": "https://www.rhodeshouse.ox.ac.uk/scholarships/the-rhodes-scholarship/", "title": "Rhodes Scholarship (University of Oxford)", "organization": "Rhodes Trust"},
      {"url": "https://www.gatescambridge.org/apply/", "title": "Gates Cambridge Scholarship", "organization": "Gates Cambridge Trust"},
      {"url": "https://si.se/en/apply/scholarships/swedish-institute-scholarships-for-global-professionals/", "title": "Swedish Institute Scholarships for Global Professionals", "organization": "Swedish Institute"},
      {"url": "https://www.turkiyeburslari.gov.tr/", "title": "Türkiye Scholarships", "organization": "Government of Türkiye"},
      {"url": "https://stipendiumhungaricum.hu/", "title": "Stipendium Hungaricum Scholarship", "organization": "Tempus Public Foundation (Hungary)"},
      {"url": "https://www.akdn.org/our-agencies/aga-khan-foundation/international-scholarship-programme", "title": "Aga Khan Foundation International Scholarship Programme", "organization": "Aga Khan Foundation"},
      {"url": "https://foreign.fulbrightonline.org/", "title": "Fulbright Foreign Student Program", "organization": "U.S. Department of State (Fulbright)"}
    ]
  }$json$::jsonb,
   null, 'Each page is the programme''s official page. Record the review after checking the sites'' terms; pages are read once a day, only where robots.txt allows.', false,
   null, 10, 40, 1, 24, false, false)
on conflict (key) do nothing;
