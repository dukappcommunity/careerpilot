// Merge LLM extraction into connector fields: structured API data wins; the LLM only fills gaps.
import { canonicalSkills } from './skills.js';

/** Keep the four description sections only when the AI found something to put in them. */
export function sectionsOrNull(sec) {
  if (!sec) return null;
  const clean = (a) => (Array.isArray(a) ? a.map((x) => String(x).trim()).filter(Boolean).slice(0, 12) : []);
  const out = { about_company: sec.about_company?.trim() || null, responsibilities: clean(sec.responsibilities), requirements: clean(sec.requirements), offer: clean(sec.offer) };
  return out.about_company || out.responsibilities.length || out.requirements.length || out.offer.length ? out : null;
}

export function mergeExtraction(n, x, rawText) {
  if (!x) return {};
  const textLower = rawText.toLowerCase();
  // The LLM may never introduce a destination that is not literally in the listing text (prompt-injection guard).
  const email = x.apply_email && textLower.includes(x.apply_email.toLowerCase()) ? x.apply_email.toLowerCase() : null;
  return {
    category: n.category && n.category !== 'other' ? n.category : x.category,
    summary: x.summary,
    skills: canonicalSkills([...(n.skills ?? []), ...x.skills]),
    preferred_skills: canonicalSkills(x.preferred_skills),
    requirements: x.requirements,
    seniority: x.seniority,
    min_years_experience: x.min_years_experience,
    employment_type: n.employment_type ?? x.employment_type,
    remote_type: n.remote_type ?? x.remote_type,
    allowed_timezones: n.allowed_timezones?.length ? n.allowed_timezones : x.allowed_timezones,
    eligible_countries: x.eligible_countries.map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)),
    languages: x.languages,
    salary_min: n.salary_min ?? x.salary?.min ?? null,
    salary_max: n.salary_max ?? x.salary?.max ?? null,
    salary_currency: n.salary_currency ?? x.salary?.currency ?? null,
    salary_period: n.salary_period ?? x.salary?.period ?? null,
    visa_sponsorship: x.visa_sponsorship,
    deadline: n.deadline ?? (x.deadline && !Number.isNaN(Date.parse(x.deadline)) ? new Date(x.deadline).toISOString() : null),
    apply_email: n.apply_email ?? email,
    apply_instructions: x.apply_instructions,
    degree_levels: x.degree_levels,
    fields_of_study: x.fields_of_study,
    host_country: x.host_country?.toUpperCase()?.slice(0, 2) ?? null,
    host_institution: x.host_institution,
    funding_type: x.funding_type,
    coverage: {
      tuition: x.coverage.tuition, travel: x.coverage.travel, insurance: x.coverage.insurance, housing: x.coverage.housing,
      stipend: x.coverage.stipend_amount ? { amount: x.coverage.stipend_amount, currency: x.coverage.stipend_currency, period: x.coverage.stipend_period } : null,
    },
    eligibility: {
      citizenships: x.eligibility.citizenships.map((c) => c.toUpperCase()), min_age: x.eligibility.min_age, max_age: x.eligibility.max_age,
      min_gpa: x.eligibility.min_gpa, work_experience_years: x.eligibility.work_experience_years,
      language_tests: { ielts: x.eligibility.ielts, toefl: x.eligibility.toefl },
    },
    required_documents: x.required_documents,
    description_sections: sectionsOrNull(x.sections),
    number_of_awards: x.number_of_awards,
    ai_essay_policy: x.ai_essay_policy,
  };
}

