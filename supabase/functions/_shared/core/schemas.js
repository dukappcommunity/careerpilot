// Zod schemas shared by the browser forms and the Edge Functions (the same rules are checked on both sides).
// LLM output schemas use .nullable() instead of .optional() so every key is present (structured outputs).
import { z } from 'zod';

const ym = z.string().regex(/^\d{4}(-\d{2})?(-\d{2})?$/, 'Use YYYY, YYYY-MM or YYYY-MM-DD');
const nstr = z.string().nullable();

export const DEGREE_LEVELS = ['secondary', 'certificate', 'diploma', 'bachelors', 'masters', 'phd', 'postdoc', 'other'];
export const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'native'];
export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'temporary'];
export const REMOTE_TYPES = ['fully_remote', 'remote_regions', 'hybrid', 'onsite'];
export const SENIORITY = ['intern', 'junior', 'mid', 'senior', 'lead', 'executive'];
export const PERIODS = ['hour', 'day', 'week', 'month', 'year'];
export const CATEGORIES = ['it-software', 'data', 'design', 'business', 'media', 'marketing', 'sales', 'support', 'finance', 'education', 'health', 'other', 'scholarships'];
export const SENSITIVE_KEYS = ['gender', 'ethnicity', 'race', 'disability', 'veteran_status', 'criminal_record', 'visa_status', 'sexual_orientation', 'religion'];

// ----------------------------------------------------------------------------- profile (resume parse)

export const experienceSchema = z.object({
  employer: z.string().min(1),
  title: z.string().min(1),
  start_date: ym.nullable(),
  end_date: ym.nullable(),
  current: z.boolean(),
  location: nstr,
  achievements: z.array(z.string()),
});

export const educationSchema = z.object({
  institution: z.string().min(1),
  degree: nstr,
  level: z.enum(DEGREE_LEVELS).nullable(),
  field: nstr,
  start_date: ym.nullable(),
  end_date: ym.nullable(),
  grade: nstr,
  honours: nstr,
});

export const profileDataSchema = z.object({
  contact: z.object({
    name: nstr,
    email: nstr,
    phone: nstr,
    location: nstr,
    country: z.string().length(2).nullable(),
    links: z.array(z.string()),
  }),
  headline: nstr,
  summary: nstr,
  experience: z.array(experienceSchema),
  education: z.array(educationSchema),
  skills: z.array(z.object({ name: z.string().min(1), level: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).nullable() })),
  languages: z.array(z.object({ name: z.string().min(1), cefr: z.enum(CEFR).nullable() })),
  certifications: z.array(z.object({ name: z.string().min(1), issuer: nstr, date: ym.nullable(), expires: ym.nullable() })),
  publications: z.array(z.object({ title: z.string().min(1), venue: nstr, year: nstr, url: nstr })),
  awards: z.array(z.object({ title: z.string().min(1), issuer: nstr, year: nstr })),
  volunteer: z.array(z.object({ organization: z.string().min(1), role: nstr, start_date: ym.nullable(), end_date: ym.nullable(), description: nstr })),
  interests: z.array(z.string()),
});

/** What parse-resume asks the LLM for: the profile plus the field paths it is unsure about. */
export const parsedResumeSchema = z.object({
  profile: profileDataSchema,
  uncertain: z.array(z.string()),
});

export const emptyProfileData = () => ({
  contact: { name: null, email: null, phone: null, location: null, country: null, links: [] },
  headline: null,
  summary: null,
  experience: [],
  education: [],
  skills: [],
  languages: [],
  certifications: [],
  publications: [],
  awards: [],
  volunteer: [],
  interests: [],
});

// ----------------------------------------------------------------------------- preferences

// Optional number from a form field: '', null, undefined and NaN mean "not given" (never coerced to 0).
const optNum = (num) => z.preprocess((v) => (v === '' || v == null || (typeof v === 'number' && Number.isNaN(v)) ? null : v), z.coerce.number().pipe(num).nullable()).default(null);

const countryList = z.array(z.string().length(2).toUpperCase());

export const jobPrefsSchema = z.object({
  target_titles: z.array(z.string().min(1)).max(10).default([]),
  seniority: z.array(z.enum(SENIORITY)).default([]),
  employment_types: z.array(z.enum(EMPLOYMENT_TYPES)).default([]),
  remote_only: z.boolean().default(true),
  acceptable_timezones: z.array(z.string()).default([]),
  work_countries: countryList.default([]),
  min_salary: optNum(z.number().min(0)),
  salary_currency: z.string().length(3).default('USD'),
  salary_period: z.enum(PERIODS).default('year'),
  industries: z.array(z.string()).default([]),
  categories: z.array(z.enum(CATEGORIES)).default([]),
  excluded_companies: z.array(z.string()).default([]),
  languages: z.array(z.string()).default([]),
  must_have: z.array(z.enum(['remote_only', 'min_salary', 'employment_type', 'excluded_companies', 'timezone'])).default(['excluded_companies']),
});

export const scholarshipPrefsSchema = z.object({
  degree_levels: z.array(z.enum(DEGREE_LEVELS)).default([]),
  fields: z.array(z.string()).default([]),
  countries: countryList.default([]),
  start_term: z.string().nullable().default(null),
  fully_funded_only: z.boolean().default(false),
  citizenships: countryList.default([]),
  residence_country: z.string().length(2).toUpperCase().nullable().default(null),
  birth_year: optNum(z.number().int().min(1900).max(2030)),
  test_scores: z
    .object({
      ielts: optNum(z.number().min(0).max(9)),
      toefl: optNum(z.number().min(0).max(120)),
      gre: optNum(z.number().min(260).max(340)),
      gmat: optNum(z.number().min(200).max(805)),
    })
    .default({ ielts: null, toefl: null, gre: null, gmat: null }),
  gpa: optNum(z.number().min(0).max(5)),
});

export const workAuthSchema = z.object({
  authorized_countries: countryList.default([]),
  needs_sponsorship: z.boolean().default(false),
});

export const preferencesSchema = z.object({
  wants_jobs: z.boolean(),
  wants_scholarships: z.boolean(),
  job: jobPrefsSchema,
  scholarship: scholarshipPrefsSchema,
  work_authorization: workAuthSchema,
  interests: z.array(z.string()).default([]),
  match_threshold: z.coerce.number().int().min(0).max(100).default(70),
});

export const notificationSettingsSchema = z.object({
  digest_hour: z.coerce.number().int().min(0).max(23).default(8),
  instant_90: z.boolean().default(true),
  quiet_hours: z.object({ start: z.coerce.number().int().min(0).max(23), end: z.coerce.number().int().min(0).max(23) }).default({ start: 22, end: 7 }),
  channels: z
    .record(z.string(), z.object({ email: z.boolean(), in_app: z.boolean() }))
    .default({}),
  weekly_summary: z.boolean().default(true),
});

// ----------------------------------------------------------------------------- answer bank, links, documents

export const ANSWER_KEYS = [
  'phone', 'address', 'notice_period', 'salary_expectation', 'start_date', 'relocate', 'references', 'cover_letter_template',
  'motivation_statement', 'research_proposal', 'why_remote', 'linkedin_url', 'portfolio_url', 'github_url',
];

export const answerSchema = z.object({
  question_key: z.string().min(1).max(64).regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers and _'),
  label: z.string().max(200).nullable().optional(),
  answer: z.string().max(20000),
  is_sensitive: z.boolean().default(false),
});

export const phoneSchema = z.string().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +250788123456');

export const portfolioLinkSchema = z.object({
  type: z.enum(['github', 'behance', 'dribbble', 'website', 'linkedin', 'google_scholar', 'orcid', 'other']),
  url: z.url({ protocol: /^https?$/ }),
});

export const DOC_TYPES = ['resume', 'cover_letter', 'transcript', 'certificate', 'recommendation', 'passport', 'language_test', 'other'];
export const RESUME_MIME = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// ----------------------------------------------------------------------------- listings (LLM extraction)

export const listingExtractionSchema = z.object({
  category: z.enum(CATEGORIES),
  summary: z.string(),
  skills: z.array(z.string()),
  preferred_skills: z.array(z.string()),
  requirements: z.array(z.string()),
  seniority: z.enum(SENIORITY).nullable(),
  min_years_experience: z.number().nullable(),
  employment_type: z.enum(EMPLOYMENT_TYPES).nullable(),
  remote_type: z.enum(REMOTE_TYPES).nullable(),
  allowed_timezones: z.array(z.string()),
  eligible_countries: z.array(z.string()),
  languages: z.array(z.string()),
  salary: z.object({ min: z.number().nullable(), max: z.number().nullable(), currency: nstr, period: z.enum(PERIODS).nullable() }).nullable(),
  visa_sponsorship: z.boolean().nullable(),
  deadline: nstr,
  apply_email: nstr,
  apply_instructions: nstr,
  // scholarships
  degree_levels: z.array(z.enum(DEGREE_LEVELS)),
  fields_of_study: z.array(z.string()),
  host_country: nstr,
  host_institution: nstr,
  funding_type: z.enum(['full', 'partial']).nullable(),
  coverage: z.object({
    tuition: z.boolean().nullable(),
    stipend_amount: z.number().nullable(),
    stipend_currency: nstr,
    stipend_period: z.enum(PERIODS).nullable(),
    travel: z.boolean().nullable(),
    insurance: z.boolean().nullable(),
    housing: z.boolean().nullable(),
  }),
  eligibility: z.object({
    citizenships: z.array(z.string()),
    min_age: z.number().nullable(),
    max_age: z.number().nullable(),
    min_gpa: z.number().nullable(),
    work_experience_years: z.number().nullable(),
    ielts: z.number().nullable(),
    toefl: z.number().nullable(),
  }),
  required_documents: z.array(z.string()),
  number_of_awards: z.number().nullable(),
  ai_essay_policy: nstr,
  // Jobs: the posting re-organized into four sections, from the posting only (empty when the posting does not say).
  sections: z.object({
    about_company: nstr,
    responsibilities: z.array(z.string()),
    requirements: z.array(z.string()),
    offer: z.array(z.string()),
  }),
  unverifiable: z.array(z.string()),
});

/** Normalized listing produced by every connector's normalize(raw). */
export const normalizedListingSchema = z.object({
  type: z.enum(['job', 'scholarship']),
  external_id: z.string().min(1),
  title: z.string().min(1).max(300),
  organization: z.string().min(1).max(200),
  organization_domain: z.string().nullable().default(null),
  logo_url: z.string().nullable().default(null),
  source_url: z.string().url(),
  application_url: z.string().url().nullable().default(null),
  apply_email: z.string().nullable().default(null),
  description_md: z.string().default(''),
  posted_at: z.string().nullable().default(null),
  deadline: z.string().nullable().default(null),
  locations: z.array(z.string()).default([]),
  remote_type: z.enum(REMOTE_TYPES).nullable().default(null),
  allowed_timezones: z.array(z.string()).default([]),
  employment_type: z.enum(EMPLOYMENT_TYPES).nullable().default(null),
  category: z.string().nullable().default(null),
  skills: z.array(z.string()).default([]),
  salary_min: z.number().nullable().default(null),
  salary_max: z.number().nullable().default(null),
  salary_currency: z.string().nullable().default(null),
  salary_period: z.enum(PERIODS).nullable().default(null),
  apply_routes: z.array(z.enum(['api', 'email', 'link'])).default(['link']),
});

// ----------------------------------------------------------------------------- drafting & email

export const draftSchema = z.object({
  subject: nstr,
  body: z.string(),
  // Every factual claim in the body, each mapped to the profile path it comes from.
  facts_used: z.array(z.object({ claim: z.string(), profile_path: z.string() })),
  warnings: z.array(z.string()),
});

export const guidedStepsSchema = z.object({
  steps: z.array(
    z.object({
      text: z.string(),
      who: z.enum(['you', 'prepared']),
      prepared_key: nstr, // answer bank key or document type this step uses
    }),
  ),
  unsure: z.array(z.string()),
});

export const replyClassificationSchema = z.object({
  classified_as: z.enum(['acknowledgement', 'interview_request', 'rejection', 'information_request', 'other']),
  suggested_status: z.enum(['acknowledged', 'interview', 'rejected', 'needs_information']).nullable(),
  summary: z.string(),
});

export const matchExplanationSchema = z.object({
  reasons: z.array(z.string()).max(3),
  gaps: z.array(z.string()),
});

// ----------------------------------------------------------------------------- automation & approvals

export const automationRuleSchema = z.object({
  name: z.string().min(1).max(80),
  scope: z.object({
    types: z.array(z.enum(['job', 'scholarship'])).min(1),
    routes: z.array(z.enum(['api', 'email'])).min(1),
    min_score: z.coerce.number().int().min(70).max(100),
    connectors: z.array(z.string()).default([]),
    categories: z.array(z.enum(CATEGORIES)).default([]),
    resume_document_id: z.uuid(),
  }),
  daily_cap: z.coerce.number().int().min(1).max(20),
  active: z.boolean().default(true),
});

export const reviewActionSchema = z.object({
  application_id: z.uuid(),
  action: z.enum(['approve', 'reject', 'save']),
  payload_hash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

export const emailDraftSchema = z.object({
  to: z.email(),
  subject: z.string().min(1).max(250),
  body: z.string().min(1).max(20000),
  attachments: z.array(z.object({ document_id: z.uuid(), name: z.string() })).max(10),
});

/**
 * Convert a Zod schema to the JSON Schema subset accepted by Claude structured outputs:
 * every object closed (additionalProperties: false) with all keys required; unsupported keywords removed.
 */
export function toStructuredSchema(schema) {
  const json = z.toJSONSchema(schema, { target: 'draft-2020-12', io: 'output', unrepresentable: 'any' });
  const DROP = ['$schema', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'default'];
  const walk = (node) => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== 'object') return node;
    const out = {};
    for (const [k, v] of Object.entries(node)) if (!DROP.includes(k)) out[k] = walk(v);
    if (out.type === 'object' && out.properties) {
      out.additionalProperties = false;
      out.required = Object.keys(out.properties);
    }
    return out;
  };
  return walk(json);
}
