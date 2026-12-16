// Job pages that publish schema.org JobPosting data (the markup sites provide for Google Jobs), discovered from the
// site's sitemap: e.g. KigaliStore (jobs in Rwanda). Only pages robots.txt allows; newest first, capped per run.
//   config: { sitemap: 'https://kigalistore.com/sitemap-opportunities.xml', include: ['/jobs/', '/internship/'],
//             days: 21, max_new: 40, via: 'KigaliStore' }
// The employer (hiringOrganization) is the organization; the page is the source and apply link.
import { decodeEntities, htmlToMarkdown } from '../core/text.js';
import { isAllowed, parseRobots } from '../core/robots.js';
import { ConnectorError, categoryFrom, employmentTypeFrom, isoOrNull, remoteTypeFrom, skillsFrom } from './common.js';

export const meta = { id: 'jsonld_sitemap', type: 'job', skipKnown: true, noAllIds: true, accessMethod: 'permitted_crawl', docs: 'https://schema.org/JobPosting' };
const UA = 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)';

/** Sitemap entries ({ loc, lastmod }) from a urlset. */
export function parseSitemap(xml = '') {
  return [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, u]) => ({
    loc: decodeEntities(u.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1] ?? ''),
    lastmod: u.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1] ?? null,
  })).filter((u) => u.loc);
}

/** The first JobPosting object in a page's JSON-LD (also inside @graph or arrays). */
export function jobPostingFrom(html = '') {
  for (const [, block] of String(html).matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try {
      data = JSON.parse(block.trim());
    } catch {
      continue;
    }
    const stack = [data];
    while (stack.length) {
      const d = stack.shift();
      if (Array.isArray(d)) stack.push(...d);
      else if (d && typeof d === 'object') {
        if ([].concat(d['@type']).includes('JobPosting')) return d;
        if (d['@graph']) stack.push(d['@graph']);
      }
    }
  }
  return null;
}

export async function fetch(ctx) {
  const c = ctx.source.config ?? {};
  if (!c.sitemap || !/^https:\/\//.test(c.sitemap)) throw new Error('jsonld_sitemap: config.sitemap (https) is required');
  const fetchFn = ctx.fetch ?? globalThis.fetch;
  const origin = new URL(c.sitemap).origin;
  const robots = parseRobots(await fetchFn(`${origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) }).then((r) => (r.ok ? r.text() : '')).catch(() => ''));
  const res = await fetchFn(c.sitemap, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new ConnectorError(`Sitemap HTTP ${res.status}`, { status: res.status });
  const include = [].concat(c.include ?? ['/jobs/']);
  const since = Date.now() - Number(c.days ?? 21) * 86400000;
  const known = new Set(ctx.knownIds ?? []);
  const candidates = parseSitemap(await res.text())
    .filter((u) => u.loc.startsWith(origin) && include.some((p) => new URL(u.loc).pathname.startsWith(p)))
    .filter((u) => !u.lastmod || Date.parse(u.lastmod) >= since)
    .sort((a, b) => String(b.lastmod).localeCompare(String(a.lastmod)))
    .filter((u) => isAllowed(robots, new URL(u.loc).pathname, 'CareerPilotBot'));
  const max = Math.min(Number(c.max_new ?? 40), 100);
  const items = [];
  for (const u of candidates) {
    if (items.length >= max) break;
    const id = new URL(u.loc).pathname;
    if (known.has(id)) continue; // already have it; the deadline sweep closes it when it expires
    const page = await fetchFn(u.loc, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!page?.ok) continue;
    const job = jobPostingFrom(await page.text());
    if (job) items.push({ ...job, _url: u.loc, _id: id });
  }
  // The sitemap keeps expired pages too, so absence is not a signal: no allIds (deadlines close listings).
  return { items };
}

const addressText = (loc) => [].concat(loc ?? []).map((l) => {
  const a = l?.address ?? {};
  return [a.addressLocality, a.addressRegion, a.addressCountry === 'RW' ? 'Rwanda' : a.addressCountry?.name ?? a.addressCountry].filter(Boolean).join(', ');
}).filter(Boolean);

export function normalize(raw, source) {
  const description = htmlToMarkdown(decodeEntities(String(raw.description ?? '')).replace(/\r\n?/g, '\n'));
  const locations = [...new Set(addressText(raw.jobLocation))];
  const remote = /TELECOMMUTE/i.test(raw.jobLocationType ?? '') ? 'fully_remote' : remoteTypeFrom(...locations);
  const emp = [].concat(raw.employmentType ?? [])[0];
  const salary = raw.baseSalary?.value ?? {};
  return {
    type: 'job',
    external_id: raw._id,
    title: decodeEntities(String(raw.title)).trim(),
    organization: decodeEntities(String(raw.hiringOrganization?.name ?? source.config?.via ?? source.name)).trim(),
    organization_domain: null,
    logo_url: null,
    source_url: raw._url,
    application_url: raw._url,
    apply_email: null,
    description_md: description,
    posted_at: isoOrNull(raw.datePosted),
    deadline: isoOrNull(raw.validThrough),
    locations,
    remote_type: remote,
    employment_type: employmentTypeFrom(String(emp ?? '').replace('CONTRACTOR', 'contract').replace('INTERN', 'internship')),
    category: categoryFrom(raw.title, raw.occupationalCategory, raw.industry),
    skills: skillsFrom(raw.title, description),
    salary_min: Number(salary.minValue ?? salary.value) || null,
    salary_max: Number(salary.maxValue ?? salary.value) || null,
    salary_currency: raw.baseSalary?.currency ?? null,
    salary_period: salary.unitText ? ({ HOUR: 'hour', DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' })[String(salary.unitText).toUpperCase()] ?? null : null,
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
