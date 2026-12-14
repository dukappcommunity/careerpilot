// Edge cases across the core modules: scholarship scoring, degree requirements, normalizer variants,
// readiness validation, merge rules, dedupe hashing and small helpers.
import { describe, expect, it } from 'vitest';
import { applyFeedback, highestDegree, scoreMatch } from '@core/scoring.js';
import { contentHash, dedupeBatch } from '@core/dedupe.js';
import { readinessCheck, defaultForm, docTypeFor, GMAIL_ATTACHMENT_LIMIT } from '@core/readiness.js';
import { mergeExtraction } from '@core/merge.js';
import { formatMoney, convertAmount, convertPeriod } from '@core/currency.js';
import { googleCalendarLink } from '@core/ics.js';
import { profileStrength } from '@core/profile-strength.js';
import { normalize as remotive } from '../../supabase/functions/_shared/connectors/remotive.js';
import * as lever from '../../supabase/functions/_shared/connectors/lever.js';
import * as greenhouse from '../../supabase/functions/_shared/connectors/greenhouse.js';
import { categoryFrom, employmentTypeFrom, isoOrNull, salaryFrom } from '../../supabase/functions/_shared/connectors/common.js';

const NOW = new Date('2026-12-14T12:00:00Z');

describe('scholarship scoring', () => {
  const ctx = {
    profile: { education: [{ institution: 'UR', level: 'bachelors', field: 'Data Science' }], experience: [], skills: [{ name: 'python' }] },
    preferences: { scholarship: { degree_levels: ['masters'], countries: ['GB'], citizenships: [], gpa: 3.5, fields: ['statistics'] } },
    similarity: 0.7,
  };
  const sch = { type: 'scholarship', status: 'open', title: 'MSc Data Science', organization: 'Uni', category: 'scholarships', degree_levels: ['masters'], fields_of_study: ['data science'],
    host_country: 'GB', funding_type: 'full', eligibility: { citizenships: ['RW'], min_gpa: 3.0 }, deadline: '2027-03-01', posted_at: '2026-12-13' };
  it('explains field, level, country and funding fit', () => {
    const m = scoreMatch(ctx, sch, NOW);
    expect(m.score).toBeGreaterThan(60);
    expect(m.reasons.join(' ')).toMatch(/field of study|degree qualifies|country you prefer|Fully funded/);
    expect(m.gaps.some((g) => g.field === 'preferences.citizenships')).toBe(true);
  });
  it('penalises a missing prior degree and a low grade', () => {
    const weak = scoreMatch({ ...ctx, profile: { ...ctx.profile, education: [{ institution: 'X', level: 'diploma', field: 'Art' }] }, preferences: { scholarship: { ...ctx.preferences.scholarship, gpa: 2.0 } } }, sch, NOW);
    expect(weak.score).toBeLessThan(scoreMatch(ctx, sch, NOW).score);
    expect(weak.gaps.some((g) => /Minimum grade/.test(g.text))).toBe(true);
  });
  it('partial funding and other countries score lower', () => {
    expect(scoreMatch(ctx, { ...sch, funding_type: 'partial', host_country: 'US' }, NOW).score).toBeLessThan(scoreMatch(ctx, sch, NOW).score);
  });
});

describe('job degree requirements and preferences', () => {
  const base = { type: 'job', status: 'open', title: 'Analyst', organization: 'A', category: 'data', skills: [], posted_at: '2026-11-01', deadline: '2026-12-15T00:00:00Z', remote_type: 'hybrid' };
  it('asks for a degree the profile lacks', () => {
    const m = scoreMatch({ profile: { education: [] }, preferences: {} }, { ...base, requirements: ["Bachelor's degree in statistics"] }, NOW);
    expect(m.gaps.some((g) => g.field === 'education')).toBe(true);
  });
  it('a master’s requirement is met by a master’s', () => {
    const p = { education: [{ institution: 'X', level: 'masters' }] };
    const m = scoreMatch({ profile: p, preferences: { job: { categories: ['data'], employment_types: ['contract'], min_salary: 1 } } }, { ...base, requirements: ['MSc required'], employment_type: 'full_time' }, NOW);
    expect(m.breakdown.education.value).toBe(1);
  });
  it('deadlines within 2 days lower freshness; unknown seniority is neutral', () => {
    const m = scoreMatch({ profile: {}, preferences: {} }, base, NOW);
    expect(m.breakdown.freshness.value).toBeLessThan(0.5);
    expect(m.breakdown.experience.value).toBe(0.6);
  });
  it('highest degree and feedback branches', () => {
    expect(highestDegree([{ level: 'bachelors' }, { level: 'phd' }, { level: 'masters' }])).toBe('phd');
    const p = applyFeedback({}, { type: 'job', organization: 'Z' }, 'wrong_level');
    expect(p.personal_weights.job.experience).toBeCloseTo(1.1);
    expect(applyFeedback({}, base, 'not_interested').personal_weights.job.interests).toBeCloseTo(1.15);
    expect(applyFeedback({}, { type: 'scholarship' }, 'company').job).toBeUndefined();
  });
});

describe('connector normalizer variants', () => {
  it('remotive: worldwide vs region-limited, salary, category mapping', () => {
    const r = remotive({ id: 1, url: 'https://remotive.com/j/1', title: 'Support Lead', company_name: 'Co', category: 'Customer Service', candidate_required_location: 'UTC-1 to UTC+2', salary: '$40k - $50k', job_type: 'full_time', publication_date: '2026-12-01T00:00:00', tags: ['zendesk'], description: '<p>Hi</p>' });
    expect(r).toMatchObject({ remote_type: 'remote_regions', category: 'support', salary_min: 40000, salary_period: 'year', employment_type: 'full_time' });
    expect(r.allowed_timezones).toContain('UTC+0');
    const w = remotive({ id: 2, url: 'https://remotive.com/j/2', title: 'Writer', company_name: 'Co', category: 'Writing', candidate_required_location: 'Worldwide', salary: '', job_type: 'other', description: '' });
    expect(w).toMatchObject({ remote_type: 'fully_remote', category: 'media', salary_min: null, salary_period: null, employment_type: null, locations: ['Worldwide'] });
  });
  it('lever: workplace types and salary intervals', () => {
    const src = { name: 'Lever Co', config: { site: 'co' } };
    const raw = { id: 'abc', text: 'Engineer', hostedUrl: 'https://jobs.lever.co/co/abc', categories: { location: 'Berlin', commitment: 'Contract' }, createdAt: 1765000000000, salaryRange: { min: 50, max: 70, currency: 'EUR', interval: 'per-hour-wage' } };
    expect(lever.normalize({ ...raw, workplaceType: 'remote' }, src)).toMatchObject({ remote_type: 'fully_remote', salary_period: 'hour', employment_type: 'contract', application_url: raw.hostedUrl });
    expect(lever.normalize({ ...raw, workplaceType: 'hybrid' }, src).remote_type).toBe('hybrid');
    expect(lever.normalize({ ...raw, workplaceType: 'onsite', salaryRange: undefined }, src)).toMatchObject({ remote_type: 'onsite', salary_min: null });
  });
  it('fetchOne rejects unknown boards before calling out', async () => {
    await expect(lever.fetchOne({ source: { config: {} } }, 'abcdef12')).rejects.toThrow(/Invalid/);
    await expect(greenhouse.fetchOne({ source: { config: { board: 'x' } } }, 'abc')).rejects.toThrow(/Invalid/);
  });
  it('common parsers', () => {
    expect(employmentTypeFrom('Part-time')).toBe('part_time');
    expect(employmentTypeFrom(null)).toBeNull();
    expect(categoryFrom('Account Executive')).toBe('sales');
    expect(categoryFrom('Gardener')).toBe('other');
    expect(isoOrNull('not a date')).toBeNull();
    expect(isoOrNull(0)).toBe('1970-01-01T00:00:00.000Z');
    expect(salaryFrom('£3,000 per month')).toMatchObject({ currency: 'GBP', period: 'month', min: 3000 });
    expect(salaryFrom('Competitive')).toMatchObject({ min: null });
  });
});

describe('readiness validation', () => {
  const user = { full_name: 'Ama Owusu', email: 'ama@example.com' };
  it('fills names, links and answer-bank values; validates every type', () => {
    const r = readinessCheck({
      form: [
        { key: 'first_name', label: 'First', type: 'text', required: true },
        { key: 'last_name', label: 'Last', type: 'text', required: true },
        { key: 'github', label: 'GitHub', type: 'url', required: true },
        { key: 'start_date', label: 'Start', type: 'date', required: true },
        { key: 'email', label: 'Email', type: 'email', required: true },
        { key: 'notice_period', label: 'Notice', type: 'text', required: true, max_chars: 5 },
        { key: 'optional_q', label: 'Optional', type: 'text', required: false },
      ],
      profile: {}, user: { ...user, email: 'bad-email' },
      links: [{ type: 'github', url: 'https://github.com/ama', status: 'ok' }],
      answers: [{ question_key: 'start_date', answer: '01/02/2027' }, { question_key: 'notice_period', answer: 'one month' }],
      route: 'api',
    });
    const by = Object.fromEntries(r.fields.map((f) => [f.key, f]));
    expect([by.first_name.value, by.last_name.value, by.github.value]).toEqual(['Ama', 'Owusu', 'https://github.com/ama']);
    expect(r.missing.map((m) => m.key).sort()).toEqual(['email', 'notice_period', 'start_date']);
    expect(by.optional_q.state).toBe('missing');
  });
  it('blocks expired documents and oversized email attachments', () => {
    const big = { id: 'd1', type: 'resume', file_name: 'cv.pdf', mime: 'application/pdf', size_bytes: GMAIL_ATTACHMENT_LIMIT + 1, scan_status: 'clean' };
    const r = readinessCheck({ form: [{ key: 'resume', label: 'CV', type: 'file', doc_type: 'resume', required: true }], user, documents: [big], route: 'email' });
    expect(r.missing.map((m) => m.key)).toContain('attachments');
    const exp = readinessCheck({ form: [{ key: 'passport', label: 'Passport', type: 'file', doc_type: 'passport', required: true }], user, documents: [{ ...big, type: 'passport', size_bytes: 10, expires_at: '2020-01-01' }], route: 'manual' });
    expect(exp.missing[0].reason).toMatch(/expired/);
  });
  it('maps document names and builds forms per route', () => {
    expect(docTypeFor('Recommendation letter')).toBe('recommendation');
    expect(docTypeFor('something else')).toBeNull();
    expect(defaultForm({}, 'api').find((f) => f.key === 'phone').required).toBe(true);
    expect(defaultForm({ required_documents: ['essay'] }, 'manual').some((f) => f.key === 'essay' && f.type === 'textarea')).toBe(true);
  });
});

describe('merge, dedupe and helpers', () => {
  const x = {
    category: 'data', summary: 'S', skills: [], preferred_skills: [], requirements: [], seniority: 'mid', min_years_experience: 2, employment_type: 'contract',
    remote_type: 'fully_remote', allowed_timezones: ['UTC+1'], eligible_countries: [], languages: [], salary: { min: 10, max: 20, currency: 'EUR', period: 'hour' },
    visa_sponsorship: true, deadline: '2027-02-01', apply_email: 'Jobs@Co.example', apply_instructions: null, degree_levels: ['masters'], fields_of_study: [],
    host_country: 'gb', host_institution: null, funding_type: 'full',
    coverage: { tuition: true, stipend_amount: 1000, stipend_currency: 'GBP', stipend_period: 'month', travel: null, insurance: null, housing: null },
    eligibility: { citizenships: ['rw'], min_age: null, max_age: 30, min_gpa: null, work_experience_years: null, ielts: 6.5, toefl: null }, required_documents: [], number_of_awards: 3, ai_essay_policy: null, unverifiable: [],
  };
  it('fills gaps from the LLM when the connector has none', () => {
    const m = mergeExtraction({ skills: [] }, x, 'send to jobs@co.example');
    expect(m).toMatchObject({ apply_email: 'jobs@co.example', host_country: 'GB', salary_period: 'hour', employment_type: 'contract', allowed_timezones: ['UTC+1'] });
    expect(m.coverage.stipend).toEqual({ amount: 1000, currency: 'GBP', period: 'month' });
    expect(m.eligibility.citizenships).toEqual(['RW']);
    expect(m.deadline).toBe(new Date('2027-02-01').toISOString());
    expect(mergeExtraction({}, null, '')).toEqual({});
  });
  it('content hash changes with content; batch dedupe keeps the first', async () => {
    const a = { type: 'job', title: 'A', organization: 'O', locations: [] };
    expect(await contentHash(a)).not.toBe(await contentHash({ ...a, title: 'B' }));
    expect(dedupeBatch([a, { ...a }, { ...a, title: 'B' }]).length).toBe(2);
  });
  it('currency and calendar helpers', () => {
    expect(formatMoney(null)).toBeNull();
    expect(formatMoney(1234567, 'USD')).toMatch(/1\.2M/);
    expect(formatMoney(12, 'XYZ1')).toBe('12 XYZ1');
    expect(convertAmount(null, 'USD', 'EUR', {})).toBeNull();
    expect(convertPeriod(null)).toBeNull();
    expect(googleCalendarLink({ title: 'Deadline X', start: '2027-01-01T10:00:00Z', url: 'https://x' })).toMatch(/^https:\/\/calendar\.google\.com\/.*Deadline/);
  });
  it('a complete profile scores 100 with nothing left to do', () => {
    const full = profileStrength({
      profile: { confirmed_sections: ['contact', 'experience', 'education'], data: { skills: Array.from({ length: 8 }, (_, i) => ({ name: `s${i}` })), experience: [{ achievements: ['a', 'b'] }], education: [{}], languages: [{}] } },
      documents: [{ type: 'resume' }], links: [{}], preferences: { job: { target_titles: ['x'] }, work_authorization: { authorized_countries: ['RW'] } },
      answers: Array.from({ length: 4 }, () => ({ answer: 'y' })),
    });
    expect(full).toEqual({ score: 100, next: [] });
  });
});
