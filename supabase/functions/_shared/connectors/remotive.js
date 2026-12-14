// Remotive public API: https://remotive.com/api-documentation
// Terms: link back to the Remotive URL and credit Remotive as the source; call it at most a few times a day.
// Applying happens on Remotive / the employer site: link-out only.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, salaryFrom, skillsFrom, timezonesFrom } from './common.js';

export const meta = { id: 'remotive', type: 'job', accessMethod: 'official_api', docs: 'https://remotive.com/api-documentation' };

const CATEGORY = {
  'software-dev': 'it-software', 'software development': 'it-software', devops: 'it-software', 'devops / sysadmin': 'it-software', qa: 'it-software',
  data: 'data', 'data analysis': 'data', design: 'design', marketing: 'marketing', sales: 'sales', 'customer-support': 'support',
  'customer service': 'support', 'finance / legal': 'finance', 'finance-legal': 'finance', writing: 'media', 'hr': 'business',
  'product': 'business', 'project-management': 'business', 'all-others': 'other', 'business': 'business', 'teaching': 'education', 'medical': 'health',
};

export async function fetch(ctx) {
  const limit = Math.min(Number(ctx.source.config?.limit ?? 300), 500);
  const category = ctx.source.config?.category ? `&category=${encodeURIComponent(ctx.source.config.category)}` : '';
  const res = await getJson(ctx, `https://remotive.com/api/remote-jobs?limit=${limit}${category}`, { etag: ctx.source.etag });
  if (res.notModified) return { items: [], notModified: true };
  const jobs = res.data?.jobs ?? [];
  return { items: jobs, allIds: jobs.map((j) => String(j.id)), etag: res.etag };
}

export function normalize(raw) {
  const description = htmlToMarkdown(raw.description ?? '');
  const where = raw.candidate_required_location ?? '';
  const salary = salaryFrom(raw.salary);
  const remote = /worldwide|anywhere/i.test(where) || !where ? 'fully_remote' : remoteTypeFrom('remote', where);
  return {
    type: 'job',
    external_id: String(raw.id),
    title: raw.title?.trim(),
    organization: raw.company_name?.trim(),
    organization_domain: null,
    logo_url: raw.company_logo || null,
    source_url: raw.url,
    application_url: raw.url, // Remotive's page carries the apply button; attribution requires linking back.
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.publication_date),
    deadline: null,
    locations: where ? [where] : ['Worldwide'],
    remote_type: remote === 'onsite' ? 'remote_regions' : remote,
    employment_type: employmentTypeFrom(raw.job_type),
    category: CATEGORY[String(raw.category ?? '').toLowerCase()] ?? categoryFrom(raw.title, raw.category),
    skills: skillsFrom(raw.title, (raw.tags ?? []).join(', '), description),
    salary_min: salary.min,
    salary_max: salary.max,
    salary_currency: salary.currency,
    salary_period: salary.min ? salary.period : null,
    allowed_timezones: timezonesFrom(where),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
