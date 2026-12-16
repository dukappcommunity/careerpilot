// UN Careers (careers.un.org): job openings of the UN Secretariat, regional commissions (ECA in Addis Ababa),
// peacekeeping and political missions, and offices such as UNON in Nairobi. Public JSON used by the official site.
//   config: { scope?: 'africa_or_remote', max?: 400 }
// The opening's department is the organization; the closing date is the deadline.
import { htmlToMarkdown } from '../core/text.js';
import { categoryFrom, getJson, isoOrNull, skillsFrom } from './common.js';

export const meta = { id: 'un_careers', type: 'job', accessMethod: 'official_api', docs: 'https://careers.un.org/' };
const PAGE = 100;

const titleCase = (s = '') => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
/** "PUBLIC INFORMATION OFFICER, P4" -> "Public Information Officer, P4" (grades such as P4, G-5, NOB stay upper case). */
export const prettyTitle = (t) => (t === t.toUpperCase()
  ? titleCase(t).replace(/\b[A-Za-z]{1,4}-?\d+\b/g, (m) => m.toUpperCase()).replace(/\b(Nob|Noa|Noc|Nod|Gs|Un|Unep|Eca|Ict|Hiv|Aids|Ngo)\b/g, (m) => m.toUpperCase())
  : t);

export async function fetch(ctx) {
  const max = Math.min(Number(ctx.source.config?.max ?? 1000), 2000); // the whole list (about 400): allIds must be complete
  const items = [];
  for (let page = 0; items.length < max; page++) {
    const res = await getJson(ctx, 'https://careers.un.org/api/public/opening/jo/list/filteredV2/en', {
      method: 'POST', body: { filterConfig: { keyword: '' }, pagination: { page, itemPerPage: PAGE, sortBy: 'startDate', sortDirection: -1 } },
    });
    const list = res.data?.data?.list ?? [];
    items.push(...list);
    if (list.length < PAGE || items.length >= Number(res.data?.data?.count ?? 0)) break;
  }
  return { items, allIds: items.map((j) => String(j.jobId)) };
}

export function normalize(raw) {
  const description = htmlToMarkdown(raw.jobDescription ?? '');
  const stations = (raw.dutyStation ?? []).map((d) => titleCase(d.description)).filter(Boolean);
  const homeBased = stations.some((s) => /home[- ]based/i.test(s)) || /home[- ]based/i.test(raw.postingTitle ?? '');
  const url = `https://careers.un.org/jobSearchDescription/${raw.jobId}?language=en`;
  const kind = raw.recrttype?.name ?? '';
  return {
    type: 'job',
    external_id: String(raw.jobId),
    title: prettyTitle(String(raw.postingTitle ?? raw.jobTitle).trim()),
    organization: raw.dept?.name ? `United Nations: ${raw.dept.name}` : 'United Nations',
    organization_domain: 'un.org',
    logo_url: null,
    source_url: url,
    application_url: url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.startDate),
    deadline: isoOrNull(raw.endDate),
    locations: stations,
    remote_type: homeBased ? 'fully_remote' : stations.length ? 'onsite' : null,
    employment_type: /intern/i.test(kind) || raw.jobLevel === 'INT' ? 'internship' : /consult/i.test(kind) ? 'contract' : /temporary/i.test(kind) ? 'temporary' : 'full_time',
    category: categoryFrom(raw.jobTitle, raw.jf?.Name, raw.jn?.name),
    skills: skillsFrom(raw.jobTitle, description),
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
