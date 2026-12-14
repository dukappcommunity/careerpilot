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
