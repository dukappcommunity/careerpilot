// New sources: contract tests on fixtures. Ashby, SmartRecruiters, Remote OK and Arbeitnow were recorded from the
// live public APIs on 2026-12-16; Workable and ReliefWeb follow their documented formats (ReliefWeb needs an
// approved appname, and Workable throttled recording).
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { normalizedListingSchema } from '@core/schemas.js';
import { getConnector } from '../../supabase/functions/_shared/connectors/index.js';
import { buildUrl } from '../../supabase/functions/_shared/connectors/reliefweb.js';
import { canonicalUrl, inScope, regionRank } from '../../supabase/functions/_shared/core/region.js';

// eslint-disable-next-line security/detect-non-literal-fs-filename
const fixture = (f) => JSON.parse(readFileSync(`${process.cwd()}/tests/fixtures/${f}`, 'utf8'));
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const cases = [
  ['ashby', { key: 'ashby:idinsight', name: 'IDinsight (Ashby board)', config: { board: 'idinsight', company: 'IDinsight' } }, () => json(fixture('ashby_idinsight.json'))],
  ['smartrecruiters', { key: 'smartrecruiters:palmpay', name: 'PalmPay', config: { company_id: 'PalmPay' } },
    (url) => json(fixture(/postings\/\d+/.test(url) ? 'smartrecruiters_palmpay_posting.json' : 'smartrecruiters_palmpay_list.json'))],
  ['workable', { key: 'workable:kuda', name: 'Kuda (Workable)', config: { account: 'kuda' } }, () => json(fixture('workable_kuda.json'))],
  ['reliefweb', { key: 'reliefweb:eastafrica', name: 'ReliefWeb', config: { appname: 'careerpilot-test' } }, () => json(fixture('reliefweb_jobs.json'))],
  ['remoteok', { key: 'remoteok', name: 'Remote OK', config: {} }, () => json(fixture('remoteok.json'))],
  ['arbeitnow', { key: 'arbeitnow', name: 'Arbeitnow', config: { pages: 1 } }, () => json(fixture('arbeitnow.json'))],
];

describe.each(cases)('%s connector', (name, source, respond) => {
  const c = getConnector(name);
  it('fetches and normalizes every item into the common schema, with an official https link', async () => {
    const fetch = vi.fn(async (url) => respond(String(url)));
    const out = await c.fetch({ source, fetch, backoffBaseMs: 1 }, null);
    expect(out.items.length).toBeGreaterThan(0);
    for (const raw of out.items) {
      const n = normalizedListingSchema.parse(c.normalize(raw, source));
      expect(n.title.length).toBeGreaterThan(0);
      expect(n.organization.length).toBeGreaterThan(0);
      expect(n.source_url).toMatch(/^https:\/\//);
      expect(n.application_url).toMatch(/^https:\/\//);
      expect(n.description_md).not.toMatch(/<script|<\/?(div|p|span)\b/i);
      expect(n.apply_routes).toEqual(['link']);
    }
  });
});

it('Remote OK: skips the legal notice element and links back to Remote OK', async () => {
  const c = getConnector('remoteok');
  const out = await c.fetch({ source: { config: {} }, fetch: async () => json(fixture('remoteok.json')) });
  expect(out.items.every((j) => j.position)).toBe(true);
  const n = c.normalize(out.items[0]);
  expect(n.source_url).toMatch(/remoteok\.com/i);
  expect(n.application_url).toBe(n.source_url);
});

it('ReliefWeb: needs an approved appname and asks for Rwanda and East Africa by default', () => {
  expect(() => buildUrl({})).toThrow(/appname/);
  const url = new URL(buildUrl({ appname: 'careerpilot-test' }));
  expect(url.searchParams.get('appname')).toBe('careerpilot-test');
  expect(url.searchParams.getAll('filter[value][]')).toEqual(expect.arrayContaining(['RWA', 'KEN', 'UGA']));
  const n = getConnector('reliefweb').normalize(fixture('reliefweb_jobs.json').data[0]);
  expect(n.organization).toBe('World Food Programme');
  expect(n.locations).toEqual(['Kigali, Rwanda']);
  expect(n.deadline).toBe('2027-01-05T00:00:00.000Z');
  expect(getConnector('reliefweb').normalize(fixture('reliefweb_jobs.json').data[1]).employment_type).toBe('internship');
});

describe('official pages', () => {
  const c = getConnector('official_pages');
  const source = { config: { review_new: true, pages: [
    { url: 'https://scholarship.example.org/programme/', title: 'Example Scholars Program', organization: 'Example Foundation' },
    { url: 'https://gone.example.org/old/', title: 'Old programme', organization: 'Gone Org' },
    { url: 'https://private.example.org/apply/', title: 'Blocked programme', organization: 'Private Org' },
  ] } };
  const fetch = vi.fn(async (url) => {
    if (url === 'https://private.example.org/robots.txt') return new Response('User-agent: *\nDisallow: /', { status: 200 });
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    if (url.startsWith('https://gone.')) return new Response('Not found', { status: 404 });
    if (url.startsWith('https://private.')) throw new Error('must not fetch a disallowed page');
    return new Response('<html><nav>Menu</nav><main><h1>Example Scholars Program</h1><p>Deadline: 1 March 2027. Open to African citizens.</p><script>x()</script></main><footer>©</footer></html>', { status: 200 });
  });

  it('reads allowed pages, respects robots.txt, and lets removed pages close', async () => {
    const out = await c.fetch({ source, fetch });
    expect(out.items).toHaveLength(1);
    // The removed page (404) is missing from allIds, so its listing closes; the robots-blocked one is kept as is.
    expect(out.allIds).toHaveLength(2);
    expect(fetch).not.toHaveBeenCalledWith('https://private.example.org/apply/', expect.anything());
    const n = normalizedListingSchema.parse(c.normalize(out.items[0]));
    expect(n.type).toBe('scholarship');
    expect(n.source_url).toBe('https://scholarship.example.org/programme/');
    expect(n.description_md).toContain('Deadline: 1 March 2027');
    expect(n.description_md).not.toMatch(/Menu|x\(\)/);
  });
});

describe('region ranking and scope', () => {
  it('puts Rwanda first, then East Africa, then Africa and roles open worldwide', () => {
    expect(regionRank({ locations: ['Kigali, Rwanda'] })).toBe(3);
    expect(regionRank({ locations: ['Nairobi, Kenya'] })).toBe(2);
    expect(regionRank({ locations: ['Lagos, Nigeria'] })).toBe(1);
    expect(regionRank({ locations: ['Worldwide'], remote_type: 'fully_remote' })).toBe(1);
    expect(regionRank({ eligible_countries: ['Rwanda', 'Uganda'] })).toBe(3);
    expect(regionRank({ locations: ['South San Francisco, California, USA'], remote_type: 'onsite' })).toBe(0);
  });
  it('keeps only Africa and remote roles when a source is scoped', () => {
    expect(inScope({ locations: ['South San Francisco, California, USA'], remote_type: 'onsite' }, 'africa_or_remote')).toBe(false);
    expect(inScope({ locations: ['Kigali, Rwanda'], remote_type: 'onsite' }, 'africa_or_remote')).toBe(true);
    expect(inScope({ locations: ['Remote'], remote_type: 'fully_remote' }, 'africa_or_remote')).toBe(true);
    expect(inScope({ locations: ['Berlin'], remote_type: 'onsite' }, 'remote')).toBe(false);
    expect(inScope({ locations: ['Berlin'], remote_type: 'onsite' }, undefined)).toBe(true);
  });
  it('treats the same apply page with tracking parameters as one link', () => {
    expect(canonicalUrl('https://www.Example.org/jobs/1/?utm_source=x&gh_src=y#apply')).toBe(canonicalUrl('https://example.org/jobs/1'));
    expect(canonicalUrl('https://example.org/jobs/1?id=2')).not.toBe(canonicalUrl('https://example.org/jobs/1?id=3'));
  });
});

// Recorded 2026-12-16 from the live public endpoints (UNDP on Oracle Recruiting, UN Careers, KigaliStore).
const text = (f) => readFileSync(`${process.cwd()}/tests/fixtures/${f}`, 'utf8'); // eslint-disable-line security/detect-non-literal-fs-filename

describe('official NGO / UN portals', () => {
  it('Oracle Recruiting (UNDP): keeps Africa roles when scoped, with description, deadline and the official job page', async () => {
    const list = fixture('oracle_undp_list.json');
    const details = fixture('oracle_undp_details.json');
    const fetch = vi.fn(async (url) => {
      const id = decodeURIComponent(String(url)).match(/Id="(\d+)"/)?.[1];
      return json(id ? details[id] : list);
    });
    const source = { name: 'UNDP', config: { host: 'estm.fa.em2.oraclecloud.com', site: 'CX_1', company: 'UNDP', scope: 'africa_or_remote' } };
    const c = getConnector('oracle_hcm');
    const out = await c.fetch({ source, fetch, backoffBaseMs: 1 });
    expect(out.items).toHaveLength(2); // Addis Ababa and Nairobi; Kuala Lumpur is out of scope
    expect(out.outOfScope).toBe(1);
    expect(out.allIds).toHaveLength(3);
    const n = normalizedListingSchema.parse(c.normalize(out.items[0], source));
    expect(n.organization).toBe('UNDP');
    expect(n.source_url).toMatch(/^https:\/\/estm\.fa\.em2\.oraclecloud\.com\/hcmUI\/CandidateExperience\/en\/sites\/CX_1\/job\/\d+$/);
    expect(n.locations[0]).toMatch(/Ethiopia/);
    expect(n.description_md.length).toBeGreaterThan(50);
    expect(n.deadline).toMatch(/^20\d\d-/);
    await expect(c.fetch({ source: { config: { host: 'evil.example.com', site: 'CX_1' } }, fetch })).rejects.toThrow(/oraclecloud/);
  });

  it('UN Careers: each opening with its UN department, duty station and closing date', async () => {
    const c = getConnector('un_careers');
    const out = await c.fetch({ source: { config: {} }, fetch: async () => json(fixture('un_careers.json')) });
    expect(out.items.length).toBeGreaterThanOrEqual(3);
    const n = normalizedListingSchema.parse(c.normalize(out.items[0]));
    expect(n.organization).toBe('United Nations: Economic Commission for Africa');
    expect(n.locations).toEqual(['Addis Ababa']);
    expect(n.source_url).toMatch(/^https:\/\/careers\.un\.org\/jobSearchDescription\/\d+\?language=en$/);
    expect(n.deadline).toMatch(/^20\d\d-/);
    expect(regionRank(n)).toBe(2);
  });

  it('JobPosting pages from a sitemap (KigaliStore): new job pages only, employer and deadline from the markup', async () => {
    const c = getConnector('jsonld_sitemap');
    const fetched = [];
    const fetch = vi.fn(async (url) => {
      fetched.push(String(url));
      if (String(url).endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200 });
      if (String(url).endsWith('.xml')) return new Response(text('kigalistore_sitemap.xml'), { status: 200 });
      return new Response(text('kigalistore_job.html'), { status: 200 });
    });
    const source = { name: 'KigaliStore', config: { sitemap: 'https://kigalistore.com/sitemap-opportunities.xml', include: ['/jobs/'], days: 36500, max_new: 10, via: 'KigaliStore' } };
    const out = await c.fetch({ source, fetch, knownIds: [] });
    expect(fetched.some((u) => u.includes('/tender/'))).toBe(false); // only job pages
    expect(out.items.length).toBeGreaterThan(0);
    expect(out.allIds).toBeUndefined(); // the sitemap keeps old pages: absence never closes a listing
    const n = normalizedListingSchema.parse(c.normalize(out.items[0], source));
    expect(n.organization).toBe('Inades-Formation Rwanda');
    expect(n.locations).toEqual(['Kigali, Rwanda']);
    expect(n.deadline).toBe('2027-01-08T00:00:00.000Z');
    expect(n.employment_type).toBe('full_time');
    expect(n.source_url).toMatch(/^https:\/\/kigalistore\.com\/jobs\//);
    expect(regionRank(n)).toBe(3);
    // A page we already have is not fetched again.
    fetched.length = 0;
    await c.fetch({ source, fetch, knownIds: [new URL(n.source_url).pathname] });
    expect(fetched.filter((u) => u.includes('/jobs/directeur'))).toHaveLength(0);
  });

  it('Workday: rejects hosts that are not Workday career sites', async () => {
    const c = getConnector('workday');
    await expect(c.fetch({ source: { config: { host: 'example.com', tenant: 'x', site: 'y' } }, fetch: vi.fn() })).rejects.toThrow(/myworkdayjobs/);
  });
});

describe('career portal discovery', async () => {
  const { detectPortal, portalsInHtml } = await import('../../supabase/functions/_shared/core/portal.js');
  it('recognizes the official recruitment platforms from their URLs', () => {
    expect(detectPortal('https://job-boards.greenhouse.io/alu/jobs/8239119')).toMatchObject({ connector: 'greenhouse', config: { board: 'alu' } });
    expect(detectPortal('https://estm.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_2003/job/35200/?utm_medium=jobshare')).toMatchObject({ connector: 'oracle_hcm', config: { host: 'estm.fa.em2.oraclecloud.com', site: 'CX_2003' } });
    expect(detectPortal('https://path.wd1.myworkdayjobs.com/External')).toMatchObject({ connector: 'workday', config: { host: 'path.wd1.myworkdayjobs.com', tenant: 'path', site: 'External' } });
    expect(detectPortal('https://gatesfoundation.wd1.myworkdayjobs.com/en-US/Gates?source=x')).toMatchObject({ config: { site: 'Gates' } });
    expect(detectPortal('https://careers.un.org/jobopening?language=en')).toMatchObject({ connector: 'un_careers' });
    expect(detectPortal('https://jobs.lever.co/kepler/abc')).toMatchObject({ connector: 'lever', config: { site: 'kepler' } });
    expect(detectPortal('https://www.example.org/careers')).toBeNull();
  });
  it('finds the portal a careers page links to', () => {
    const html = '<a href="https://fhi.wd1.myworkdayjobs.com/FHI_360_External_Career_Portal">Jobs</a> <a href="https://fhi.wd1.myworkdayjobs.com/FHI_360_External_Career_Portal/job/1">x</a>';
    const found = portalsInHtml(html);
    expect(found).toHaveLength(1);
    expect(found[0].config).toEqual({ host: 'fhi.wd1.myworkdayjobs.com', tenant: 'fhi', site: 'FHI_360_External_Career_Portal' });
  });
});

describe('source and AI failure handling', async () => {
  const { pauseReason } = await import('../../supabase/functions/_shared/jobs/ingest.js');
  const { isUnavailableError } = await import('../../supabase/functions/_shared/llm.js');
  it('pauses a source whose board is gone (3 runs) or that misses a required setting (at once)', () => {
    const notFound = Object.assign(new Error('HTTP 404'), { status: 404 });
    expect(pauseReason(notFound, 2)).toBeNull();
    expect(pauseReason(notFound, 3)).toMatch(/not found/);
    expect(pauseReason(new Error('reliefweb: config.appname missing. Request an appname'), 1)).toMatch(/appname/);
    expect(pauseReason(Object.assign(new Error('HTTP 503'), { status: 503 }), 9)).toBeNull(); // temporary: keep trying
  });
  it('treats "no credits", bad keys and overload as AI unavailable, so listings are saved without AI', () => {
    expect(isUnavailableError({ status: 400, message: '400 Your credit balance is too low to access the Anthropic API.' })).toBe(true);
    expect(isUnavailableError({ status: 401, message: 'invalid x-api-key' })).toBe(true);
    expect(isUnavailableError({ status: 529, message: 'Overloaded' })).toBe(true);
    expect(isUnavailableError({ status: 400, message: 'messages: field required' })).toBe(false);
  });
});
