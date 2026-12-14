// Greenhouse Job Board API (public GET): https://developers.greenhouse.io/job-board.html
// Candidate submission (POST) needs the employer's Job Board API key, so applyRoute is 'link' unless the
// employer has authorized us (source.config.apply_api_authorized + a key in Edge Function secrets).
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, domainOf, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'greenhouse', type: 'job', accessMethod: 'official_api', docs: 'https://developers.greenhouse.io/job-board.html' };

export async function fetch(ctx, since) {
  const board = ctx.source.config?.board;
  if (!board || !/^[a-z0-9_-]+$/i.test(board)) throw new Error('greenhouse: config.board missing or invalid');
  const res = await getJson(ctx, `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`, {
    etag: ctx.source.etag,
    lastModified: ctx.source.last_modified,
  });
  if (res.notModified) return { items: [], notModified: true };
  const jobs = res.data?.jobs ?? [];
  const sinceMs = since ? new Date(since).getTime() : 0;
  return {
    items: jobs.filter((j) => !sinceMs || new Date(j.updated_at ?? 0).getTime() >= sinceMs - 86400000),
    allIds: jobs.map((j) => String(j.id)), // for closing jobs removed from the board
    etag: res.etag,
    lastModified: res.lastModified,
  };
}

/** Live details for one job (description, current deadline). Returns null when the job is gone (404). */
export async function fetchOne(ctx, externalId) {
  const board = ctx.source.config?.board;
  if (!board || !/^[a-z0-9_-]+$/i.test(board) || !/^\d+$/.test(String(externalId))) throw new Error('Invalid listing reference'); // unknown, not "gone"
  try {
    const res = await getJson(ctx, `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${externalId}?content=true`, { retries: 1 });
    return res.data ?? null;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export function normalize(raw, source) {
  const description = htmlToMarkdown(raw.content ?? '');
  const location = raw.location?.name ?? '';
  const offices = (raw.offices ?? []).map((o) => o.name).filter(Boolean);
  const org = raw.company_name ?? source.config?.company ?? source.name.replace(/\s*\(.*\)$/, '');
  const dept = (raw.departments ?? []).map((d) => d.name).join(' ');
  return {
    type: 'job',
    external_id: String(raw.id),
    title: raw.title?.trim(),
    organization: org,
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: raw.absolute_url,
    application_url: raw.absolute_url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.first_published ?? raw.updated_at),
    deadline: isoOrNull(raw.application_deadline),
    locations: [...new Set([location, ...offices].filter(Boolean))],
    remote_type: remoteTypeFrom(location, ...offices),
    employment_type: null,
    category: categoryFrom(raw.title, dept),
    skills: skillsFrom(raw.title, description),
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    salary_period: null,
    apply_routes: applyRoute(null, source),
  };
}

export function applyRoute(_listing, source) {
  return source?.config?.apply_api_authorized ? ['api', 'link'] : ['link'];
}

export const hostOk = (url) => /(^|\.)greenhouse\.io$/.test(domainOf(url) ?? '');
