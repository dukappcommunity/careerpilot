import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToMarkdown, listingSlug, normalizeTitle, stableStringify, wordCount } from '@core/text.js';
import { canonicalSkill, extractSkills } from '@core/skills.js';
import { bestOverlap, parseOffset, workdayOverlap, zonesCompatible } from '@core/timezones.js';
import { convertPay } from '@core/currency.js';
import { cosine, dedupeKey, isDuplicate } from '@core/dedupe.js';
import { detectFlags, statusFor } from '@core/scam.js';
import { chooseRoute, detectApplyEmail, emailInstructions } from '@core/routes.js';
import { buildIcs } from '@core/ics.js';
import { profileStrength } from '@core/profile-strength.js';
import { listingExtractionSchema, parsedResumeSchema, preferencesSchema, toStructuredSchema } from '@core/schemas.js';

describe('htmlToMarkdown', () => {
  it('drops scripts, attributes and unsafe links', () => {
    const md = htmlToMarkdown('<h2>About</h2><p onclick="x()">Hi <b>there</b></p><script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://ok.com">good</a><img src=x onerror=alert(1)>');
    expect(md).toContain('## About');
    expect(md).toContain('**there**');
    expect(md).toContain('[good](https://ok.com)');
    expect(md).not.toMatch(/script|onclick|javascript|onerror|<img/);
    expect(md).toContain('bad');
  });
  it('decodes entity-escaped HTML (Greenhouse)', () => {
    expect(htmlToMarkdown('&lt;ul&gt;&lt;li&gt;SQL&lt;/li&gt;&lt;li&gt;Python&lt;/li&gt;&lt;/ul&gt;')).toBe('- SQL\n- Python');
  });
  it('decodes numeric entities', () => expect(decodeEntities('&#8217;&#x2014;&amp;')).toBe('’—&'));
});

describe('text helpers', () => {
  it('normalizes titles for dedupe', () => expect(normalizeTitle('Sr. Software Engr (Remote)')).toBe('senior software engineer'));
  it('builds readable stable slugs', () => {
    const s = listingSlug({ title: 'Senior Data Analyst', organization: 'Acme', remote: true, externalKey: 'gh:1' });
    expect(s).toMatch(/^senior-data-analyst-acme-remote-[a-z0-9]{5}$/);
    expect(listingSlug({ title: 'Senior Data Analyst', organization: 'Acme', remote: true, externalKey: 'gh:1' })).toBe(s);
  });
  it('stable stringify sorts keys', () => expect(stableStringify({ b: 1, a: [{ d: 1, c: 2 }] })).toBe('{"a":[{"c":2,"d":1}],"b":1}'));
  it('counts words', () => expect(wordCount(' one  two three ')).toBe(3));
});

describe('skills', () => {
  it('maps synonyms', () => {
    expect(canonicalSkill('JS')).toBe('javascript');
    expect(canonicalSkill('ReactJS')).toBe('react');
    expect(canonicalSkill('Postgres')).toBe('sql');
  });
  it('extracts skills from text', () => {
    const s = extractSkills('We use React, Node.js and PostgreSQL on AWS. Golang a plus.');
    expect(s).toEqual(expect.arrayContaining(['react', 'node.js', 'sql', 'aws', 'golang']));
  });
});

describe('time zones and pay', () => {
  it('parses offsets', () => {
    expect(parseOffset('UTC+3')).toBe(3);
    expect(parseOffset('GMT-05:30')).toBe(-5.5);
    expect(parseOffset('UTC')).toBe(0);
  });
  it('computes working-hour overlap', () => {
    expect(workdayOverlap(2, 2)).toBe(8);
    expect(workdayOverlap(2, -5)).toBe(1);
    expect(bestOverlap('Africa/Kigali', ['UTC-8', 'UTC+1'])).toBe(7);
    expect(bestOverlap('Africa/Kigali', [])).toBeNull();
    expect(zonesCompatible(['UTC+2'], ['UTC+3'])).toBe(true);
    expect(zonesCompatible(['UTC+2'], ['UTC-8'])).toBe(false);
  });
  it('converts pay between currencies and periods', () => {
    const rates = { USD: 1, EUR: 0.9 };
    expect(Math.round(convertPay(90000, { currency: 'EUR', period: 'year' }, { currency: 'USD', period: 'month' }, rates))).toBe(8333);
    expect(convertPay(10, { currency: 'XXX', period: 'hour' }, { currency: 'USD', period: 'year' }, rates)).toBeNull();
  });
});

describe('dedupe', () => {
  const a = { type: 'job', organization: 'Acme Inc.', title: 'Sr. Data Analyst', remote_type: 'fully_remote', locations: [] };
  it('matches the same job across sources', () => {
    expect(isDuplicate({ ...a, organization: 'ACME', title: 'Senior Data Analyst (Remote)' }, a)).toBe(true);
    expect(dedupeKey(a)).toBe('job|acme|senior data analyst|remote');
  });
  it('uses embeddings when titles differ', () => {
    expect(isDuplicate({ ...a, title: 'Data Analyst III', embedding: [1, 0, 0] }, { ...a, embedding: [0.99, 0.05, 0] })).toBe(true);
    expect(isDuplicate({ ...a, title: 'Designer', embedding: [1, 0, 0] }, { ...a, embedding: [0, 1, 0] })).toBe(false);
    expect(isDuplicate({ ...a, organization: 'Other' }, a)).toBe(false);
    // Same employer, near-identical text (shared "About us"), different jobs: not duplicates.
    expect(isDuplicate({ ...a, title: 'Grants Manager', embedding: [1, 0, 0] }, { ...a, title: 'Senior Software Engineer', embedding: [1, 0, 0] })).toBe(false);
    expect(cosine([1, 0], [1, 0])).toBe(1);
  });
});

describe('scam detection', () => {
  it('flags fees and bank details', () => {
    expect(detectFlags({ type: 'job', description_md: 'Pay a small fee of $50 to register.' })).toContain('fee');
    expect(detectFlags({ type: 'job', description_md: 'Send us your bank account details for payroll.' })).toContain('bank_details');
    // Employers' own scam warnings are not requests (JumpCloud, Twilio, Salsify on Remote OK).
    expect(detectFlags({ application_url: 'https://example.org/apply', type: 'job', description_md: 'JumpCloud will never ask for any personal account information, such as credit card details or bank account numbers, during the recruitment process.' })).toEqual([]);
    expect(detectFlags({ application_url: 'https://example.org/apply', type: 'job', description_md: 'We will never ask for payment, gift cards, cryptocurrency, or banking information.' })).toEqual([]);
    expect(detectFlags({ application_url: 'https://example.org/apply', type: 'job', description_md: 'Sensitive personal information, such as bank details, will only be requested after a formal offer.' })).toEqual([]);
    expect(detectFlags({ application_url: 'https://example.org/apply', type: 'scholarship', deadline: '2027-01-01', description_md: 'The Foundation does not charge an application fee at any stage.' })).toEqual([]);
    // UN Careers: a UN entity's own domain (ITC: intracen.org) matches un.org; an outside domain still does not.
    expect(detectFlags({ type: 'job', application_url: 'https://careers.un.org/jobSearchDescription/290647', organization_domain: 'un.org', apply_email: 'hrs-jobs@intracen.org', description_md: 'ITC does NOT charge any fees or request money from candidates, nor does it concern itself with bank account details of applicants.' })).toEqual([]);
    expect(detectFlags({ type: 'job', application_url: 'https://careers.un.org/x', organization_domain: 'un.org', apply_email: 'jobs@un-recruitment.net' })).toContain('domain_mismatch');
    // ...but a denial elsewhere does not excuse a real request.
    expect(detectFlags({ type: 'job', description_md: 'This is not a scam, trust us. Send your bank account details and pay the processing fee to start.' })).toEqual(expect.arrayContaining(['fee', 'bank_details']));
    expect(detectFlags({ type: 'job', description_md: 'There is no application fee.', application_url: 'https://acme.com' })).toEqual([]);
  });
  it('flags domain mismatch but allows ATS hosts', () => {
    expect(detectFlags({ type: 'job', organization_domain: 'acme.com', application_url: 'https://acme-jobs.xyz/apply' })).toContain('domain_mismatch');
    expect(detectFlags({ type: 'job', organization_domain: 'acme.com', application_url: 'https://boards.greenhouse.io/acme/1' })).toEqual([]);
    // Official UN/NGO recruitment portals on Oracle Recruiting are trusted; other oraclecloud.com hosts are not.
    expect(detectFlags({ type: 'job', organization_domain: 'undp.org', application_url: 'https://estm.fa.em2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/38361', deadline: '2027-01-01' })).toEqual([]);
    expect(detectFlags({ type: 'job', organization_domain: 'undp.org', application_url: 'https://objectstorage.us-ashburn-1.oraclecloud.com/n/x/apply' })).toContain('domain_mismatch');
  });
  it('maps flags to status', () => {
    expect(statusFor(['fee'])).toBe('flagged');
    expect(statusFor(['no_deadline'])).toBe('unverified');
    expect(statusFor([], 'unverified')).toBe('open');
  });
});

describe('application routes', () => {
  it('detects application emails in context only', () => {
    expect(detectApplyEmail('To apply, send your CV and cover letter to jobs@acme.com by Friday.')).toBe('jobs@acme.com');
    expect(detectApplyEmail('Questions about privacy? privacy@acme.com')).toBeNull();
    expect(detectApplyEmail('Contact hello@acme.com for anything')).toBeNull();
  });
  it('reads email instructions', () => {
    const n = emailInstructions('Quote reference REF-2026/14 in the subject. PDF only.');
    expect(n).toEqual(expect.arrayContaining([{ kind: 'subject_reference', value: 'REF-2026/14' }, { kind: 'pdf_only' }]));
  });
  it('prefers authorized API, then email, then manual', () => {
    expect(chooseRoute({ apply_routes: ['api', 'link'], source_id: 's1' }, { authorizedApiSources: new Set(['s1']) })).toBe('api');
    expect(chooseRoute({ apply_routes: ['api', 'link'], source_id: 's1' }, {})).toBe('manual');
    expect(chooseRoute({ apply_routes: ['link'], apply_email: 'a@b.co' })).toBe('email');
    expect(chooseRoute({ apply_routes: ['link'] })).toBe('manual');
  });
});

describe('ics', () => {
  it('builds a valid calendar', () => {
    const ics = buildIcs([{ id: 'a1', title: 'Data, Analyst; role', start: '2026-12-20T17:00:00Z', url: 'https://x.y' }], { now: new Date('2026-12-14T00:00:00Z') });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART:20261220T170000Z');
    expect(ics).toContain('SUMMARY:Deadline: Data\\, Analyst\\; role');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('profile strength', () => {
  it('scores and suggests the top 3 fixes', () => {
    const r = profileStrength({ profile: { data: { skills: [] } }, documents: [], links: [], preferences: {}, answers: [] });
    expect(r.score).toBe(0);
    expect(r.next.map((n) => n.key)).toEqual(['resume', 'skills', 'confirmed']);
  });
});

describe('schemas', () => {
  it('produces strict JSON schemas for structured outputs', () => {
    const s = toStructuredSchema(listingExtractionSchema);
    expect(s.additionalProperties).toBe(false);
    expect(s.required).toEqual(Object.keys(s.properties));
    expect(JSON.stringify(s)).not.toMatch(/"(minLength|pattern|format|\$schema)"/);
    const p = toStructuredSchema(parsedResumeSchema);
    expect(p.properties.profile.additionalProperties).toBe(false);
  });
  it('fills preference defaults', () => {
    const p = preferencesSchema.parse({ wants_jobs: true, wants_scholarships: false, job: {}, scholarship: {}, work_authorization: {} });
    expect(p.job.remote_only).toBe(true);
    expect(p.match_threshold).toBe(70);
    expect(p.job.must_have).toEqual(['excluded_companies']);
  });
});
