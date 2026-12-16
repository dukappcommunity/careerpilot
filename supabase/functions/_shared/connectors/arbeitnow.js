// Arbeitnow free Job Board API (GET, no key): https://www.arbeitnow.com/blog/job-board-api
// Mostly Europe-based roles; with config.scope 'remote' only remote roles are kept. Link back to Arbeitnow.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'arbeitnow', type: 'job', accessMethod: 'official_api', docs: 'https://www.arbeitnow.com/blog/job-board-api' };

export async function fetch(ctx) {
  const pages = Math.min(Number(ctx.source.config?.pages ?? 3), 5);
  const items = [];
  for (let page = 1; page <= pages; page++) {
    const res = await getJson(ctx, `https://www.arbeitnow.com/api/job-board-api?page=${page}`);
    items.push(...(res.data?.data ?? []));
    if (!res.data?.links?.next) break;
  }
  // Not a full listing (we read the newest pages only), so nothing is closed for being absent: no allIds.
  return { items };
}

export function normalize(raw) {
  const description = htmlToMarkdown(raw.description ?? '');
  const where = String(raw.location ?? '').trim();
  return {
    type: 'job',
    external_id: String(raw.slug),
    title: String(raw.title).trim(),
    organization: String(raw.company_name).trim(),
    organization_domain: null,
    logo_url: null,
    source_url: raw.url,
    application_url: raw.url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(typeof raw.created_at === 'number' ? raw.created_at * 1000 : raw.created_at),
    deadline: null,
    locations: where ? [where] : [],
    remote_type: raw.remote ? remoteTypeFrom('remote', where) : remoteTypeFrom(where),
    employment_type: employmentTypeFrom((raw.job_types ?? [])[0]),
    category: categoryFrom(raw.title, (raw.tags ?? []).join(' ')),
    skills: skillsFrom(raw.title, (raw.tags ?? []).join(', '), description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
