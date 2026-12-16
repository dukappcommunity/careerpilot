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
