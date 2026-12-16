// Workable public jobs widget API (GET, no key): https://help.workable.com/hc/en-us/articles/115012771647
// Workable throttles requests for accounts that do not exist, so only configure verified account names.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'workable', type: 'job', accessMethod: 'official_api', docs: 'https://help.workable.com/hc/en-us/articles/115012771647' };

export async function fetch(ctx) {
  const account = ctx.source.config?.account;
  if (!account || !/^[a-z0-9_-]+$/i.test(account)) throw new Error('workable: config.account missing or invalid');
  const res = await getJson(ctx, `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(account)}?details=true`, { retries: 1 });
  const jobs = res.data?.jobs ?? [];
  return { items: jobs.map((j) => ({ ...j, company: res.data?.name })), allIds: jobs.map((j) => String(j.shortcode)) };
}

export function normalize(raw, source) {
  const description = htmlToMarkdown(raw.description ?? '');
  const locations = (raw.locations?.length ? raw.locations : [raw]).map((l) => [l.city, l.region ?? l.state, l.country].filter(Boolean).join(', ')).filter(Boolean);
  return {
    type: 'job',
    external_id: String(raw.shortcode),
    title: raw.title?.trim(),
    organization: (raw.company ?? source.name.replace(/\s*\(.*\)$/, '')).trim(),
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: raw.url ?? raw.shortlink,
    application_url: raw.application_url ?? raw.url ?? raw.shortlink,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.published_on ?? raw.created_at),
    deadline: null,
    locations: [...new Set(locations)],
    remote_type: raw.telecommuting ? remoteTypeFrom('remote', ...locations) : remoteTypeFrom(...locations),
    employment_type: employmentTypeFrom(raw.employment_type),
    category: categoryFrom(raw.title, raw.department, raw.function),
    skills: skillsFrom(raw.title, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
