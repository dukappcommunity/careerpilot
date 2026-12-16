// Ashby public Job Posting API (GET, no key): https://developers.ashbyhq.com/docs/public-job-posting-api
// Returns the organization's published, listed postings in one response. Applying happens on Ashby: link-out only.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'ashby', type: 'job', accessMethod: 'official_api', docs: 'https://developers.ashbyhq.com/docs/public-job-posting-api' };

export async function fetch(ctx) {
  const board = ctx.source.config?.board;
  if (!board || !/^[a-z0-9_.-]+$/i.test(board)) throw new Error('ashby: config.board missing or invalid');
  const res = await getJson(ctx, `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`);
  const jobs = (res.data?.jobs ?? []).filter((j) => j.isListed !== false);
  return { items: jobs, allIds: jobs.map((j) => String(j.id)) };
}

export function normalize(raw, source) {
  const description = raw.descriptionHtml ? htmlToMarkdown(raw.descriptionHtml) : raw.descriptionPlain ?? '';
  const locations = [raw.location, ...(raw.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean);
  const remote = raw.isRemote || raw.workplaceType === 'Remote' ? remoteTypeFrom('remote', ...locations) : raw.workplaceType === 'Hybrid' ? 'hybrid' : remoteTypeFrom(...locations);
  return {
    type: 'job',
    external_id: String(raw.id),
    title: raw.title?.trim(),
    organization: source.config?.company ?? source.name.replace(/\s*\(.*\)$/, ''),
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: raw.jobUrl,
    application_url: raw.applyUrl ?? raw.jobUrl,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.publishedAt),
    deadline: null,
    locations: [...new Set(locations)],
    remote_type: remote === 'onsite' && raw.isRemote ? 'remote_regions' : remote,
    employment_type: employmentTypeFrom(raw.employmentType === 'FullTime' ? 'full_time' : raw.employmentType === 'PartTime' ? 'part_time' : raw.employmentType === 'Intern' ? 'internship' : raw.employmentType),
    category: categoryFrom(raw.title, raw.department, raw.team),
    skills: skillsFrom(raw.title, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
