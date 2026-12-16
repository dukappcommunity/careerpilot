// Oracle Recruiting Cloud candidate sites (public REST used by the official career site, no key):
// UNDP, UNFPA, UN Women, NRC and many other organizations' official recruitment portals.
//   config: { host: 'estm.fa.em2.oraclecloud.com', site: 'CX_1', company: 'UNDP', scope?, max_details? }
// The list gives title, location and dates; each in-scope posting's details give the description and closing date.
import { htmlToMarkdown } from '../core/text.js';
import { inScope } from '../core/region.js';
import { categoryFrom, employmentTypeFrom, getJson, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'oracle_hcm', type: 'job', skipKnown: true, accessMethod: 'official_api', docs: 'https://docs.oracle.com/en/cloud/saas/human-resources/farws/api-recruiting-candidate-experience-job-requisitions.html' };
const PAGE = 25;

function cfg(source) {
  const { host, site } = source.config ?? {};
  if (!host || !/^[a-z0-9.-]+\.oraclecloud\.com$/i.test(host)) throw new Error('oracle_hcm: config.host must be an *.oraclecloud.com host');
  if (!site || !/^CX_\d+$/i.test(site)) throw new Error('oracle_hcm: config.site must look like CX_1');
  return { host, site };
}

const locationsOf = (r) => [r.PrimaryLocation, ...(r.secondaryLocations ?? []).map((l) => l.Name)].filter(Boolean);
const isHome = (r) => /remote|home[- ]?based/i.test(`${r.WorkplaceType ?? ''} ${r.Title ?? ''} ${r.PrimaryLocation ?? ''}`);

export async function fetch(ctx) {
  const { host, site } = cfg(ctx.source);
  const list = [];
  for (let offset = 0; offset < 500; offset += PAGE) {
    const url = `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},limit=${PAGE},offset=${offset},sortBy=POSTING_DATES_DESC`;
    const res = await getJson(ctx, url);
    const item = res.data?.items?.[0];
    const reqs = item?.requisitionList ?? [];
    list.push(...reqs);
    if (reqs.length < PAGE || list.length >= Number(item?.TotalJobsCount ?? 0)) break;
  }
  // Scope first (from the list's locations), then fetch details only for the postings we keep.
  const scope = ctx.source.config?.scope;
  const keep = list.filter((r) => inScope({ locations: locationsOf(r), remote_type: isHome(r) ? 'fully_remote' : 'onsite' }, scope));
  // Details only for postings we do not have yet, within a time budget (Edge Functions stop at 150 s; these
  // portals answer in ~1-4 s per posting). Known postings stay listed: ingestion refreshes them from allIds.
  const known = new Set(ctx.knownIds ?? []);
  const max = Math.min(Number(ctx.source.config?.max_details ?? 25), 60);
  const stopAt = Date.now() + Number(ctx.budgetMs ?? 90000);
  const items = [];
  for (const r of keep.filter((x) => !known.has(String(x.Id))).slice(0, max)) {
    if (Date.now() > stopAt) break;
    const d = await getJson(ctx, `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id=%22${encodeURIComponent(r.Id)}%22,siteNumber=${site}`, { retries: 1 }).catch(() => null);
    items.push({ ...r, detail: d?.data?.items?.[0] ?? null, _host: host, _site: site });
  }
  return { items, allIds: list.map((r) => String(r.Id)), outOfScope: list.length - keep.length };
}

export function normalize(raw, source) {
  const d = raw.detail ?? {};
  // Oracle's separate fields carry their own meaning; their names become headings so the parts stay apart.
  const part = (title, h) => (h ? `${title ? `<h2>${title}</h2>` : ''}${h}` : null);
  const html = [part('', d.ExternalDescriptionStr), part('Responsibilities', d.ExternalResponsibilitiesStr), part('Qualifications', d.ExternalQualificationsStr), part('About the organization', d.CorporateDescriptionStr)].filter(Boolean).join('\n');
  const description = htmlToMarkdown(html);
  const locations = [...new Set(locationsOf(raw))];
  const url = `https://${raw._host}/hcmUI/CandidateExperience/en/sites/${raw._site}/job/${raw.Id}`;
  return {
    type: 'job',
    external_id: String(raw.Id),
    title: String(raw.Title).trim(),
    organization: source.config?.company ?? source.name.replace(/\s*\(.*\)$/, ''),
    organization_domain: source.config?.domain ?? null,
    logo_url: null,
    source_url: url,
    application_url: url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.PostedDate ?? d.ExternalPostedStartDate),
    deadline: isoOrNull(d.ExternalPostedEndDate ?? raw.PostingEndDate),
    locations,
    remote_type: isHome(raw) ? 'fully_remote' : remoteTypeFrom(...locations, raw.WorkplaceType),
    employment_type: /part/i.test(d.JobSchedule ?? '') ? 'part_time' : /full/i.test(d.JobSchedule ?? '') ? 'full_time' : /intern/i.test(raw.Title) ? 'internship' : /consult/i.test(raw.Title) ? 'contract' : employmentTypeFrom(d.ContractType),
    category: categoryFrom(raw.Title, d.Category, d.JobFunction),
    skills: skillsFrom(raw.Title, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
