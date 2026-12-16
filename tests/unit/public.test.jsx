// Public pages: routing, SEO rules (JobPosting only when open + allowed), closed listings, safety of rendered content.
import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { resolve } from '@/public/routes';
import { jobPostingLd } from '@/public/seo';
import MiniMarkdown from '@/public/MiniMarkdown';
import PublicApp from '@/public/PublicApp';
import { buildGuidedSteps, documentChecklist } from '@core/guided.js';

const job = {
  id: '00000000-0000-0000-0000-000000000001', type: 'job', slug: 'senior-data-analyst-acme-remote-8f3k2', title: 'Senior Data Analyst', organization: 'Acme',
  category: 'data', status: 'open', summary: 'Acme is hiring a remote senior data analyst. Pays 60,000–80,000 USD a year. Applications close on 20 January 2027.',
  requirements: ['SQL', 'Python'], posted_at: '2026-12-10T00:00:00Z', deadline: '2027-01-20T17:00:00Z', remote_type: 'fully_remote', employment_type: 'full_time',
  salary_min: 60000, salary_max: 80000, salary_currency: 'USD', salary_period: 'year', skills: ['sql'], eligible_countries: [], allowed_timezones: [], locations: [],
  application_url: 'https://boards.greenhouse.io/acme/1', source_url: 'https://boards.greenhouse.io/acme/1', allow_structured_data: true, last_verified: '2026-12-14T00:00:00Z',
  description_md: '## About\n\n<script>alert(1)</script> We use **SQL**. [Apply](https://acme.com) [bad](javascript:alert(1))', republish_allowed: true,
};
const fakeDb = (o = job) => ({
  listingBySlug: async (slug) => (slug === o.slug ? o : null),
  similar: async () => [],
  listings: async () => [job],
  guides: async () => [],
  guide: async () => null,
});
const ld = (head, type) => [...head.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((x) => x['@type'] === type);

describe('public routing', () => {
  it('renders a job page with key facts, answer-first summary and JobPosting', async () => {
    const r = await resolve(`/jobs/${job.slug}`, { db: fakeDb(), siteUrl: 'https://x.test' });
    expect(r.status).toBe(200);
    expect(r.head).toContain('<link rel="canonical" href="https://x.test/jobs/senior-data-analyst-acme-remote-8f3k2">');
    expect(r.head).toContain('index, follow');
    const posting = ld(r.head, 'JobPosting');
    expect(posting).toMatchObject({ title: 'Senior Data Analyst', jobLocationType: 'TELECOMMUTE', validThrough: job.deadline, employmentType: 'FULL_TIME' });
    expect(posting.baseSalary.value).toMatchObject({ minValue: 60000, maxValue: 80000, unitText: 'YEAR' });
    const html = renderToString(<PublicApp page={r.page} data={r.data} />);
    expect(html).toContain('Key facts');
    expect(html).toContain(job.summary);
  });
  it('omits JobPosting when the source forbids it (Remotive)', async () => {
    const r = await resolve(`/jobs/${job.slug}`, { db: fakeDb({ ...job, allow_structured_data: false }), siteUrl: 'https://x.test' });
    expect(ld(r.head, 'JobPosting')).toBeUndefined();
  });
  it('closed listings: banner, noindex, no JobPosting; 410 after 30 days', async () => {
    const recent = await resolve(`/jobs/${job.slug}`, { db: fakeDb({ ...job, status: 'closed', closed_at: new Date().toISOString() }), siteUrl: '' });
    expect(recent.status).toBe(200);
    expect(recent.head).toContain('noindex');
    expect(ld(recent.head, 'JobPosting')).toBeUndefined();
    expect(renderToString(<PublicApp page={recent.page} data={recent.data} />)).toContain('Closed.');
    const old = await resolve(`/jobs/${job.slug}`, { db: fakeDb({ ...job, status: 'closed', closed_at: '2026-10-01T00:00:00Z' }), siteUrl: '' });
    expect(old.status).toBe(410);
  });
  it('listings no longer active (expired or gone at the source) answer 410 Gone with links to open listings', async () => {
    const r = await resolve('/jobs/old-removed-job-abc12', { db: fakeDb(), siteUrl: '' });
    expect(r.status).toBe(410);
    expect(r.head).toContain('noindex');
    expect(renderToString(<PublicApp page={r.page} data={r.data} />)).toContain('This listing has closed');
    expect(renderToString(<PublicApp page={r.page} data={r.data} />)).toContain('you can apply to now');
    expect((await resolve('/jobs/about', { db: fakeDb(), siteUrl: '' })).status).toBe(404);
  });
  it('thin pages are noindex', async () => {
    const r = await resolve(`/jobs/${job.slug}`, { db: fakeDb({ ...job, summary: null, requirements: [] }), siteUrl: '' });
    expect(r.head).toContain('noindex');
  });
  it('routes category, level and country pages', async () => {
    expect((await resolve('/jobs/remote-data-analyst', { db: fakeDb(), siteUrl: '' })).page).toBe('index');
    expect((await resolve('/scholarships/masters', { db: fakeDb(), siteUrl: '' })).data.title).toBe("Funded Master's scholarships");
    expect((await resolve('/scholarships/united-kingdom', { db: fakeDb(), siteUrl: '' })).data.title).toBe('Scholarships in United Kingdom');
    expect((await resolve('/jobs/x', { db: fakeDb(), siteUrl: '' })).status).toBe(404);
  });
  it('titles stay within 60 characters and descriptions within 155', async () => {
    const r = await resolve(`/jobs/${job.slug}`, { db: fakeDb({ ...job, title: 'A'.repeat(90) }), siteUrl: '' });
    expect(r.head.match(/<title>(.*?)<\/title>/)[1].length).toBeLessThanOrEqual(60);
    expect(r.head.match(/name="description" content="(.*?)"/)[1].length).toBeLessThanOrEqual(155);
  });
  it('JSON-LD cannot be broken out of by listing text', () => {
    const x = jobPostingLd({ ...job, title: '</script><script>alert(1)</script>' });
    expect(JSON.stringify(x).replace(/</g, '\\u003c')).not.toContain('</script>');
  });
});

describe('guest browsing (no account needed)', () => {
  // 30 open jobs: page 1 shows 24 with a link to page 2, which shows the remaining 6.
  const many = Array.from({ length: 30 }, (_, i) => ({ ...job, id: `id-${i}`, slug: `job-${i}-abcde`, title: `Job ${i}` }));
  const pagedDb = { ...fakeDb(), listings: async ({ limit, offset = 0, q }) => many.filter((o) => !q || o.title.includes(q)).slice(offset, offset + limit) };

  it('the home page lists open jobs with paging and search', async () => {
    const r = await resolve('/', { db: pagedDb, siteUrl: '' });
    expect(r.status).toBe(200);
    expect(r.cache).toBe('edge');
    expect(r.data.items).toHaveLength(24);
    expect(r.data.hasNext).toBe(true);
    const html = renderToString(<PublicApp page={r.page} data={r.data} />);
    expect(html).toContain('Open jobs');
    expect(html).toContain('href="/?page=2"');
    expect(html).not.toContain('rel="prev"');
    const p2 = await resolve('/', { db: pagedDb, siteUrl: '', search: '?page=2' });
    expect(p2.data.items).toHaveLength(6);
    expect(p2.data.hasNext).toBe(false);
    expect(p2.head).toContain('noindex');
    const found = await resolve('/', { db: pagedDb, siteUrl: '', search: '?q=Job 2' });
    expect(renderToString(<PublicApp page={found.page} data={found.data} />)).toContain('matching');
  });
  it('the home page switches to scholarships and keeps that choice in search and paging', async () => {
    const seen = [];
    const db = { ...fakeDb(), listings: async (f) => { seen.push(f.type); return many.slice(f.offset ?? 0, (f.offset ?? 0) + f.limit); } };
    const r = await resolve('/', { db, siteUrl: '', search: '?show=scholarships' });
    expect(seen).toEqual(['scholarship']);
    expect(r.head).toContain('noindex');
    const html = renderToString(<PublicApp page={r.page} data={r.data} />);
    expect(html).toContain('Open scholarships');
    expect(html).toContain('name="show" value="scholarships"');
    expect(html).toContain('href="/?show=scholarships&amp;page=2"');
  });
  it('the home page still renders when the database is unavailable', async () => {
    const r = await resolve('/', { db: { ...fakeDb(), listings: async () => { throw new Error('DB 503'); } }, siteUrl: '' });
    expect(r.status).toBe(200);
    expect(renderToString(<PublicApp page={r.page} data={r.data} />)).toContain('No open jobs right now');
  });
  it('/jobs pages through every open listing and keeps the search in the links', async () => {
    const r = await resolve('/jobs', { db: pagedDb, siteUrl: '', search: '?q=Job&page=1' });
    const html = renderToString(<PublicApp page={r.page} data={r.data} />);
    expect(html).toContain('href="/jobs?q=Job&amp;page=2"');
    const bad = await resolve('/jobs', { db: pagedDb, siteUrl: '', search: '?page=-4' });
    expect(bad.data.page).toBe(1);
  });
});

describe('unverified listings', () => {
  it('are listed publicly with a clear tag', async () => {
    const r = await resolve('/jobs', { db: { ...fakeDb(), listings: async () => [{ ...job, status: 'unverified' }] }, siteUrl: '' });
    const html = renderToString(<PublicApp page={r.page} data={r.data} />);
    expect(html).toContain(job.title);
    expect(html).toContain('Not yet verified');
  });
});

describe('MiniMarkdown', () => {
  it('renders the ingestion subset and never raw HTML or javascript: links', () => {
    const html = renderToString(<MiniMarkdown>{job.description_md}</MiniMarkdown>);
    expect(html).toContain('<h2>About</h2>');
    expect(html).toContain('<strong>SQL</strong>');
    expect(html).toContain('href="https://acme.com"');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('href="javascript');
  });
});

describe('guided steps', () => {
  const opp = { application_url: 'https://acme.wd1.myworkdayjobs.com/x', required_documents: ['transcript'], apply_instructions: null };
  const notes = [{ platform: 'Workday', url_pattern: 'myworkdayjobs\\.com', steps: ['Create a candidate account'] }];
  const docs = [{ id: 'd1', type: 'resume', scan_status: 'clean', is_default: true, version_label: 'Data' }];
  it('checks documents and uses verified platform notes', () => {
    const checklist = documentChecklist(opp, docs, 'd1');
    expect(checklist.map((c) => [c.type, c.status])).toEqual([['resume', 'ready'], ['transcript', 'missing']]);
    const g = buildGuidedSteps({ opportunity: opp, platformNotes: notes, fields: [{ key: 'why', label: 'Why us?', value: 'Because…', type: 'textarea' }], checklist });
    expect(g.platform.platform).toBe('Workday');
    expect(g.steps.some((s) => s.who === 'prepared' && s.prepared.kind === 'answer')).toBe(true);
    expect(g.steps.some((s) => /sensitive/.test(s.text) && s.who === 'you')).toBe(true);
    expect(g.unsure[0]).toMatch(/Check the portal/);
  });
  it('says when it has no verified notes instead of inventing steps', () => {
    const g = buildGuidedSteps({ opportunity: { application_url: 'https://unknown.example/apply' }, platformNotes: notes, checklist: [] });
    expect(g.platform).toBeNull();
    expect(g.unsure).toContain('We have no verified notes for this application site yet.');
  });
});

describe('numbered pages and work arrangement', () => {
  it('shows page numbers with gaps, always the first and last page', async () => {
    const { pageNumbers, lastPage } = await import('@/lib/pagination');
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageNumbers(6, 12)).toEqual([1, '…', 4, 5, 6, 7, 8, '…', 12]);
    expect(lastPage(270, 24)).toBe(12);
    expect(lastPage(0, 24)).toBe(1);
  });
  it('links every page number and keeps the search and filters', async () => {
    const { Pager } = await import('@/public/pages/ListingPages');
    const html = renderToString(<Pager base="/jobs" page={2} hasNext total={270} q="data" extra={{ work: 'remote' }} />);
    expect(html).toContain('href="/jobs?work=remote&amp;q=data&amp;page=3"');
    expect(html).toContain('href="/jobs?work=remote&amp;q=data"'); // page 1
    expect(html).toContain('aria-current="page">2<');
    expect(html).toContain('>12<');
  });
  it('asks the database for the chosen work arrangement and reads the total', async () => {
    const { createPublicDb } = await import('@/public/db');
    const urls = [];
    const fetchFn = async (u) => { urls.push(decodeURIComponent(u)); return new Response('[]', { status: 200, headers: { 'content-range': '0-23/57' } }); };
    const db = createPublicDb({ url: 'https://x.supabase.co', anonKey: 'sb_publishable_x', fetchFn });
    const rows = await db.listings({ type: 'job', work: 'onsite', q: 'nurse' });
    expect(rows.total).toBe(57);
    expect(urls[0]).toContain('remote_type=eq.onsite');
    expect(urls[0]).toContain('and=(or(title.ilike.*nurse*,organization.ilike.*nurse*),or(employment_type.is.null,employment_type.neq.part_time))');
    await db.listings({ type: 'job', work: 'hybrid' });
    expect(urls[1]).toContain('remote_type=eq.hybrid');
  });
  it('labels hybrid on its own, never as remote or on-site', async () => {
    const { workLabel } = await import('@/lib/format');
    expect(workLabel({ remote_type: 'hybrid', employment_type: 'full_time' })).toBe('Hybrid');
    expect(workLabel({ remote_type: 'remote_regions' })).toBe('Remote');
    expect(workLabel({ remote_type: 'onsite', employment_type: 'full_time' })).toBe('Full-time · On-site');
    expect(workLabel({ remote_type: 'fully_remote', employment_type: 'part_time' })).toBe('Part-time · Remote');
  });
});

describe('job description sections', () => {
  it('keeps only sections the AI found, and shows them under the four headings', async () => {
    const { sectionsOrNull } = await import('@core/merge.js');
    expect(sectionsOrNull({ about_company: ' ', responsibilities: [], requirements: [], offer: [] })).toBeNull();
    const s = sectionsOrNull({ about_company: 'One Acre Fund supplies smallholder farmers.', responsibilities: ['Lead field teams', ''], requirements: ["Bachelor's degree"], offer: [] });
    expect(s.responsibilities).toEqual(['Lead field teams']);
    const { default: DescriptionSections } = await import('@/components/DescriptionSections');
    const html = renderToString(<DescriptionSections sections={s} organization="One Acre Fund" />);
    expect(html).toContain('About One Acre Fund');
    expect(html).toContain('What you will be doing');
    expect(html).toContain('What we are looking for');
    expect(html).not.toContain('What we offer');
    expect(html).toContain('does not list pay or benefits');
  });
});
