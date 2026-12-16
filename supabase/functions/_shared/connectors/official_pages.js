// Watched official pages: a list of official programme pages (scholarships, fellowships, government or university
// calls) that admins chose. Each page is re-read on schedule, only where robots.txt allows; the AI step extracts the
// facts (deadline, eligibility, levels, funding) from that official page only. New listings wait for an admin review
// (config.review_new). The listing links to the official page; aggregator sites are never used as sources.
import { htmlToMarkdown, shortHash } from '../core/text.js';
import { isAllowed, parseRobots } from '../core/robots.js';
import { ConnectorError, isoOrNull } from './common.js';

export const meta = { id: 'official_pages', type: 'mixed', accessMethod: 'permitted_crawl', docs: null };
const UA = 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)';
const MAX_HTML = 1_500_000;

export const pageId = (page) => page.id ?? shortHash(page.url, 12);

async function robotsFor(fetchFn, origin, cache) {
  if (!cache.has(origin)) {
    const body = await fetchFn(`${origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.text() : '')).catch(() => '');
    cache.set(origin, parseRobots(body));
  }
  return cache.get(origin);
}

export async function fetch(ctx) {
  const pages = ctx.source.config?.pages ?? [];
  if (!Array.isArray(pages) || !pages.length) throw new Error('official_pages: config.pages is empty');
  const fetchFn = ctx.fetch ?? globalThis.fetch;
  const robots = new Map();
  const items = [];
  const allIds = [];
  for (const page of pages) {
    const id = pageId(page);
    let u;
    try {
      u = new URL(page.url);
      if (u.protocol !== 'https:') throw new Error('https only');
    } catch {
      continue;
    }
    if (!isAllowed(await robotsFor(fetchFn, u.origin, robots), u.pathname, 'CareerPilotBot')) {
      allIds.push(id); // not ours to read; never closed for that reason
      continue;
    }
    let res;
    try {
      res = await fetchFn(page.url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    } catch {
      allIds.push(id); // network trouble: keep the listing, try again next run
      continue;
    }
    if (res.status === 404 || res.status === 410) continue; // page gone: the listing closes
    allIds.push(id);
    if (!res.ok) continue;
    const html = (await res.text()).slice(0, MAX_HTML);
    items.push({ ...page, id, finalUrl: res.url || page.url, html });
  }
  if (!items.length && !allIds.length) throw new ConnectorError('No official page could be read');
  return { items, allIds };
}

export function normalize(raw) {
  // Keep the main content: drop navigation, headers, footers and scripts before converting.
  const main = raw.html.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? raw.html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? raw.html;
  const cleaned = main.replace(/<(script|style|nav|header|footer|noscript|svg)[\s\S]*?<\/\1>/gi, ' ');
  return {
    type: raw.type === 'job' ? 'job' : 'scholarship',
    external_id: String(raw.id),
    title: String(raw.title).trim(),
    organization: String(raw.organization).trim(),
    organization_domain: (() => { try { return new URL(raw.url).hostname.replace(/^www\./, ''); } catch { return null; } })(),
    logo_url: null,
    source_url: raw.url,
    application_url: raw.apply_url ?? raw.url,
    apply_email: null,
    description_md: htmlToMarkdown(cleaned).slice(0, 60000),
    posted_at: isoOrNull(raw.posted_at) ?? null,
    deadline: null, // read from the page by the AI step; an admin checks it before publication
    locations: raw.locations ?? [],
    remote_type: null,
    employment_type: null,
    category: raw.type === 'job' ? null : 'scholarship',
    skills: [],
    apply_routes: ['link'],
  };
}

export const applyRoute = () => ['link'];
