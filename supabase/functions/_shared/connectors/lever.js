// Lever Postings API (public GET): https://github.com/lever/postings-api
// Applying via POST needs the employer's API key: link-out unless the employer authorized us.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'lever', type: 'job', accessMethod: 'official_api', docs: 'https://github.com/lever/postings-api' };

const PERIOD = { 'per-hour-wage': 'hour', 'per-day-wage': 'day', 'per-week-salary': 'week', 'per-month-salary': 'month', 'per-year-salary': 'year', 'one-time': null };

export async function fetch(ctx, since) {
  const site = ctx.source.config?.site;
  if (!site || !/^[a-z0-9_-]+$/i.test(site)) throw new Error('lever: config.site missing or invalid');
  const host = ctx.source.config?.eu ? 'api.eu.lever.co' : 'api.lever.co';
  const res = await getJson(ctx, `https://${host}/v0/postings/${encodeURIComponent(site)}?mode=json`, {
    etag: ctx.source.etag,
    lastModified: ctx.source.last_modified,
  });
  if (res.notModified) return { items: [], notModified: true };
  const posts = Array.isArray(res.data) ? res.data : [];
  const sinceMs = since ? new Date(since).getTime() : 0;
  return {
    items: posts.filter((p) => !sinceMs || (p.createdAt ?? 0) >= sinceMs - 86400000 || p.updatedAt >= sinceMs),
    allIds: posts.map((p) => String(p.id)),
    etag: res.etag,
    lastModified: res.lastModified,
  };
}

/** Live details for one posting. Returns null when the posting is gone (404). */
export async function fetchOne(ctx, externalId) {
  const site = ctx.source.config?.site;
  if (!site || !/^[a-z0-9_-]+$/i.test(site) || !/^[a-f0-9-]{8,64}$/i.test(String(externalId))) throw new Error('Invalid listing reference'); // unknown, not "gone"
  const host = ctx.source.config?.eu ? 'api.eu.lever.co' : 'api.lever.co';
  try {
    const res = await getJson(ctx, `https://${host}/v0/postings/${encodeURIComponent(site)}/${externalId}?mode=json`, { retries: 1 });
    return res.data ?? null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export function normalize(raw, source) {
  const lists = (raw.lists ?? []).map((l) => `### ${l.text}\n\n${htmlToMarkdown(l.content)}`).join('\n\n');
  const description = [htmlToMarkdown(raw.description ?? ''), lists, htmlToMarkdown(raw.additional ?? '')].filter(Boolean).join('\n\n');
  const cats = raw.categories ?? {};
  const locations = [...new Set([cats.location, ...(cats.allLocations ?? [])].filter(Boolean))];
  const workplace = raw.workplaceType; // 'remote' | 'hybrid' | 'onsite' | 'unspecified'
  const remote = workplace === 'remote' ? remoteTypeFrom('remote', ...locations) : workplace === 'hybrid' ? 'hybrid' : workplace === 'onsite' ? 'onsite' : remoteTypeFrom(...locations);
  const sal = raw.salaryRange ?? {};
  return {
    type: 'job',
    external_id: String(raw.id),
    title: raw.text?.trim(),
    organization: source.config?.company ?? source.name.replace(/\s*\(.*\)$/, ''),
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: raw.hostedUrl,
    application_url: raw.applyUrl ?? raw.hostedUrl,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.createdAt),
    deadline: null,
    locations,
    remote_type: remote === 'onsite' && workplace === 'remote' ? 'fully_remote' : remote,
    employment_type: employmentTypeFrom(cats.commitment),
    category: categoryFrom(raw.text, cats.team, cats.department),
    skills: skillsFrom(raw.text, raw.descriptionPlain ?? description),
    salary_min: Number.isFinite(sal.min) ? sal.min : null,
    salary_max: Number.isFinite(sal.max) ? sal.max : null,
    salary_currency: sal.currency ?? null,
    salary_period: PERIOD[sal.interval] ?? null,
    apply_routes: applyRoute(null, source),
  };
}

export function applyRoute(_listing, source) {
  return source?.config?.apply_api_authorized ? ['api', 'link'] : ['link'];
}
