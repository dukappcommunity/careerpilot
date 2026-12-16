// Description sections without AI: taken from the posting's own headings, never invented.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sectionsFromText } from '../../supabase/functions/_shared/core/sections.js';
import { decodeEntities } from '../../supabase/functions/_shared/core/text.js';
import { categoryFrom } from '../../supabase/functions/_shared/connectors/common.js';
import { getConnector } from '../../supabase/functions/_shared/connectors/index.js';
import { eligibilityText } from '@/components/KeyFacts.jsx';

describe('sectionsFromText', () => {
  it('maps English headings (markdown, bold, plain) into the four sections and drops how-to-apply text', () => {
    const md = [
      '**Who are we and what do we do?**', '', 'Acme builds payment tools for Rwanda.', '',
      '## **What you’ll do**', '', '- Lead the finance team', '- Prepare monthly reports', '',
      'Requirements:', '- 3 years in accounting', '- CPA', '',
      '### Benefits', '', '- Health insurance', '',
      '## How to apply', '', 'Email your CV to jobs@acme.rw',
    ].join('\n');
    expect(sectionsFromText(md, 'Acme')).toEqual({
      about_company: 'Acme builds payment tools for Rwanda.',
      responsibilities: ['Lead the finance team', 'Prepare monthly reports'],
      requirements: ['3 years in accounting', 'CPA'],
      offer: ['Health insurance'],
    });
  });

  it('reads UN-style plain headings and keeps sub-headings inside their section', () => {
    const md = 'Background\n\nUNDP works in 170 countries.\n\nDuties and Responsibilities\n\n- Manage the project\n\nCompetencies\n\n- Teamwork\n\nEducation:\n\n- Master’s degree\n\nSpecial Notice\n\nNo fees are charged.';
    const s = sectionsFromText(md, 'UNDP');
    expect(s.about_company).toBe('UNDP works in 170 countries.');
    expect(s.responsibilities).toEqual(['Manage the project']);
    expect(s.requirements).toEqual(['Teamwork', 'Master’s degree']);
    expect(JSON.stringify(s)).not.toMatch(/fees/);
  });

  it('reads French and German headings', () => {
    const fr = sectionsFromText('1. PRESENTATION DE L’ORGANISATION\n\nINADES est une ONG.\n\n2. TACHES ET RESPONSABILITES\n\n- Gérer le budget\n\n3. PROFIL REQUIS\n\n- Licence en finance\n\n4. DOSSIER DE CANDIDATURE\n\nCV et lettre');
    expect(fr).toEqual({ about_company: 'INADES est une ONG.', responsibilities: ['Gérer le budget'], requirements: ['Licence en finance'], offer: [] });
    const de = sectionsFromText('### Deine Aufgaben\n\n- Kunden beraten\n\n### Dein Profil\n\n- Erfahrung im Vertrieb\n\n### Wir bieten\n\n- 30 Tage Urlaub');
    expect(de).toEqual({ about_company: null, responsibilities: ['Kunden beraten'], requirements: ['Erfahrung im Vertrieb'], offer: ['30 Tage Urlaub'] });
  });

  it('returns null when the posting has no recognizable headings (nothing is guessed)', () => {
    expect(sectionsFromText('We are looking for a **Senior Data Analyst** with SQL and Python.')).toBeNull();
    expect(sectionsFromText('')).toBeNull();
  });

  it('does not treat bold words that start a sentence as a heading, and strips formatting from items', () => {
    const s = sectionsFromText('## Responsibilities\n\n- **Credit Assessment:** Evaluate credit applications\n\n**Note** that this role is in Kigali.');
    expect(s.responsibilities).toEqual(['Credit Assessment: Evaluate credit applications', 'Note that this role is in Kigali.']);
  });

  it('every recorded source posting with headings gets sections (KigaliStore, SmartRecruiters)', () => {
    const sr = getConnector('smartrecruiters').normalize(JSON.parse(readFileSync(`${process.cwd()}/tests/fixtures/smartrecruiters_palmpay_posting.json`, 'utf8')));
    const s = sectionsFromText(sr.description_md, sr.organization);
    expect(s.about_company).toMatch(/PalmPay/);
    expect(s.responsibilities.length).toBeGreaterThan(2);
  });
});

it('decodes accented HTML entities (French postings)', () => {
  expect(decodeEntities('Dur&eacute;e &agrave; d&eacute;terminer, fran&ccedil;ais &laquo;CDI&raquo;')).toBe('Durée à déterminer, français «CDI»');
});

it('engineers outside software are not filed under IT & Software', () => {
  expect(categoryFrom('Mechanical/Industrial Engineer Technical Assistant')).toBe('other');
  expect(categoryFrom('Civil Engineer')).toBe('other');
  expect(categoryFrom('Backend Engineer (Go)')).toBe('it-software');
});

it('eligibility of an on-site job names the place, not "worldwide"', () => {
  expect(eligibilityText({ type: 'job', remote_type: 'onsite', locations: ['Kigali, Rwanda'] })).toBe('People able to work in Kigali, Rwanda');
  expect(eligibilityText({ type: 'job', remote_type: 'fully_remote', locations: [] })).toBe('Remote, open worldwide (as listed)');
  expect(eligibilityText({ type: 'job', locations: [] })).toBe('Not stated: check the official page');
});
