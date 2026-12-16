-- Vacancies straight from official recruitment portals of the UN and international organizations, and job pages
-- in Rwanda that publish JobPosting data. Each was checked on 16 Dec 2026 (public endpoint answers, robots.txt allows).
-- All DISABLED and unreviewed: an admin records the terms review (terms URL + date) and switches each on.
-- More portals can be added from Admin -> Sources -> Add a career portal.
insert into public.sources (key, connector, name, type, access_method, config, tos_url, tos_notes, republish_allowed, attribution, rate_limit_per_min, schedule_minute, schedule_hour, schedule_every_hours, allow_structured_data, follow_links)
values
  ('un_careers', 'un_careers', 'UN Careers (UN Secretariat, ECA, UNEP, UN-Habitat, missions): Africa and home-based roles', 'job', 'official_api',
   '{"scope": "africa_or_remote", "max": 1000}', null,
   'Public job list used by careers.un.org (about 400 openings). Only openings in Africa or home-based are kept. Applications happen on careers.un.org.', false, 'Source: UN Careers (careers.un.org)', 10, 3, 1, 12, false, false),
  ('oracle_hcm:undp', 'oracle_hcm', 'UNDP (official recruitment portal): Africa and home-based roles', 'job', 'official_api',
   '{"host": "estm.fa.em2.oraclecloud.com", "site": "CX_1", "company": "UNDP", "domain": "undp.org", "scope": "africa_or_remote", "max_details": 25}', null,
   'Public job list used by UNDP''s Oracle Recruiting career site. Link-out only.', false, null, 10, 7, 1, 12, false, false),
  ('oracle_hcm:unfpa', 'oracle_hcm', 'UNFPA (official recruitment portal): Africa and home-based roles', 'job', 'official_api',
   '{"host": "estm.fa.em2.oraclecloud.com", "site": "CX_2003", "company": "UNFPA", "domain": "unfpa.org", "scope": "africa_or_remote", "max_details": 25}', null,
   'Public job list used by UNFPA''s Oracle Recruiting career site. Link-out only.', false, null, 10, 11, 1, 12, false, false),
  ('oracle_hcm:unwomen', 'oracle_hcm', 'UN Women (official recruitment portal): Africa and home-based roles', 'job', 'official_api',
   '{"host": "estm.fa.em2.oraclecloud.com", "site": "CX_1001", "company": "UN Women", "domain": "unwomen.org", "scope": "africa_or_remote", "max_details": 25}', null,
   'Public job list used by UN Women''s Oracle Recruiting career site. Link-out only.', false, null, 10, 15, 1, 12, false, false),
  ('oracle_hcm:nrc', 'oracle_hcm', 'Norwegian Refugee Council (official recruitment portal): Africa and remote roles', 'job', 'official_api',
   '{"host": "ekum.fa.em2.oraclecloud.com", "site": "CX_2019", "company": "Norwegian Refugee Council", "domain": "nrc.no", "scope": "africa_or_remote", "max_details": 25}', null,
   'Public job list used by NRC''s Oracle Recruiting career site. Link-out only.', false, null, 10, 19, 1, 12, false, false),
  ('jsonld:kigalistore', 'jsonld_sitemap', 'KigaliStore (jobs and internships in Rwanda)', 'job', 'permitted_crawl',
   '{"sitemap": "https://kigalistore.com/sitemap-opportunities.xml", "include": ["/jobs/", "/internship/"], "days": 21, "max_new": 40, "via": "KigaliStore"}', null,
   'robots.txt allows all; job pages publish schema.org JobPosting data (employer, location, closing date). No terms page found: confirm with KigaliStore before enabling. The employer is shown as the organization; the KigaliStore page is the source and apply link.', false,
   'Listing via KigaliStore (kigalistore.com)', 10, 23, 0, 6, false, false)
on conflict (key) do nothing;
