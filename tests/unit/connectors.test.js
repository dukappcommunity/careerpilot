// Contract tests on recorded fixtures (tests/fixtures/*, recorded 2026-12-14 from the public APIs).
// If a source changes its format these fail loudly instead of ingesting garbage.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { normalizedListingSchema } from '@core/schemas.js';
import { CONNECTORS, getConnector } from '../../supabase/functions/_shared/connectors/index.js';
import { getJson, remoteTypeFrom, salaryFrom, timezonesFrom } from '../../supabase/functions/_shared/connectors/common.js';

const fixture = (f) => JSON.parse(readFileSync(`${process.cwd()}/tests/fixtures/${f}`, 'utf8'));
const fakeFetch = (body, { status = 200, headers = {} } = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }));

const cases = [
  ['greenhouse', 'greenhouse_gitlab.json', { key: 'greenhouse:gitlab', name: 'GitLab (Greenhouse board)', config: { board: 'gitlab' } }],
  ['lever', 'lever_leverdemo.json', { key: 'lever:leverdemo', name: 'Lever Demo', config: { site: 'leverdemo', company: 'Lever Demo' } }],
  ['remotive', 'remotive.json', { key: 'remotive', name: 'Remotive', config: { limit: 3 } }],
];

describe.each(cases)('%s connector', (name, file, source) => {
  const c = getConnector(name);
  it('implements the contract', () => {
    expect(typeof c.fetch).toBe('function');
    expect(typeof c.normalize).toBe('function');
    expect(typeof c.applyRoute).toBe('function');
    expect(c.meta.accessMethod).toBe('official_api');
  });
  it('fetches and normalizes every recorded item into the common schema', async () => {
    const data = fixture(file);
    const ctx = { source, fetch: fakeFetch(data, { headers: { etag: 'W/"abc"' } }) };
    const out = await c.fetch(ctx, null);
    expect(out.items.length).toBeGreaterThan(0);
    expect(out.etag).toBe('W/"abc"');
    for (const raw of out.items) {
      const n = normalizedListingSchema.parse(c.normalize(raw, source));
      expect(n.title.length).toBeGreaterThan(0);
      expect(n.organization.length).toBeGreaterThan(0);
      expect(n.source_url).toMatch(/^https:\/\//);
      expect(n.description_md).not.toMatch(/<script|<\/?(div|p|span)\b/i);
      expect(n.apply_routes).toEqual(expect.arrayContaining(['link']));
    }
  });
  it('sends conditional requests and handles 304', async () => {
    const f = vi.fn(async () => new Response(null, { status: 304 }));
    const out = await c.fetch({ source: { ...source, etag: 'W/"abc"' }, fetch: f }, null);
    expect(out.notModified).toBe(true);
    expect(f.mock.calls[0][1].headers['If-None-Match']).toBe('W/"abc"');
  });
});

describe('connector registry', () => {
  it('has no LinkedIn / Indeed / Glassdoor scrapers', () => expect(Object.keys(CONNECTORS).some((k) => /linkedin|indeed|glassdoor/i.test(k))).toBe(false));
  it('rejects unknown connectors', () => expect(() => getConnector('nope')).toThrow());
  it('validates board names (no URL injection)', async () => {
    await expect(CONNECTORS.greenhouse.fetch({ source: { config: { board: '../x?y' } } })).rejects.toThrow(/invalid/);
  });
  it('API apply route only when the employer authorized it', () => {
    expect(CONNECTORS.greenhouse.applyRoute(null, { config: {} })).toEqual(['link']);
    expect(CONNECTORS.lever.applyRoute(null, { config: { apply_api_authorized: true } })).toContain('api');
  });
});

describe('http helper', () => {
  it('backs off on 429 then succeeds', async () => {
    let n = 0;
    const f = vi.fn(async () => (++n === 1 ? new Response('', { status: 429, headers: { 'retry-after': '0' } }) : new Response('{"ok":1}', { status: 200 })));
    const r = await getJson({ fetch: f, backoffBaseMs: 1 }, 'https://x.test');
    expect(r.data).toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('stops on 403 (never bypasses blocks)', async () => {
    const f = vi.fn(async () => new Response('', { status: 403 }));
    await expect(getJson({ fetch: f, backoffBaseMs: 1 }, 'https://x.test')).rejects.toThrow('HTTP 403');
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('field parsers', () => {
  it('remote type', () => {
    expect(remoteTypeFrom('Remote')).toBe('fully_remote');
    expect(remoteTypeFrom('Remote, EMEA')).toBe('remote_regions');
    expect(remoteTypeFrom('Hybrid - Berlin')).toBe('hybrid');
    expect(remoteTypeFrom('Kigali')).toBe('onsite');
  });
  it('time zone ranges', () => expect(timezonesFrom('UTC-1 to UTC+2')).toEqual(['UTC-1', 'UTC+0', 'UTC+1', 'UTC+2']));
  it('salary strings', () => {
    expect(salaryFrom('$60k - $80k')).toEqual({ min: 60000, max: 80000, currency: 'USD', period: 'year' });
    expect(salaryFrom('€25 - €35 per hour')).toMatchObject({ min: 25, max: 35, currency: 'EUR', period: 'hour' });
  });
});

describe('live per-listing details (descriptions are fetched, never stored)', () => {
  const gh = { key: 'greenhouse:gitlab', name: 'GitLab', connector: 'greenhouse', config: { board: 'gitlab' } };
  it('greenhouse fetchOne returns the live job, null when gone, and refuses bad references', async () => {
    const job = fixture('greenhouse_gitlab.json').jobs[0];
    const ok = await CONNECTORS.greenhouse.fetchOne({ source: gh, fetch: fakeFetch(job) }, String(job.id));
    expect(CONNECTORS.greenhouse.normalize(ok, gh).description_md.length).toBeGreaterThan(50);
    const gone = await CONNECTORS.greenhouse.fetchOne({ source: gh, fetch: fakeFetch({}, { status: 404 }) }, '123');
    expect(gone).toBeNull();
    await expect(CONNECTORS.greenhouse.fetchOne({ source: gh, fetch: fakeFetch(job) }, '../x')).rejects.toThrow(/Invalid/);
  });
  it('remotive has no per-item endpoint (max 4 calls a day): the app links to the original page', () => {
    expect(CONNECTORS.remotive.fetchOne).toBeUndefined();
  });

  const fakeAdmin = (source, updates) => ({
    from: (table) => {
      const q = {
        select: () => q, eq: () => q,
        maybeSingle: async () => ({ data: table === 'sources' ? source : null }),
        update: (patch) => ({ eq: async (_c, id) => updates.push({ table, id, patch }) }),
      };
      return q;
    },
  });
  it('fetchLive marks a cached listing closed when its source no longer lists it', async () => {
    const { fetchLive } = await import('../../supabase/functions/_shared/jobs/live.js');
    const updates = [];
    const orig = globalThis.fetch;
    globalThis.fetch = fakeFetch({}, { status: 404 });
    try {
      const r = await fetchLive(fakeAdmin(gh, updates), { sourceKey: 'greenhouse:gitlab', externalId: '42', opportunityId: 'o1' });
      expect(r.available).toBe(false);
      expect(updates[0]).toMatchObject({ table: 'opportunities', id: 'o1', patch: { status: 'closed' } });
    } finally {
      globalThis.fetch = orig;
    }
  });
  it('fetchLive reports "unknown" for sources without a per-item endpoint', async () => {
    const { fetchLive } = await import('../../supabase/functions/_shared/jobs/live.js');
    const r = await fetchLive(fakeAdmin({ key: 'remotive', connector: 'remotive', config: {} }, []), { sourceKey: 'remotive', externalId: '1' });
    expect(r.available).toBeNull();
  });
});
