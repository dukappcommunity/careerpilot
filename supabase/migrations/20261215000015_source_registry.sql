-- Production had no job or scholarship sources, so nothing was ever fetched and no listings appeared.
-- The registry previously lived only in seed.sql, which `db push` does not apply.
-- Every source is added DISABLED: an admin records the terms review (URL + date) and enables it in Admin → Sources,
-- which schedules its daily fetch automatically (sources_reschedule trigger). Existing rows are never changed or removed.
insert into public.sources (key, connector, name, type, access_method, config, tos_url, tos_notes, republish_allowed, attribution, rate_limit_per_min, schedule_minute, schedule_hour)
values
  ('greenhouse:gitlab', 'greenhouse', 'GitLab (Greenhouse board)', 'job', 'official_api', '{"board": "gitlab"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET). Candidate POST needs the employer''s API key: link-out only unless the employer authorizes us.', false, null, 30, 0, 2),
  ('greenhouse:automattic', 'greenhouse', 'Automattic (Greenhouse board)', 'job', 'official_api', '{"board": "automatticcareers"}',
   'https://developers.greenhouse.io/job-board.html', 'Public Job Board API (GET).', false, null, 30, 5, 2),
  ('lever:leverdemo', 'lever', 'Lever demo board (replace with a real employer site)', 'job', 'official_api', '{"site": "leverdemo", "company": "Lever Demo"}',
   'https://github.com/lever/postings-api', 'Public Postings API (GET). Apply POST requires the employer''s API key.', false, null, 30, 10, 2),
  ('remotive', 'remotive', 'Remotive', 'job', 'official_api', '{"limit": 300}',
   'https://remotive.com/api-documentation', 'Public API (legal notice in every response): link back to the Remotive URL and name Remotive as the source; max 4 calls a day; do not pass the jobs on to third parties incl. Google Jobs (so no JobPosting markup); never gate the listing behind a sign-up.', false,
   'Listing via Remotive (remotive.com)', 2, 20, 2),
  ('curation:scholarships', 'manual', 'Scholarship curation (admin)', 'scholarship', 'manual_curation', '{}',
   null, 'Staff add official programme URLs; an admin approves every listing before it is published.', false, null, 10, 0, 3)
on conflict (key) do nothing;

-- Remotive's terms forbid passing its jobs to Google Jobs: no JobPosting markup for its listings.
update public.sources set allow_structured_data = false where connector = 'remotive' and allow_structured_data;
