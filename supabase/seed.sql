-- Local development seed (runs on `supabase db reset` only, never in production).
-- Sources are seeded DISABLED: an admin records the terms review (tos_reviewed_at) before enabling each one.
-- Demo listings use invented organisations and are clearly marked as demo data.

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
update public.sources set allow_structured_data = false where connector = 'remotive';

insert into public.weights_versions (version, kind, weights) values
  (1, 'job', '{"skills": 30, "semantic": 20, "experience": 15, "education": 15, "preferences": 10, "freshness": 5, "interests": 5}'),
  (1, 'scholarship', '{"skills": 10, "semantic": 20, "experience": 10, "education": 30, "preferences": 15, "freshness": 10, "interests": 5}')
on conflict do nothing;

insert into public.platform_notes (platform, url_pattern, steps, gotchas, minutes_to_complete, last_verified) values
  ('Workday', 'myworkdayjobs\.com', '["Create a candidate account for this employer (each Workday site has its own account)", "Choose \"Apply manually\" or upload your resume to autofill", "Check every autofilled date and job title before continuing", "Answer the screening and voluntary disclosure questions yourself", "Review and submit"]',
   'Autofill often scrambles dates and merges jobs. Sessions time out after about 20 minutes of inactivity.', 25, null),
  ('Taleo', 'taleo\.net', '["Create an account or sign in", "Upload your resume or fill the profile", "Complete the questionnaire", "Submit"]',
   'Older interface; use the Save button on every page.', 30, null),
  ('Greenhouse', 'greenhouse\.io', '["Open the application link", "Upload your resume and cover letter", "Paste the prepared answers", "Submit"]',
   'No account needed. Custom questions differ per employer.', 10, null),
  ('Lever', 'lever\.co', '["Open the application link", "Upload your resume", "Fill name, email, phone and links", "Paste prepared answers", "Submit"]',
   'No account needed.', 8, null)
on conflict (platform) do nothing;

insert into public.fx_rates (currency, usd_rate, as_of) values
  ('USD', 1, '2026-12-01'), ('EUR', 0.92, '2026-12-01'), ('GBP', 0.79, '2026-12-01'), ('RWF', 1420, '2026-12-01'),
  ('KES', 129, '2026-12-01'), ('NGN', 1550, '2026-12-01'), ('CAD', 1.38, '2026-12-01'), ('AUD', 1.52, '2026-12-01'),
  ('INR', 85, '2026-12-01'), ('ZAR', 18.2, '2026-12-01'), ('JPY', 150, '2026-12-01'), ('KRW', 1380, '2026-12-01')
on conflict (currency) do nothing;

insert into public.guides (slug, title, description, answer, body_md, sources, published) values
  ('how-careerpilot-verifies-listings', 'How CareerPilot finds and verifies listings',
   'Where our job and scholarship listings come from, how often we re-check them, and how we flag scams.',
   'CareerPilot collects listings only from official APIs, public feeds and programme websites that allow it. Every open listing is re-checked daily; expired or broken listings are closed within 24 hours, and anything that asks applicants for fees or bank details is hidden.',
   E'## Where listings come from\n\nWe use official job-board APIs (for example Greenhouse and Lever), public feeds such as Remotive, and official scholarship programme pages added by our editors.\n\n## How we verify\n\n- Every open listing is re-checked daily.\n- Application links are tested.\n- Scholarship details are approved by an editor before publication.\n\n## Scam signals we block\n\nFees to apply, requests for bank details, and application domains that do not match the organisation.',
   '[]', true)
on conflict (slug) do nothing;

-- Demo listings (invented organisations).
insert into public.opportunities (type, slug, external_id, title, organization, category, source_id, application_url, summary, requirements,
  posted_at, deadline, status, remote_type, allowed_timezones, employment_type, seniority, min_years_experience, salary_min, salary_max, salary_currency, salary_period,
  skills, preferred_skills, locations, last_verified, apply_routes, apply_email)
select 'job', v.slug, v.url, v.title, v.org, v.category, (select id from public.sources where key = 'curation:scholarships'),
  v.url, v.summary, v.reqs::jsonb, now() - (v.age || ' days')::interval, now() + (v.due || ' days')::interval, 'open',
  'fully_remote', v.tz, 'full_time', v.seniority, v.years, v.smin, v.smax, 'USD', 'year', v.skills, v.pref, '{Remote}', now(), v.routes, v.email
from (values
  ('demo-senior-data-analyst-northwind-remote-a1b2c', 'Senior Data Analyst', 'Northwind Demo Co', 'data', 'https://example.com/jobs/1',
   'Demo listing. Northwind is hiring a remote senior data analyst to own reporting on SQL and Python. Pays 60,000–80,000 USD a year.',
   '["4+ years in analytics", "SQL", "Python"]', 2, 25, '{UTC+0,UTC+1,UTC+2,UTC+3}'::text[], 'senior', 4, 60000, 80000, '{sql,python,tableau}'::text[], '{dbt}'::text[], '{link}'::text[], null),
  ('demo-frontend-engineer-react-contoso-remote-d3e4f', 'Frontend Engineer (React)', 'Contoso Demo Ltd', 'it-software', 'https://example.com/jobs/2',
   'Demo listing. Contoso needs a React engineer for its customer dashboard. Remote within UTC−1 to UTC+4. Applications by email.',
   '["3+ years React", "JavaScript", "CSS"]', 1, 14, '{UTC+0,UTC+1,UTC+2,UTC+3,UTC+4}'::text[], 'mid', 3, 45000, 65000, '{react,javascript,css}'::text[], '{typescript}'::text[], '{email}'::text[], 'jobs@example.com'),
  ('demo-product-designer-fabrikam-remote-g5h6i', 'Product Designer', 'Fabrikam Demo', 'design', 'https://example.com/jobs/3',
   'Demo listing. Fabrikam is hiring a product designer to work on mobile apps. Fully remote.',
   '["Figma", "Portfolio"]', 5, 30, '{}'::text[], 'mid', 2, 40000, 55000, '{figma,ux research}'::text[], '{prototyping}'::text[], '{link}'::text[], null)
) as v(slug, title, org, category, url, summary, reqs, age, due, tz, seniority, years, smin, smax, skills, pref, routes, email)
on conflict (slug) do nothing;

insert into public.opportunities (type, slug, external_id, title, organization, category, source_id, application_url, summary, posted_at, deadline, status,
  degree_levels, fields_of_study, host_country, host_institution, funding_type, coverage, eligibility, required_documents, number_of_awards, last_verified, apply_routes)
select 'scholarship', v.slug, v.url, v.title, v.org, 'scholarships', (select id from public.sources where key = 'curation:scholarships'),
  v.url, v.summary, now() - interval '3 days', now() + (v.due || ' days')::interval, 'open',
  v.levels, v.fields, v.country, v.inst, v.funding, v.coverage::jsonb, v.elig::jsonb, v.docs, v.awards, now(), '{link}'
from (values
  ('demo-masters-scholarship-data-science-example-university-j7k8l', 'Fully Funded MSc Data Science Scholarship', 'Example University (demo)',
   'https://example.com/scholarships/1', 'Demo listing. A fully funded one-year MSc in Data Science for applicants from African countries. Covers tuition, a monthly stipend and travel.',
   60, '{masters}'::text[], '{data science,computer science,statistics}'::text[], 'GB', 'Example University', 'full',
   '{"tuition": true, "stipend": {"amount": 1400, "currency": "GBP", "period": "month"}, "travel": true, "insurance": true}',
   '{"citizenships": ["RW","KE","NG","UG","TZ","GH"], "min_gpa": 3.0, "language_tests": {"ielts": 6.5}}',
   '{transcript,recommendation,cv,motivation_letter}'::text[], 20),
  ('demo-phd-fellowship-public-health-sample-institute-m9n0p', 'PhD Fellowship in Public Health', 'Sample Institute (demo)',
   'https://example.com/scholarships/2', 'Demo listing. Partially funded PhD fellowship in public health, open worldwide.',
   90, '{phd}'::text[], '{public health,epidemiology}'::text[], 'DE', 'Sample Institute', 'partial',
   '{"tuition": true, "stipend": {"amount": 1200, "currency": "EUR", "period": "month"}}',
   '{"min_age": null, "max_age": 35, "work_experience_years": 2}',
   '{transcript,research_proposal,recommendation}'::text[], 5)
) as v(slug, title, org, url, summary, due, levels, fields, country, inst, funding, coverage, elig, docs, awards)
on conflict (slug) do nothing;
