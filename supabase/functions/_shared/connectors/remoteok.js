// Remote OK public API (GET, no key): https://remoteok.com/api
// Terms (returned in the API's first element): link back to the Remote OK URL with a followed link (no nofollow)
// and name Remote OK as the source; do not use the Remote OK logo. So the source and apply link is Remote OK's page.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom, timezonesFrom } from './common.js';

export const meta = { id: 'remoteok', type: 'job', accessMethod: 'official_api', docs: 'https://remoteok.com/api' };

export async function fetch(ctx) {
  const res = await getJson(ctx, 'https://remoteok.com/api', { etag: ctx.source.etag });
  if (res.notModified) return { items: [], notModified: true };
  const jobs = (Array.isArray(res.data) ? res.data : []).filter((j) => j && j.id && j.position);
  return { items: jobs, allIds: jobs.map((j) => String(j.id)), etag: res.etag };
}

export function normalize(raw) {
  const description = htmlToMarkdown(raw.description ?? '');
  const where = String(raw.location ?? '').trim();
  const url = raw.url ?? `https://remoteok.com/remote-jobs/${raw.id}`;
  return {
    type: 'job',
    external_id: String(raw.id),
    title: String(raw.position).trim(),
    organization: String(raw.company ?? '').trim() || 'Company on Remote OK',
    organization_domain: null,
    logo_url: null, // their logos are hosted by Remote OK; the Remote OK logo itself must not be used
    source_url: url,
    application_url: url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.date ?? (raw.epoch ? raw.epoch * 1000 : null)),
    deadline: null,
    locations: where ? [where] : ['Worldwide'],
    remote_type: !where || /worldwide|anywhere/i.test(where) ? 'fully_remote' : remoteTypeFrom('remote', where),
    employment_type: null,
    category: categoryFrom(raw.position, (raw.tags ?? []).join(' ')),
    skills: skillsFrom(raw.position, (raw.tags ?? []).join(', '), description),
    salary_min: raw.salary_min > 0 ? raw.salary_min : null,
    salary_max: raw.salary_max > 0 ? raw.salary_max : null,
    salary_currency: raw.salary_min > 0 ? 'USD' : null,
    salary_period: raw.salary_min > 0 ? 'year' : null,
    allowed_timezones: timezonesFrom(where),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
