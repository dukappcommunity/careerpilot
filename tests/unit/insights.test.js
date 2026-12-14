import { describe, expect, it } from 'vitest';
import { learningResource, skillGaps } from '@core/skillgaps.js';
import { diffLines, resumeLines, tailoredResume } from '@core/tailor.js';
import { fetchUsdRates } from '@core/fx.js';

const profile = {
  contact: { name: 'Aline Uwase', email: 'aline@example.test', phone: '+250788123456' }, headline: 'Data analyst',
  skills: [{ name: 'Excel' }, { name: 'Tableau' }, { name: 'SQL' }],
  experience: [{ employer: 'Umurava', title: 'Analyst', start_date: '2021-03', current: true, achievements: ['Organised team events', 'Built Tableau dashboards for sales', 'Automated SQL reports in Python'] }],
  education: [{ institution: 'University of Rwanda', level: 'bachelors', field: 'Statistics', start_date: '2015', end_date: '2019' }],
};
const listing = { title: 'Data Analyst', skills: ['sql', 'python'], preferred_skills: ['tableau'], requirements: ['Strong SQL'] };

describe('skill gaps', () => {
  it('ranks missing skills by how often matches ask for them, with a free resource', () => {
    const matches = [['python', 'dbt'], ['python', 'sql'], ['python', 'airflow'], ['dbt'], ['excel']].map((skills, i) => ({ state: i === 4 ? 'dismissed' : 'new', opportunity: { skills } }));
    // Skills named in work history count as skills the user has (here: SQL, Tableau, Excel; not Python).
    const noPython = { ...profile, experience: [{ ...profile.experience[0], achievements: ['Built Tableau dashboards'] }] };
    const gaps = skillGaps(matches, noPython);
    expect(gaps.map((g) => [g.skill, g.count])).toEqual([['data engineering', 3], ['python', 3]]);
    expect(skillGaps(matches, profile).map((g) => g.skill)).not.toContain('python');
    expect(gaps.find((g) => g.skill === 'python').resource.url).toMatch(/^https:\/\/docs\.python\.org/);
    expect(learningResource('Rust').url).toBe('https://www.classcentral.com/search?q=Rust');
    expect(skillGaps([], profile)).toEqual([]);
  });
});

describe('tailored resume', () => {
  it('only reorders: same skills, same achievements, nothing added or removed', () => {
    const r = tailoredResume(profile, listing);
    expect(r.changed).toBe(true);
    const facts = (lines) => {
      const skills = lines[lines.indexOf('SKILLS') + 1].split(', ').sort();
      const rest = lines.filter((l, i) => i !== lines.indexOf('SKILLS') + 1).sort();
      return { skills, rest };
    };
    expect(facts(r.tailored)).toEqual(facts(r.base));
    const skillsLine = r.tailored[r.tailored.indexOf('SKILLS') + 1];
    expect(skillsLine.split(', ').slice(0, 2).sort()).toEqual(['SQL', 'Tableau']);
    const ach = r.tailored.filter((l) => l.startsWith('- '));
    expect(ach[0]).toBe('- Automated SQL reports in Python');
    expect(ach.at(-1)).toBe('- Organised team events');
  });
  it('diff marks moved lines and keeps unchanged ones', () => {
    const d = diffLines(['a', 'b', 'c'], ['b', 'a', 'c']);
    expect(d.filter((x) => x.type === 'same').map((x) => x.text)).toContain('c');
    expect(d.filter((x) => x.type !== 'same').length).toBe(2);
    expect(resumeLines({})).toEqual([]);
  });
});

describe('exchange rates', () => {
  const ok = { result: 'success', base_code: 'USD', time_last_update_unix: 1765670400, rates: Object.fromEntries([['USD', 1], ['RWF', 1450.5], ['EUR', 0.91], ...Array.from({ length: 60 }, (_, i) => [`X${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`, 1 + i])]) };
  it('parses the open-access response', async () => {
    const r = await fetchUsdRates(async () => new Response(JSON.stringify(ok)));
    expect(r.rows.find((x) => x.currency === 'RWF')).toEqual({ currency: 'RWF', usd_rate: 1450.5, as_of: '2025-12-14', source: 'exchangerate-api' });
  });
  it('keeps previous rates on errors or odd responses', async () => {
    expect((await fetchUsdRates(async () => new Response('x', { status: 500 }))).error).toBe('HTTP 500');
    expect((await fetchUsdRates(async () => new Response(JSON.stringify({ result: 'error' })))).error).toBeDefined();
    expect((await fetchUsdRates(async () => { throw new Error('offline'); })).error).toBe('offline');
  });
});
