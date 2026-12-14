// Reminders and alerts (hourly notification job) against a small fake database.
import { beforeAll, describe, expect, it } from 'vitest';

let savedSearchAlerts, personalReminders, adminAlerts;
beforeAll(async () => {
  globalThis.Deno ??= { env: { get: () => undefined } }; // the Edge Function helpers read Deno.env at import time
  ({ savedSearchAlerts, personalReminders, adminAlerts } = await import('../../supabase/functions/_shared/jobs/notify.js'));
});

/** Chainable fake of the Supabase client: every filter returns the builder; awaiting it resolves the table rows. */
function fakeDb(tables, rpc = {}) {
  const writes = [];
  const builder = (table, op = 'select', payload = null) => {
    const b = {
      select: () => b, eq: () => b, neq: () => b, lte: () => b, gte: () => b, is: () => b, not: () => b, in: () => b, limit: () => b, order: () => b,
      update: (p) => builder(table, 'update', p), upsert: (p) => builder(table, 'upsert', p), insert: (p) => builder(table, 'insert', p),
      then: (resolve) => {
        if (op !== 'select') writes.push({ table, op, payload });
        return resolve({ data: op === 'select' ? tables[table] ?? [] : null, error: null });
      },
    };
    return b;
  };
  return { writes, from: (t) => builder(t), rpc: async (name) => ({ data: typeof rpc[name] === 'function' ? rpc[name]() : rpc[name] ?? null, error: null }) };
}
const user = { id: 'u1', time_zone: 'UTC', email: 'a@x.test' };
const prefs = new Map([['u1', { notifications: { digest_hour: 9 } }]]);
const at = (h) => new Date(`2026-12-14T${String(h).padStart(2, '0')}:10:00Z`); // a Monday

describe('saved-search alerts', () => {
  const search = (alert) => ({ id: 's1', user_id: 'u1', name: 'Data jobs', type: 'job', query: { q: 'data' }, alert, created_at: '2026-12-01T00:00:00Z', last_alerted_at: '2026-12-13T09:00:00Z' });
  const rows = [{ id: 'o1', title: 'Data Analyst', organization: 'Acme', deadline: null, score: 80 }];
  it('daily alerts fire at the digest hour only, with the new results', async () => {
    const early = fakeDb({ saved_searches: [search('daily')] }, { search_opportunities: rows });
    expect((await savedSearchAlerts(early, [user], prefs, at(8))).saved_search_alerts).toBe(0);
    const db = fakeDb({ saved_searches: [search('daily')] }, { search_opportunities: rows });
    expect((await savedSearchAlerts(db, [user], prefs, at(9))).saved_search_alerts).toBe(1);
    const note = db.writes.find((w) => w.table === 'notifications').payload;
    expect(note[0]).toMatchObject({ type: 'saved_search', title: '1 new result for "Data jobs"' });
    expect(db.writes.some((w) => w.table === 'saved_searches' && w.op === 'update')).toBe(true);
  });
  it('instant alerts fire every hour; nothing is sent when there are no new results', async () => {
    expect((await savedSearchAlerts(fakeDb({ saved_searches: [search('instant')] }, { search_opportunities: rows }), [user], prefs, at(14))).saved_search_alerts).toBe(1);
    expect((await savedSearchAlerts(fakeDb({ saved_searches: [search('instant')] }, { search_opportunities: [] }), [user], prefs, at(14))).saved_search_alerts).toBe(0);
  });
});

describe('personal reminders', () => {
  it('sends "remind me" for open listings, clears it, and handles note follow-ups and interviews', async () => {
    const db = fakeDb({
      matches: [{ id: 'm1', user_id: 'u1', remind_at: '2026-12-14T08:00:00Z', opportunity: { id: 'o1', title: 'Analyst', organization: 'Acme', status: 'open' } },
        { id: 'm2', user_id: 'u1', remind_at: '2026-12-14T08:00:00Z', opportunity: { id: 'o2', title: 'Closed', organization: 'B', status: 'expired' } }],
      application_notes: [{ id: 'n1', user_id: 'u1', application_id: 'a1', kind: 'follow_up', body: 'Email the recruiter', due_at: '2026-12-14T07:00:00Z' },
        { id: 'n2', user_id: 'u1', application_id: 'a1', kind: 'interview', body: 'Interview with Acme', due_at: '2026-12-15T08:00:00Z' },
        { id: 'n3', user_id: 'u1', application_id: 'a1', kind: 'follow_up', body: 'Later', due_at: '2026-12-14T20:00:00Z' }],
    });
    const r = await personalReminders(db, prefs, at(10));
    expect(r.reminders).toBe(3); // m1, n1 (due), n2 (interview within 24 h); m2 is expired, n3 not due yet
    const titles = db.writes.filter((w) => w.table === 'notifications').flatMap((w) => w.payload.map((p) => p.title));
    expect(titles).toEqual(expect.arrayContaining(['Reminder: Analyst · Acme', 'Follow-up due', 'Interview within 24 hours']));
    expect(db.writes.filter((w) => w.table === 'matches' && w.op === 'update').length).toBe(2); // both reminders cleared
  });
});

describe('admin alerts', () => {
  it('alerts admins when submissions fail above 5% or jobs run close to the time limit', async () => {
    const db = fakeDb({ users: [{ id: 'admin1' }] }, { monitoring_summary: { submissions_ok: 18, submissions_failed: 2, submission_error_rate: 0.1, jobs: [{ fn: 'process-queue', near_timeout: 1, errors: 0, max_ms: 131000 }] } });
    expect((await adminAlerts(db, at(10))).admin_alerts).toBe(2);
    const body = db.writes.find((w) => w.table === 'notifications').payload[0].body;
    expect(body).toMatch(/Submission error rate 10\.0%/);
    expect(body).toMatch(/process-queue: 1 run\(s\) near the time limit/);
  });
  it('stays quiet when healthy or when there are too few sends to judge', async () => {
    const quiet = fakeDb({ users: [{ id: 'admin1' }] }, { monitoring_summary: { submissions_ok: 3, submissions_failed: 1, submission_error_rate: 0.25, jobs: [] } });
    expect((await adminAlerts(quiet, at(10))).admin_alerts).toBe(0);
  });
});
