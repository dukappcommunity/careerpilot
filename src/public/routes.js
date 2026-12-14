// Public route resolution + data loading + <head>. Used by the build-time prerender and the Cloudflare edge functions.
import { CATEGORY_LABEL, LEVEL_LABEL } from '@/lib/format';
import { articleLd, breadcrumbLd, head, jobPostingLd, organizationLd, scholarshipLd, websiteLd } from './seo';
import { COUNTRY_SLUGS, JOB_CATEGORY_SLUGS, LEVEL_SLUGS, countryName } from './taxonomy';
import { FAQ } from './pages/StaticPages';
import { answerFor, filtersFor } from './pages/ListingPages';

export const STATIC_PATHS = ['/', '/how-it-works', '/faq', '/about', '/editorial-policy', '/privacy', '/terms'];
const STATIC_META = {
  '/how-it-works': ['How CareerPilot works', 'From your profile to approved applications: how CareerPilot finds, matches and prepares remote jobs and scholarships.'],
  '/faq': ['FAQ', 'Answers about matching, approvals, data sources, AI drafting and your data.'],
  '/about': ['About', 'Who builds CareerPilot and how our editorial team checks listings and guides.'],
  '/editorial-policy': ['How we find and verify listings', 'Our sources, terms reviews, daily verification and scam checks.'],
  '/privacy': ['Privacy policy', 'What CareerPilot collects, why, who processes it and how to export or delete your data.'],
  '/terms': ['Terms of service', 'The rules for using CareerPilot, in plain language.'],
};
const DAY = 86400000;

/**
 * @returns {{ page: string, status: number, data: object, head: string, cache: string }}
 */
export async function resolve(pathname, { db, siteUrl, search = '' }) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const q = new URLSearchParams(search).get('q')?.slice(0, 80) ?? undefined;
  const seg = path.split('/').filter(Boolean);
  const base = { db, siteUrl };

  if (path === '/') {
    const latest = db ? await db.listings({ type: 'job', limit: 6 }).catch(() => []) : [];
    return { page: 'landing', status: 200, data: { latest }, head: head({ title: 'CareerPilot: remote jobs and funded scholarships matched to you', description: 'Find remote jobs and funded scholarships, see why each one fits, and apply with every submission under your control.', path: '/', siteUrl, jsonLd: [organizationLd(siteUrl), websiteLd(siteUrl)] }), cache: 'static' };
  }
  if (STATIC_META[path]) {
    const [t, d] = STATIC_META[path];
    const extra = path === '/faq' ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map(([qq, a]) => ({ '@type': 'Question', name: qq, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : [];
    return { page: path.slice(1), status: 200, data: {}, head: head({ title: t, description: d, path, siteUrl, jsonLd: [breadcrumbLd([['Home', '/'], [t, path]], siteUrl), ...extra] }), cache: 'static' };
  }

  if (seg[0] === 'jobs' || seg[0] === 'scholarships') {
    const type = seg[0] === 'jobs' ? 'job' : 'scholarship';
    const root = `/${seg[0]}`;
    const rootName = type === 'job' ? 'Remote jobs' : 'Scholarships';
    if (seg.length === 1) {
      const items = await db.listings({ type, limit: 24, q });
      return {
        page: 'index', status: 200, cache: 'edge',
        data: { kind: type, q, items, filters: filtersFor(type), crumbs: [['Home', '/'], [rootName, root]], title: type === 'job' ? 'Remote jobs, checked daily' : 'Funded scholarships worldwide', intro: type === 'job' ? 'Remote and online jobs from official job boards, with pay, time zones and deadlines in one place.' : "Fully and partially funded bachelor's, master's and PhD scholarships, with eligibility and deadlines in plain language." },
        head: head({ title: type === 'job' ? 'Remote jobs worldwide' : 'Funded scholarships worldwide', description: type === 'job' ? 'Browse remote jobs from official job boards, checked daily, with pay and time zones.' : 'Browse fully and partially funded scholarships with eligibility, coverage and deadlines.', path: root, siteUrl, noindex: !!q, jsonLd: [breadcrumbLd([['Home', '/'], [rootName, root]], siteUrl)] }),
      };
    }
    if (seg.length !== 2) return notFound(base);
    const key = seg[1].toLowerCase();
    // Category / level / country landing pages.
    const category = type === 'job' ? JOB_CATEGORY_SLUGS[key] : null;
    const level = type === 'scholarship' ? LEVEL_SLUGS[key] : null;
    const country = type === 'scholarship' ? COUNTRY_SLUGS[key] : null;
    if (category || level || country) {
      const label = category ? `Remote ${CATEGORY_LABEL[category].toLowerCase()} jobs` : level ? `Funded ${LEVEL_LABEL[level]} scholarships` : `Scholarships in ${countryName(country)}`;
      const items = await db.listings({ type, category, level, country, limit: 24 });
      const crumbs = [['Home', '/'], [rootName, root], [label, path]];
      return {
        page: 'index', status: 200, cache: 'edge',
        data: { kind: type, items, crumbs, title: label, intro: `${items.length ? `${items.length} open listing${items.length === 1 ? '' : 's'}` : 'No open listings right now'}, re-checked daily. Each one links to its official source.`, filters: filtersFor(type, category ?? level ?? country) },
        head: head({ title: label, description: `${label}: open listings with deadlines, eligibility and official links, verified daily.`, path, siteUrl, noindex: items.length < 3, jsonLd: [breadcrumbLd(crumbs, siteUrl)] }),
      };
    }
    // One page per listing.
    const o = await db.listingBySlug(key);
    // Listing URLs end in a 5-character id. One that is no longer active (expired, or no longer listed at its source)
    // answers 410 Gone so search engines drop it; anything else is a plain 404.
    if (!o && /-[a-z0-9]{5}$/.test(key)) return gonePage({ slug: key, title: null }, type, siteUrl);
    if (!o || o.type !== type) return notFound(base);
    const closed = o.status === 'closed' || (o.deadline && new Date(o.deadline) < new Date());
    if (closed && o.closed_at && Date.now() - new Date(o.closed_at) > 30 * DAY) return { ...(await notFound(base)), status: 410 };
    const similar = await db.similar(o.id).catch(() => []);
    const crumbs = [['Home', '/'], [rootName, root], [o.title, path]];
    const thin = !o.summary && !(o.requirements ?? []).length; // too little unique content: noindex
    return {
      page: 'listing', status: 200, cache: 'edge',
      data: { o, similar, crumbs, closed },
      head: head({
        title: `${o.title} at ${o.organization}`, description: answerFor(o), path, siteUrl, image: `/og/${o.slug}`, noindex: closed || thin || o.status === 'unverified',
        jsonLd: [breadcrumbLd(crumbs, siteUrl), closed ? null : type === 'job' ? jobPostingLd(o, siteUrl) : scholarshipLd(o, siteUrl)],
      }),
    };
  }

  if (seg[0] === 'guides') {
    if (seg.length === 1) {
      const guides = await db.guides();
      return { page: 'guides', status: 200, cache: 'edge', data: { guides }, head: head({ title: 'Guides: remote work and scholarships', description: 'Evergreen, sourced guides to remote job hunting and funded scholarships, reviewed monthly.', path, siteUrl, jsonLd: [breadcrumbLd([['Home', '/'], ['Guides', '/guides']], siteUrl)] }) };
    }
    const g = seg.length === 2 ? await db.guide(seg[1]) : null;
    if (!g) return notFound(base);
    return { page: 'guide', status: 200, cache: 'edge', data: { guide: g }, head: head({ title: g.title, description: g.description, path, siteUrl, jsonLd: [breadcrumbLd([['Home', '/'], ['Guides', '/guides'], [g.title, path]], siteUrl), articleLd(g, siteUrl)] }) };
  }
  return notFound(base);
}

/** Listing removed after its deadline + 5 days: 410 Gone (search engines drop it) with links to open listings. */
function gonePage(g, type, siteUrl) {
  return {
    page: 'gone', status: 410, cache: 'edge', data: { title: g.title, type },
    head: head({ title: g.title ? `${g.title} (closed)` : 'Listing no longer available', description: 'This listing has closed and been removed. Browse open listings instead.', path: `/${type === 'job' ? 'jobs' : 'scholarships'}/${g.slug}`, siteUrl, noindex: true }),
  };
}

async function notFound({ siteUrl }) {
  return { page: 'notfound', status: 404, cache: 'none', data: {}, head: head({ title: 'Page not found', description: 'This page does not exist.', path: '/404', siteUrl, noindex: true }) };
}
