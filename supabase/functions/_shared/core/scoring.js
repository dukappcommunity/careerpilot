// Matching engine: stage 1 hard filters (pass/fail), stage 2 weighted score 0–100 with reasons and gaps.
// Pure and deterministic; the LLM is never involved in scoring.
import { canonicalSkill, canonicalSkills, extractSkills } from './skills.js';
import { normalizeOrg, normalizeTitle } from './text.js';
import { convertPay } from './currency.js';
import { bestOverlap, zonesCompatible } from './timezones.js';

export const WEIGHTS_VERSION = 1;
export const DEFAULT_WEIGHTS = {
  job: { skills: 30, semantic: 20, experience: 15, education: 15, preferences: 10, freshness: 5, interests: 5 },
  scholarship: { skills: 10, semantic: 20, experience: 10, education: 30, preferences: 15, freshness: 10, interests: 5 },
};

const LEVEL_RANK = { secondary: 1, certificate: 2, diploma: 2, bachelors: 3, masters: 4, phd: 5, postdoc: 6, other: 0 };
const SENIORITY_YEARS = { intern: [0, 1], junior: [0, 2], mid: [2, 5], senior: [5, 10], lead: [7, 15], executive: [10, 30] };

const lc = (s) => String(s ?? '').toLowerCase().trim();
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const listFmt = (arr, n = 3) => arr.slice(0, n).join(', ') + (arr.length > n ? ` +${arr.length - n}` : '');
const isoCountries = (arr = []) => arr.map((c) => String(c).toUpperCase());

function parseYm(s) {
  if (!s) return null;
  const [y, m = '01'] = String(s).split('-');
  const d = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Total years of work experience with overlapping jobs merged. */
export function yearsOfExperience(experience = [], now = new Date()) {
  const ranges = experience
    .map((e) => [parseYm(e.start_date), e.current || !e.end_date ? now : parseYm(e.end_date)])
    .filter(([a, b]) => a && b && b > a)
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let cur = null;
  for (const [a, b] of ranges) {
    if (!cur || a > cur[1]) {
      if (cur) total += cur[1] - cur[0];
      cur = [a, b];
    } else if (b > cur[1]) cur[1] = b;
  }
  if (cur) total += cur[1] - cur[0];
  return Math.round((total / (365.25 * 24 * 3600 * 1000)) * 10) / 10;
}

export function highestDegree(education = []) {
  return education.reduce((best, e) => ((LEVEL_RANK[e.level] ?? 0) > (LEVEL_RANK[best] ?? 0) ? e.level : best), null);
}

/** Skills the user has: declared skills, certifications, and skills named in their work history. */
export function userSkillSet(profile = {}) {
  const declared = (profile.skills ?? []).map((s) => s.name);
  const fromHistory = (profile.experience ?? []).flatMap((e) => extractSkills([e.title, ...(e.achievements ?? [])].join(' ')));
  const langs = (profile.languages ?? []).map((l) => l.name);
  return new Set(canonicalSkills([...declared, ...fromHistory, ...langs]));
}

function ageAt(birthYear, date) {
  if (!birthYear) return null;
  return (date ?? new Date()).getUTCFullYear() - birthYear;
}

// ----------------------------------------------------------------------------- stage 1: hard filters

/**
 * @returns {{ pass: boolean, failed: string[] }} failed = machine-readable reasons (never shown as a match).
 */
export function hardFilters(ctx, listing, now = new Date()) {
  const failed = [];
  const prefs = ctx.preferences ?? {};
  const job = prefs.job ?? {};
  const sch = prefs.scholarship ?? {};
  const auth = prefs.work_authorization ?? {};
  const mustHave = new Set(job.must_have ?? ['excluded_companies']);
  const profile = ctx.profile ?? {};

  if (!['open', 'closing_soon', 'unverified'].includes(listing.status)) failed.push('status');
  if (listing.deadline && new Date(listing.deadline) < now) failed.push('deadline_passed');

  // Languages the listing requires that the user does not speak (only when the user listed languages).
  const userLangs = new Map((profile.languages ?? []).map((l) => [lc(l.name), l.cefr]));
  if (userLangs.size && (listing.languages ?? []).length) {
    const missing = listing.languages.filter((l) => !userLangs.has(lc(l)));
    if (missing.length === listing.languages.length) failed.push('language');
  }

  if (listing.type === 'job') {
    const excluded = (job.excluded_companies ?? []).map(normalizeOrg).filter(Boolean);
    if (mustHave.has('excluded_companies') && excluded.includes(normalizeOrg(listing.organization))) failed.push('excluded_company');

    const workCountries = isoCountries(auth.authorized_countries?.length ? auth.authorized_countries : job.work_countries ?? []);
    const allowed = isoCountries(listing.eligible_countries ?? []);
    if (allowed.length && workCountries.length && !allowed.some((c) => workCountries.includes(c))) failed.push('work_authorization');
    if (auth.needs_sponsorship && listing.visa_sponsorship === false && ['hybrid', 'onsite'].includes(listing.remote_type)) failed.push('visa');

    if ((mustHave.has('remote_only') || job.remote_only) && ['hybrid', 'onsite'].includes(listing.remote_type)) failed.push('remote_only');
    if (mustHave.has('employment_type') && job.employment_types?.length && listing.employment_type && !job.employment_types.includes(listing.employment_type))
      failed.push('employment_type');
    if (mustHave.has('min_salary') && job.min_salary && (listing.salary_max ?? listing.salary_min) != null) {
      const top = convertPay(listing.salary_max ?? listing.salary_min, { currency: listing.salary_currency, period: listing.salary_period },
        { currency: job.salary_currency || 'USD', period: job.salary_period || 'year' }, ctx.rates);
      if (top != null && top < job.min_salary) failed.push('min_salary');
    }
    if (mustHave.has('timezone') && !zonesCompatible(job.acceptable_timezones ?? [], listing.allowed_timezones ?? [])) failed.push('timezone');
  } else {
    const el = listing.eligibility ?? {};
    const cits = isoCountries(sch.citizenships ?? []);
    const allowedCits = isoCountries(el.citizenships ?? []);
    if (allowedCits.length && cits.length && !allowedCits.some((c) => cits.includes(c))) failed.push('citizenship');
    if ((listing.degree_levels ?? []).length && (sch.degree_levels ?? []).length && !listing.degree_levels.some((l) => sch.degree_levels.includes(l)))
      failed.push('degree_level');
    const age = ageAt(sch.birth_year, listing.deadline ? new Date(listing.deadline) : now);
    if (age != null && ((el.max_age && age > el.max_age) || (el.min_age && age < el.min_age))) failed.push('age');
    const ielts = sch.test_scores?.ielts;
    const minIelts = el.language_tests?.ielts ?? el.ielts;
    if (ielts != null && minIelts && ielts < minIelts) failed.push('language_test');
    if (sch.fully_funded_only && listing.funding_type === 'partial') failed.push('fully_funded_only');
  }
  return { pass: failed.length === 0, failed };
}

// ----------------------------------------------------------------------------- stage 2: factors

function skillsFactor(userSkills, listing) {
  const req = canonicalSkills(listing.skills ?? []);
  const pref = canonicalSkills(listing.preferred_skills ?? []).filter((s) => !req.includes(s));
  if (!req.length && !pref.length) return { value: 0.5, matched: [], missing: [], known: false };
  // Show gaps in the listing's own words ("dbt"), not the canonical group ("data engineering").
  const label = new Map((listing.skills ?? []).map((s) => [canonicalSkill(s), String(s).toLowerCase()]));
  const matched = req.filter((s) => userSkills.has(s));
  const missing = req.filter((s) => !userSkills.has(s)).map((s) => label.get(s) ?? s);
  const prefMatched = pref.filter((s) => userSkills.has(s));
  const reqPart = req.length ? matched.length / req.length : 1;
  const prefPart = pref.length ? prefMatched.length / pref.length : reqPart;
  return { value: clamp(reqPart * 0.8 + prefPart * 0.2), matched: [...matched, ...prefMatched], missing, required: req.length, known: true };
}

function experienceFactor(years, listing) {
  let [lo, hi] = SENIORITY_YEARS[listing.seniority] ?? [null, null];
  if (listing.min_years_experience != null) lo = Number(listing.min_years_experience);
  if (lo == null) return { value: 0.6, known: false };
  if (years == null) return { value: 0.4, known: false, required: lo };
  if (years < lo) return { value: clamp(1 - (lo - years) / Math.max(lo, 1)), known: true, required: lo, short: lo - years };
  if (hi != null && years > hi + 6) return { value: 0.6, known: true, required: lo, over: true };
  return { value: 1, known: true, required: lo };
}

function educationFactor(ctx, listing) {
  const education = ctx.profile?.education ?? [];
  const top = highestDegree(education);
  const sch = ctx.preferences?.scholarship ?? {};
  if (listing.type === 'scholarship') {
    const target = (listing.degree_levels ?? [])[0];
    let levelFit = 0.6;
    if (target && top) {
      const need = (LEVEL_RANK[target] ?? 3) - 1;
      levelFit = (LEVEL_RANK[top] ?? 0) >= need ? 1 : 0.2;
    }
    const fields = (listing.fields_of_study ?? []).map(lc);
    const mine = [...education.map((e) => lc(e.field)), ...(sch.fields ?? []).map(lc)].filter(Boolean);
    const fieldFit = !fields.length ? 0.7 : mine.some((m) => fields.some((f) => f.includes(m) || m.includes(f))) ? 1 : 0.3;
    const minGpa = listing.eligibility?.min_gpa;
    const gpaFit = minGpa && sch.gpa != null ? (sch.gpa >= minGpa ? 1 : 0.2) : 0.8;
    return { value: clamp(levelFit * 0.4 + fieldFit * 0.4 + gpaFit * 0.2), fieldFit, levelFit, gpaShort: minGpa && sch.gpa != null && sch.gpa < minGpa ? minGpa : null };
  }
  const text = (listing.requirements ?? []).join(' ').toLowerCase();
  const wantsDegree = /\b(bachelor|degree|bsc|ba\b|master|msc|phd)\b/.test(text);
  if (!wantsDegree) return { value: 0.8 };
  const wantsMasters = /\b(master|msc|phd)\b/.test(text);
  const rank = LEVEL_RANK[top] ?? 0;
  return { value: rank >= (wantsMasters ? 4 : 3) ? 1 : rank >= 2 ? 0.5 : 0.3, degreeShort: rank < 3 };
}

function preferencesFactor(ctx, listing) {
  const prefs = ctx.preferences ?? {};
  const parts = [];
  const notes = [];
  if (listing.type === 'job') {
    const job = prefs.job ?? {};
    if (job.target_titles?.length) {
      const words = new Set(normalizeTitle(listing.title).split(' '));
      const best = Math.max(...job.target_titles.map((t) => {
        const tw = normalizeTitle(t).split(' ').filter(Boolean);
        return tw.length ? tw.filter((w) => words.has(w)).length / tw.length : 0;
      }));
      parts.push(best);
      if (best >= 0.75) notes.push('title');
    }
    if (job.categories?.length) parts.push(job.categories.includes(listing.category) ? 1 : 0.3);
    if (job.min_salary && (listing.salary_max ?? listing.salary_min) != null) {
      const top = convertPay(listing.salary_max ?? listing.salary_min, { currency: listing.salary_currency, period: listing.salary_period },
        { currency: job.salary_currency || 'USD', period: job.salary_period || 'year' }, ctx.rates);
      if (top != null) {
        parts.push(top >= job.min_salary ? 1 : clamp(top / job.min_salary));
        if (top >= job.min_salary) notes.push('salary');
      }
    }
    const overlap = bestOverlap(ctx.timeZone || 'UTC', listing.allowed_timezones ?? []);
    if (overlap != null) {
      parts.push(clamp(overlap / 6));
      if (overlap >= 4) notes.push('timezone');
    } else if (listing.remote_type === 'fully_remote') {
      parts.push(1);
      notes.push('remote');
    }
    if (job.employment_types?.length && listing.employment_type) parts.push(job.employment_types.includes(listing.employment_type) ? 1 : 0.4);
  } else {
    const sch = prefs.scholarship ?? {};
    if (sch.countries?.length && listing.host_country) {
      const ok = sch.countries.includes(String(listing.host_country).toUpperCase());
      parts.push(ok ? 1 : 0.3);
      if (ok) notes.push('country');
    }
    if (listing.funding_type) {
      parts.push(listing.funding_type === 'full' ? 1 : 0.6);
      if (listing.funding_type === 'full') notes.push('funding');
    }
  }
  return { value: parts.length ? clamp(parts.reduce((a, b) => a + b, 0) / parts.length) : 0.6, notes };
}

function freshnessFactor(listing, now) {
  const posted = listing.posted_at ? new Date(listing.posted_at) : null;
  const days = posted ? (now - posted) / 86400000 : 14;
  let v = days <= 3 ? 1 : clamp(1 - (days - 3) / 27, 0.1);
  if (listing.deadline) {
    const left = (new Date(listing.deadline) - now) / 86400000;
    if (left < 2) v *= 0.4;
    else if (left < 5) v *= 0.8;
  }
  return { value: v };
}

function interestsFactor(ctx, listing) {
  const interests = [...(ctx.preferences?.interests ?? []), ...(ctx.profile?.interests ?? []), ...(ctx.portfolioTopics ?? [])].map(lc).filter(Boolean);
  if (!interests.length) return { value: 0.5 };
  const hay = [listing.title, listing.category, ...(listing.skills ?? []), ...(listing.fields_of_study ?? [])].map(lc).join(' ');
  const hits = interests.filter((i) => hay.includes(i));
  return { value: clamp(hits.length / Math.min(3, interests.length)), hits };
}

export function resolveWeights(kind, personal = {}) {
  const base = { ...DEFAULT_WEIGHTS[kind] };
  const adj = personal?.[kind] ?? {};
  for (const k of Object.keys(base)) if (typeof adj[k] === 'number') base[k] = Math.max(0, base[k] * adj[k]);
  const total = Object.values(base).reduce((a, b) => a + b, 0) || 1;
  for (const k of Object.keys(base)) base[k] = (base[k] / total) * 100;
  return base;
}

/**
 * Score one listing for one user.
 * ctx: { profile, preferences, timeZone, rates, portfolioTopics, similarity (0..1, cosine), yearsExperience }
 * Returns null when a hard filter fails.
 */
export function scoreMatch(ctx, listing, now = new Date()) {
  const filters = hardFilters(ctx, listing, now);
  if (!filters.pass) return null;

  const kind = listing.type;
  const weights = resolveWeights(kind, ctx.preferences?.personal_weights);
  const userSkills = userSkillSet(ctx.profile);
  const years = ctx.yearsExperience ?? yearsOfExperience(ctx.profile?.experience ?? [], now);

  const f = {
    skills: skillsFactor(userSkills, listing),
    semantic: { value: clamp(((ctx.similarity ?? 0.5) - 0.2) / 0.6) },
    experience: experienceFactor(years, listing),
    education: educationFactor(ctx, listing),
    preferences: preferencesFactor(ctx, listing),
    freshness: freshnessFactor(listing, now),
    interests: interestsFactor(ctx, listing),
  };

  const breakdown = {};
  let score = 0;
  for (const [k, w] of Object.entries(weights)) {
    const pts = w * f[k].value;
    breakdown[k] = { value: Math.round(f[k].value * 100) / 100, weight: Math.round(w * 10) / 10, points: Math.round(pts * 10) / 10 };
    score += pts;
  }
  score = Math.round(clamp(score, 0, 100));

  // Reasons: strongest contributors first, each a short factual sentence.
  const candidates = [];
  if (f.skills.known && f.skills.matched.length)
    candidates.push([breakdown.skills.points, f.skills.required
      ? `You have ${f.skills.matched.filter((s) => canonicalSkills(listing.skills ?? []).includes(s)).length} of ${f.skills.required} required skills (${listFmt(f.skills.matched)})`
      : `Matches your skills: ${listFmt(f.skills.matched)}`]);
  if (f.experience.known && f.experience.value >= 0.9) candidates.push([breakdown.experience.points, `Your ${years} years of experience fit the ${f.experience.required}+ years asked`]);
  if (kind === 'scholarship' && f.education.fieldFit === 1) candidates.push([breakdown.education.points, 'Your field of study matches this programme']);
  if (kind === 'scholarship' && f.education.levelFit === 1) candidates.push([breakdown.education.points * 0.9, 'Your current degree qualifies you for this level']);
  if (f.preferences.notes.includes('title')) candidates.push([breakdown.preferences.points, 'Matches a job title you are targeting']);
  if (f.preferences.notes.includes('salary')) candidates.push([breakdown.preferences.points * 0.9, 'Pay meets your minimum']);
  if (f.preferences.notes.includes('timezone')) candidates.push([breakdown.preferences.points * 0.8, 'Working hours overlap well with your time zone']);
  if (f.preferences.notes.includes('remote')) candidates.push([breakdown.preferences.points * 0.5, 'Fully remote']);
  if (f.preferences.notes.includes('country')) candidates.push([breakdown.preferences.points * 0.9, 'In a country you prefer']);
  if (f.preferences.notes.includes('funding')) candidates.push([breakdown.preferences.points * 0.8, 'Fully funded']);
  if (breakdown.semantic.value >= 0.6) candidates.push([breakdown.semantic.points * 0.8, 'Closely matches your background']);
  if (f.interests.hits?.length) candidates.push([breakdown.interests.points, `Related to your interests: ${listFmt(f.interests.hits, 2)}`]);
  const reasons = candidates.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, t]) => t);

  // Gaps link to the profile field that would fix them (only if the user really has that experience).
  const gaps = [];
  for (const s of f.skills.missing ?? []) {
    if (gaps.length >= 3) break;
    gaps.push({ text: `Asks for ${s}; it is not on your profile`, field: 'skills', skill: canonicalSkill(s) });
  }
  if (f.experience.short) gaps.push({ text: `Asks for ${f.experience.required} years of experience; your profile shows ${years}`, field: 'experience' });
  if (f.education.degreeShort) gaps.push({ text: 'Asks for a degree; none is on your profile', field: 'education' });
  if (f.education.gpaShort) gaps.push({ text: `Minimum grade ${f.education.gpaShort}; yours is lower`, field: 'education' });
  if (kind === 'scholarship' && !(ctx.preferences?.scholarship?.citizenships ?? []).length && (listing.eligibility?.citizenships ?? []).length)
    gaps.push({ text: 'Add your citizenship to confirm eligibility', field: 'preferences.citizenships' });

  return { score, breakdown, reasons, gaps, weights_version: WEIGHTS_VERSION };
}

export const SCORE_BANDS = { notify: 70, possible: 50 };
export function band(score, threshold = 70) {
  if (score >= threshold) return 'match';
  if (score >= SCORE_BANDS.possible) return 'possible';
  return 'hidden';
}

/** "Not relevant" feedback nudges personal weights (bounded) and can add an excluded company. */
export function applyFeedback(preferences, listing, reason) {
  const next = structuredClone(preferences ?? {});
  next.personal_weights ??= {};
  const kind = listing.type;
  const w = (next.personal_weights[kind] ??= {});
  const nudge = (k, by) => (w[k] = clamp((w[k] ?? 1) * by, 0.5, 1.5));
  if (reason === 'wrong_skills') nudge('skills', 1.1);
  if (reason === 'wrong_level') nudge('experience', 1.1);
  if (reason === 'wrong_location' || reason === 'wrong_pay') nudge('preferences', 1.1);
  if (reason === 'not_interested') nudge('interests', 1.15);
  if (reason === 'company' && kind === 'job') {
    next.job ??= {};
    next.job.excluded_companies = [...new Set([...(next.job.excluded_companies ?? []), listing.organization])];
  }
  return next;
}
