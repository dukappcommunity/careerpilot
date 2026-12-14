import { describe, expect, it } from 'vitest';
import { defaultForm, readinessCheck } from '@core/readiness.js';
import { classifySendError, gate, payloadHash, ruleCovers } from '@core/approval.js';

const user = { id: 'u1', full_name: 'Aline Uwase', email: 'aline@example.com', automation_level: 'approve_each', automation_paused: false };
const profile = { contact: { name: 'Aline Uwase', email: 'aline@example.com', phone: '+250788123456' } };
const resume = { id: 'd1', type: 'resume', file_name: 'cv.pdf', mime: 'application/pdf', size_bytes: 200000, scan_status: 'clean', is_default: true };

describe('readiness check', () => {
  const listing = { required_documents: ['transcript', 'research proposal'] };
  it('lists exactly what is missing', () => {
    const r = readinessCheck({ form: defaultForm(listing, 'manual'), profile, user, documents: [resume], resumeDocumentId: 'd1', route: 'manual' });
    expect(r.ok).toBe(false);
    expect(r.missing.map((m) => m.key)).toEqual(['transcript', 'research proposal']);
    expect(r.fields.find((f) => f.key === 'phone').state).toBe('filled');
  });
  it('marks AI drafts as generated (needs review) and validates limits', () => {
    const form = defaultForm({}, 'email');
    const r = readinessCheck({ form, profile, user, documents: [resume], resumeDocumentId: 'd1', route: 'email', drafts: { email_subject: 'Application', email_body: 'word '.repeat(401) } });
    expect(r.fields.find((f) => f.key === 'email_subject').state).toBe('generated');
    expect(r.missing.find((m) => m.key === 'email_body').reason).toMatch(/400-word limit/);
  });
  it('never auto-fills sensitive questions', () => {
    const form = [{ key: 'disability', label: 'Disability status', type: 'select', required: true }];
    const r = readinessCheck({ form, profile, user, answers: [{ question_key: 'disability', answer: 'No', is_sensitive: false }], route: 'api' });
    expect(r.ok).toBe(false);
    expect(r.fields[0].value).toBeNull();
    expect(r.missing[0].reason).toMatch(/sensitive/);
  });
  it('rejects bad phone formats and wrong file types', () => {
    const r = readinessCheck({
      form: [{ key: 'phone', label: 'Phone', type: 'phone', required: true }, { key: 'resume', label: 'CV', type: 'file', doc_type: 'resume', accept: ['pdf'], required: true }],
      profile: { contact: { phone: '0788 123 456' } }, user,
      documents: [{ ...resume, file_name: 'cv.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], route: 'api',
    });
    expect(r.missing.map((m) => m.key)).toEqual(['phone', 'resume']);
  });
  it('blocks files still being scanned', () => {
    const r = readinessCheck({ form: defaultForm({}, 'manual'), profile, user, documents: [{ ...resume, scan_status: 'pending' }], route: 'manual' });
    expect(r.missing.find((m) => m.key === 'resume').reason).toMatch(/scanned/);
  });
});

describe('approval gate', () => {
  const opportunity = { id: 'o1', type: 'job', status: 'open', organization: 'Acme', category: 'data' };
  const application = { id: 'a1', route: 'email', status: 'ready_for_review', opportunity_id: 'o1', resume_document_id: 'd1', payload: { email: { to: 'jobs@acme.com', subject: 'Hi', body: 'Body' }, fields: [], files: [{ document_id: 'd1' }] } };
  const ready = { ok: true, needsReview: [] };
  const base = { application, opportunity, user, readiness: ready, match: { score: 90 }, connector: 'manual' };

  it('blocks without an approval (default for new users)', async () => {
    const r = await gate(base);
    expect(r.allowed).toBe(false);
    expect(r.reason).toMatch(/No approval/);
  });
  it('allows an approval of this exact payload only', async () => {
    const hash = await payloadHash(application);
    expect((await gate({ ...base, approvals: [{ payload_hash: hash }] })).allowed).toBe(true);
    const edited = { ...application, payload: { ...application.payload, email: { ...application.payload.email, to: 'attacker@evil.com' } } };
    expect((await gate({ ...base, application: edited, approvals: [{ payload_hash: hash }] })).allowed).toBe(false);
  });
  it('an approval is single-use', async () => {
    const hash = await payloadHash(application);
    expect((await gate({ ...base, approvals: [{ payload_hash: hash, used_at: '2026-12-14' }] })).allowed).toBe(false);
  });
  it('fails closed on missing items, manual route, prior submission, closed listing and caps', async () => {
    const hash = await payloadHash(application);
    const ok = { ...base, approvals: [{ payload_hash: hash }] };
    expect((await gate({ ...ok, readiness: { ok: false, missing: [{}] } })).allowed).toBe(false);
    expect((await gate({ ...ok, application: { ...application, route: 'manual' } })).allowed).toBe(false);
    expect((await gate({ ...ok, application: { ...application, status: 'needs_check' } })).allowed).toBe(false);
    expect((await gate({ ...ok, opportunity: { ...opportunity, status: 'closed' } })).allowed).toBe(false);
    expect((await gate({ ...ok, counts: { today: 20 } })).allowed).toBe(false);
    expect((await gate({ ...ok, counts: { employer_week: 3 } })).allowed).toBe(false);
  });

  const rule = { id: 'r1', active: true, daily_cap: 5, scope: { types: ['job'], routes: ['email'], min_score: 85, connectors: [], categories: [], resume_document_id: 'd1' } };
  const ruleUser = { ...user, automation_level: 'rules' };
  it('standing rules apply only inside their scope', async () => {
    expect((await gate({ ...base, user: ruleUser, rules: [rule] })).rule?.id).toBe('r1');
    expect((await gate({ ...base, user: ruleUser, rules: [rule], match: { score: 80 } })).allowed).toBe(false);
    expect((await gate({ ...base, user: ruleUser, rules: [rule], application: { ...application, resume_document_id: 'd2' } })).allowed).toBe(false);
    expect(ruleCovers(rule, { application: { ...application, route: 'api' }, opportunity, match: { score: 99 } }).covered).toBe(false);
  });
  it('the pause-all switch and per-rule caps stop automation', async () => {
    expect((await gate({ ...base, user: { ...ruleUser, automation_paused: true }, rules: [rule] })).allowed).toBe(false);
    expect((await gate({ ...base, user: ruleUser, rules: [rule], counts: { rule_today: { r1: 5 } } })).allowed).toBe(false);
    expect((await gate({ ...base, user: ruleUser, rules: [{ ...rule, active: false }] })).allowed).toBe(false);
  });
  it('rules never send unreviewed AI text', async () => {
    expect((await gate({ ...base, user: ruleUser, rules: [rule], readiness: { ok: true, needsReview: ['email_body'] } })).allowed).toBe(false);
  });
  it('never retries when the outcome is unknown', () => {
    expect(classifySendError({ status: 503 })).toBe('transient');
    expect(classifySendError({ status: 500 })).toBe('unknown');
    expect(classifySendError({ name: 'AbortError' })).toBe('unknown');
    expect(classifySendError({ status: 400 })).toBe('permanent');
    expect(classifySendError({ status: 401 })).toBe('auth');
  });
});
