// Workday career sites (public JSON used by the official career site, no key): IMF, Gates Foundation, FHI 360,
// PATH and many NGOs and international organizations.
//   config: { host: 'imf.wd5.myworkdayjobs.com', tenant: 'imf', site: 'IMF', company: 'IMF', scope?, max_details? }
// Workday throttles automated clients: one request at a time, a small page size and a capped number of details.
import { htmlToMarkdown } from '../core/text.js';
import { inScope } from '../core/region.js';
import { categoryFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'workday', type: 'job', skipKnown: true, accessMethod: 'official_api', docs: null };
const PAGE = 20;

function cfg(source) {
  const { host, tenant, site } = source.config ?? {};
  if (!host || !/^[a-z0-9.-]+\.myworkdayjobs\.com$/i.test(host)) throw new Error('workday: config.host must be a *.myworkdayjobs.com host');
  if (!tenant || !/^[a-z0-9_-]+$/i.test(tenant) || !site || !/^[a-z0-9_-]+$/i.test(site)) throw new Error('workday: config.tenant and config.site are required');
  return { host, tenant, site };
}

export async function fetch(ctx) {
  const { host, tenant, site } = cfg(ctx.source);
  const base = `https://${host}/wday/cxs/${tenant}/${site}`;
  const list = [];
  for (let offset = 0; offset < 300; offset += PAGE) {
    const res = await getJson(ctx, `${base}/jobs`, { method: 'POST', body: { appliedFacets: {}, limit: PAGE, offset, searchText: '' }, retries: 2 });
    const posts = res.data?.jobPostings ?? [];
    list.push(...posts.filter((p) => p.externalPath));
    if (posts.length < PAGE || list.length >= Number(res.data?.total ?? 0)) break;
  }
  const scope = ctx.source.config?.scope;
  const keep = list.filter((p) => inScope({ locations: [p.locationsText ?? ''], remote_type: /remote|home/i.test(p.locationsText ?? '') ? 'fully_remote' : 'onsite' }, scope));
  const known = new Set(ctx.knownIds ?? []);
  const max = Math.min(Number(ctx.source.config?.max_details ?? 25), 60);
  const stopAt = Date.now() + Number(ctx.budgetMs ?? 90000);
  const items = [];
  for (const p of keep.filter((x) => !known.has(x.externalPath)).slice(0, max)) {
    if (Date.now() > stopAt) break;
    const d = await getJson(ctx, `${base}${p.externalPath}`, { retries: 1 }).catch(() => null);
    if (d?.data?.jobPostingInfo) items.push({ ...p, info: d.data.jobPostingInfo, _host: host, _site: site });
  }
  // externalPath identifies a posting; it is in every list row.
  return { items, allIds: list.map((p) => p.externalPath), outOfScope: list.length - keep.length };
}

export function normalize(raw, source) {
  const i = raw.info ?? {};
  const description = htmlToMarkdown(i.jobDescription ?? '');
  const locations = [...new Set([i.location, ...(i.additionalLocations ?? []), raw.locationsText].filter(Boolean))];
  const url = i.externalUrl ?? `https://${raw._host}/${raw._site}${raw.externalPath}`;
  const remote = /remote/i.test(i.remoteType ?? '') ? 'fully_remote' : /hybrid/i.test(i.remoteType ?? '') ? 'hybrid' : remoteTypeFrom(...locations);
  return {
    type: 'job',
    external_id: raw.externalPath,
    title: String(i.title ?? raw.title).trim(),
    organization: source.config?.company ?? source.name.replace(/\s*\(.*\)$/, ''),
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: url,
    application_url: url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(i.startDate),
    deadline: isoOrNull(i.endDate),
    locations,
    remote_type: remote,
    employment_type: /part/i.test(i.timeType ?? '') ? 'part_time' : /full/i.test(i.timeType ?? '') ? 'full_time' : null,
    category: categoryFrom(i.title ?? raw.title),
    skills: skillsFrom(i.title ?? raw.title, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
