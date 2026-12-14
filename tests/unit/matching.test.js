import { describe, expect, it } from 'vitest';
import { applyFeedback, band, hardFilters, resolveWeights, scoreMatch, yearsOfExperience } from '@core/scoring.js';

const NOW = new Date('2026-12-14T12:00:00Z');
const rates = { USD: 1, EUR: 0.9 };

const profile = {
  skills: [{ name: 'SQL' }, { name: 'Python' }, { name: 'Tableau' }, { name: 'Excel' }],
  experience: [
    { employer: 'A', title: 'Data Analyst', start_date: '2019-01', end_date: '2022-01', current: false, achievements: ['Built dashboards in Power BI'] },
    { employer: 'B', title: 'Senior Data Analyst', start_date: '2021-06', end_date: null, current: true, achievements: [] },
  ],
  education: [{ institution: 'UR', level: 'bachelors', field: 'Statistics' }],
  languages: [{ name: 'English', cefr: 'C1' }, { name: 'French', cefr: 'B2' }],
  interests: ['data'],
};
const preferences = {
  job: { target_titles: ['Data Analyst'], min_salary: 50000, salary_currency: 'USD', salary_period: 'year', excluded_companies: ['BadCo'], must_have: ['excluded_companies', 'min_salary', 'remote_only'], remote_only: true },
  scholarship: { degree_levels: ['masters'], citizenships: ['RW'], birth_year: 1996, test_scores: { ielts: 7 }, fields: ['data science'] },
  work_authorization: { authorized_countries: ['RW'] },
  interests: [],
};
const ctx = { profile, preferences, timeZone: 'Africa/Kigali', rates, similarity: 0.7 };

const job = {
  id: 'j1', type: 'job', status: 'open', title: 'Senior Data Analyst', organization: 'Acme', category: 'data',
  skills: ['sql', 'python', 'dbt'], preferred_skills: ['tableau'], seniority: 'senior', min_years_experience: 5,
  remote_type: 'fully_remote', allowed_timezones: ['UTC+1', 'UTC+2'], salary_min: 60000, salary_max: 80000, salary_currency: 'USD', salary_period: 'year',
  posted_at: '2026-12-13T00:00:00Z', deadline: '2027-01-14T00:00:00Z', languages: ['English'], eligible_countries: [],
};

describe('years of experience', () => {
  it('merges overlapping jobs', () => expect(yearsOfExperience(profile.experience, NOW)).toBeCloseTo(7.9, 0));
});

describe('hard filters', () => {
  it('passes an eligible job', () => expect(hardFilters(ctx, job, NOW)).toEqual({ pass: true, failed: [] }));
  it.each([
    ['excluded company', { organization: 'BadCo Ltd' }, 'excluded_company'],
    ['deadline passed', { deadline: '2026-12-01T00:00:00Z' }, 'deadline_passed'],
    ['closed', { status: 'closed' }, 'status'],
    ['flagged', { status: 'flagged' }, 'status'],
    ['hybrid with remote-only', { remote_type: 'hybrid' }, 'remote_only'],
    ['below min salary (EUR)', { salary_min: 20000, salary_max: 30000, salary_currency: 'EUR' }, 'min_salary'],
    ['country restricted', { eligible_countries: ['US', 'CA'] }, 'work_authorization'],
    ['language not spoken', { languages: ['German'] }, 'language'],
  ])('fails on %s', (_n, patch, reason) => {
    const r = hardFilters(ctx, { ...job, ...patch }, NOW);
    expect(r.pass).toBe(false);
    expect(r.failed).toContain(reason);
  });
  it('does not filter on unknown salary', () => expect(hardFilters(ctx, { ...job, salary_min: null, salary_max: null }, NOW).pass).toBe(true));

  const sch = {
    type: 'scholarship', status: 'open', title: 'MSc Data Science', organization: 'Uni', degree_levels: ['masters'], fields_of_study: ['data science'],
    funding_type: 'full', host_country: 'GB', eligibility: { citizenships: ['RW', 'KE'], max_age: 35, language_tests: { ielts: 6.5 } }, deadline: '2027-03-01T00:00:00Z',
  };
  it('passes an eligible scholarship', () => expect(hardFilters(ctx, sch, NOW).pass).toBe(true));
  it.each([
    ['citizenship', { eligibility: { citizenships: ['NG'] } }, 'citizenship'],
    ['degree level', { degree_levels: ['phd'] }, 'degree_level'],
    ['age', { eligibility: { max_age: 25 } }, 'age'],
    ['ielts', { eligibility: { language_tests: { ielts: 7.5 } } }, 'language_test'],
  ])('scholarship fails on %s', (_n, patch, reason) => expect(hardFilters(ctx, { ...sch, ...patch }, NOW).failed).toContain(reason));
  it('fully funded only', () => {
    const c = { ...ctx, preferences: { ...preferences, scholarship: { ...preferences.scholarship, fully_funded_only: true } } };
    expect(hardFilters(c, { ...sch, funding_type: 'partial' }, NOW).failed).toContain('fully_funded_only');
  });
});

describe('weighted score', () => {
  it('scores 0–100 with reasons and gaps', () => {
    const m = scoreMatch(ctx, job, NOW);
    expect(m.score).toBeGreaterThanOrEqual(70);
    expect(m.score).toBeLessThanOrEqual(100);
    expect(m.reasons.length).toBeGreaterThan(0);
    expect(m.reasons.length).toBeLessThanOrEqual(3);
    expect(m.reasons[0]).toMatch(/2 of 3 required skills/);
    expect(m.gaps).toEqual([{ text: 'Asks for dbt; it is not on your profile', field: 'skills', skill: 'data engineering' }].map((g) => ({ ...g, skill: expect.any(String) })));
    expect(m.weights_version).toBe(1);
    expect(Object.values(m.breakdown).reduce((a, b) => a + b.weight, 0)).toBeCloseTo(100, 0);
  });
  it('returns null when a hard filter fails (no match ever violates one)', () => expect(scoreMatch(ctx, { ...job, organization: 'BadCo' }, NOW)).toBeNull());
  it('ranks a better fit higher', () => {
    const weak = scoreMatch({ ...ctx, similarity: 0.2 }, { ...job, skills: ['golang', 'kubernetes', 'rust'], preferred_skills: [], title: 'Platform Engineer', category: 'it-software' }, NOW);
    expect(weak.score).toBeLessThan(scoreMatch(ctx, job, NOW).score);
    expect(weak.gaps.length).toBe(3);
  });
  it('reports experience gaps', () => {
    const c = { ...ctx, yearsExperience: 2 };
    expect(scoreMatch(c, job, NOW).gaps.some((g) => g.text === 'Asks for 5 years of experience; your profile shows 2')).toBe(true);
  });
  it('bands scores', () => {
    expect(band(85)).toBe('match');
    expect(band(60)).toBe('possible');
    expect(band(40)).toBe('hidden');
    expect(band(75, 80)).toBe('possible');
  });
});

describe('weights and feedback', () => {
  it('personal weights stay normalized to 100', () => {
    const w = resolveWeights('job', { job: { skills: 1.5 } });
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
    expect(w.skills).toBeGreaterThan(30);
  });
  it('feedback can exclude a company and is bounded', () => {
    let p = applyFeedback(preferences, job, 'company');
    expect(p.job.excluded_companies).toContain('Acme');
    for (let i = 0; i < 20; i++) p = applyFeedback(p, job, 'wrong_skills');
    expect(p.personal_weights.job.skills).toBe(1.5);
  });
});
