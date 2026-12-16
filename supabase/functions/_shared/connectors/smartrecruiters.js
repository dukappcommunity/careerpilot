// SmartRecruiters Posting API (public GET for PUBLIC postings): https://developers.smartrecruiters.com/docs/endpoints
// The list has no description or posting URL, so each posting's details are fetched (capped per run).
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'smartrecruiters', type: 'job', accessMethod: 'official_api', docs: 'https://developers.smartrecruiters.com/docs/endpoints' };
const MAX_DETAILS = 60;

const base = (company) => `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(company)}/postings`;

export async function fetch(ctx) {
  const company = ctx.source.config?.company_id;
  if (!company || !/^[a-z0-9_-]+$/i.test(company)) throw new Error('smartrecruiters: config.company_id missing or invalid');
  const res = await getJson(ctx, `${base(company)}?limit=100&visibility=PUBLIC`);
  const list = res.data?.content ?? [];
  const items = [];
  for (const p of list.slice(0, MAX_DETAILS)) {
    const d = await getJson(ctx, `${base(company)}/${encodeURIComponent(p.id)}`, { retries: 1 }).catch(() => null);
    if (d?.data?.postingUrl) items.push(d.data);
  }
  return { items, allIds: list.map((p) => String(p.id)) };
}

export function normalize(raw) {
  const s = raw.jobAd?.sections ?? {};
  // Each part keeps the employer's own heading ("Company Description", "Qualifications", ...).
  const part = (p) => (p?.text ? `<h2>${p.title || ''}</h2>${p.text}` : null);
  const description = htmlToMarkdown([part(s.companyDescription), part(s.jobDescription), part(s.qualifications), part(s.additionalInformation)].filter(Boolean).join('\n'));
  const loc = raw.location ?? {};
  const where = loc.fullLocation ?? [loc.city, loc.country?.toUpperCase()].filter(Boolean).join(', ');
  return {
    type: 'job',
    external_id: String(raw.id),
    title: raw.name?.trim(),
    organization: raw.company?.name?.trim(),
    organization_domain: null,
    logo_url: null,
    source_url: raw.postingUrl,
    application_url: raw.applyUrl ?? raw.postingUrl,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.releasedDate),
    deadline: null,
    locations: where ? [where] : [],
    remote_type: loc.remote ? remoteTypeFrom('remote', where) : loc.hybrid ? 'hybrid' : remoteTypeFrom(where),
    employment_type: employmentTypeFrom(raw.typeOfEmployment?.label),
    category: categoryFrom(raw.name, raw.function?.label, raw.department?.label),
    skills: skillsFrom(raw.name, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
