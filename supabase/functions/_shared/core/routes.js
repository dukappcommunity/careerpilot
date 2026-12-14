// Choosing the application route: official apply API (only when authorized) > email > manual guidance.

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const APPLY_CONTEXT = /(send|email|e-mail|submit|forward|apply)[^.\n]{0,80}(cv|resume|résumé|application|cover letter|portfolio)|(cv|resume|application)[^.\n]{0,60}(to|at)\s*$/i;
const NOT_APPLY = /^(privacy|gdpr|dpo|accommodat|accessibility|support|help|noreply|no-reply|security|abuse|press|media)/i;

/** Find an application email in listing text ("send your CV to …", mailto links). Returns the best candidate or null. */
export function detectApplyEmail(text = '') {
  const t = String(text);
  const mailto = [...t.matchAll(/mailto:([^)\s"'?]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const candidates = [];
  for (const m of t.matchAll(EMAIL_RE)) {
    const email = m[0].replace(/[.,;:]+$/, '');
    const before = t.slice(Math.max(0, m.index - 140), m.index);
    const local = email.split('@')[0];
    if (NOT_APPLY.test(local)) continue;
    const score = (APPLY_CONTEXT.test(before) ? 2 : 0) + (mailto.includes(email) ? 1 : 0) + (/^(jobs|careers|hr|recruit|talent|apply|hiring|scholarship|admission)/i.test(local) ? 1 : 0);
    candidates.push({ email: email.toLowerCase(), score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0] && candidates[0].score >= 2 ? candidates[0].email : null;
}

/** Extra instructions to follow in an email application (reference in subject, PDF only, ...). */
export function emailInstructions(text = '') {
  const notes = [];
  const ref = String(text).match(/\b(ref(?:erence)?\.?\s*(?:no\.?|number|code)?\s*[:#]?\s*)([A-Z0-9][A-Z0-9/-]{2,20})\b/i);
  if (ref && /\d/.test(ref[2])) notes.push({ kind: 'subject_reference', value: ref[2] });
  if (/\bpdf (format )?only\b|\bonly (in )?pdf\b|\bas a pdf\b|\bin pdf format\b/i.test(text)) notes.push({ kind: 'pdf_only' });
  const subject = String(text).match(/subject (line )?["“']([^"”']{3,120})["”']/i);
  if (subject) notes.push({ kind: 'subject_format', value: subject[2] });
  return notes;
}

/**
 * @param listing        opportunity row (apply_routes from the connector, apply_email, application_url)
 * @param integrations   { authorizedApiSources: Set<source_id> } apply APIs we hold employer/partner credentials for
 */
export function chooseRoute(listing, integrations = {}) {
  const routes = listing.apply_routes ?? ['link'];
  if (routes.includes('api') && integrations.authorizedApiSources?.has(listing.source_id)) return 'api';
  if (listing.apply_email || routes.includes('email')) return listing.apply_email ? 'email' : 'manual';
  return 'manual';
}

export const ROUTE_CTA = { api: 'Review and apply', email: 'Review email', manual: 'Start guided application' };
