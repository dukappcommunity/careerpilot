// Listing quality and scam signals. Flagged listings are hidden until an admin reviews them.

const FEE = /\b(application|processing|registration|training|visa|placement|onboarding)\s+(fee|charge|deposit)\b|\bpay\s+(a|the)?\s*(small\s+)?fee\b|\bfee\s+of\s+(\$|usd|€|£|rwf|kes|ngn)/i;
const BANK = /\b(bank\s+(account|details|login)|credit\s+card\s+(number|details)|send\s+(us\s+)?your\s+(bvn|ssn|pin)|western\s+union|moneygram|gift\s+cards?|crypto(currency)?\s+(payment|deposit))\b/i;
const URGENT_MONEY = /\b(guaranteed\s+(job|income|visa)|earn\s+\$?\d{3,}\s*(per|a)\s*(day|hour)|no\s+interview\s+required)\b/i;
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|aol|proton(mail)?|icloud|mail|yandex)\.(com|me|ru|net)$/i;

const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};
const root = (h) => (h ? h.split('.').slice(-2).join('.') : null);

// Application platforms that legitimately host other organisations' forms.
const ATS = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'workable.com', 'smartrecruiters.com', 'recruitee.com', 'myworkdayjobs.com', 'taleo.net',
  'bamboohr.com', 'jobvite.com', 'icims.com', 'breezy.hr', 'teamtailor.com', 'personio.de', 'remotive.com', 'google.com', 'forms.office.com', 'typeform.com',
  'successfactors.com', 'successfactors.eu', 'csod.com', 'pageuppeople.com'];
// Oracle Recruiting (UNDP, UNFPA, UN Women, NRC…) runs on Oracle Fusion application hosts only, not any oraclecloud.com.
const ATS_PATTERNS = [/\.fa\.[a-z0-9]+\.oraclecloud\.com$/i];
const isAts = (host) => ATS.some((a) => host.endsWith(a)) || ATS_PATTERNS.some((re) => re.test(host));

/**
 * @returns {string[]} flags: 'fee', 'bank_details', 'too_good', 'domain_mismatch', 'free_email', 'no_deadline', 'broken_link', 'no_apply_path'
 */
export function detectFlags(listing, { linkOk } = {}) {
  const flags = [];
  const text = [listing.title, listing.description_md, listing.apply_instructions].filter(Boolean).join('\n');
  // "No fee" statements are fine; only flag positive fee requests.
  if (FEE.test(text) && !/\b(no|free of|without( any)?)\s+(application\s+)?(fee|charge)s?\b/i.test(text)) flags.push('fee');
  if (BANK.test(text)) flags.push('bank_details');
  if (URGENT_MONEY.test(text)) flags.push('too_good');

  const orgDomain = listing.organization_domain ? root(listing.organization_domain.replace(/^https?:\/\//, '')) : null;
  const appHost = host(listing.application_url);
  if (orgDomain && appHost && !isAts(appHost) && root(appHost) !== orgDomain) flags.push('domain_mismatch');
  if (listing.apply_email) {
    if (FREE_MAIL.test(listing.apply_email) && listing.type === 'job') flags.push('free_email');
    const mailRoot = root(listing.apply_email.split('@')[1]);
    if (orgDomain && mailRoot && mailRoot !== orgDomain && !FREE_MAIL.test(listing.apply_email)) flags.push('domain_mismatch');
  }
  if (listing.type === 'scholarship' && !listing.deadline) flags.push('no_deadline');
  if (linkOk === false) flags.push('broken_link');
  if (!listing.application_url && !listing.apply_email && !listing.source_url) flags.push('no_apply_path');
  return [...new Set(flags)];
}

/** Flags that hide the listing until reviewed (scam signals). Others only mark it "unverified". */
export const BLOCKING_FLAGS = ['fee', 'bank_details', 'too_good', 'domain_mismatch'];
export const isBlocked = (flags = []) => flags.some((f) => BLOCKING_FLAGS.includes(f));

export function statusFor(flags, current = 'open') {
  if (isBlocked(flags)) return 'flagged';
  if (flags.includes('no_deadline') || flags.includes('broken_link')) return 'unverified';
  return current === 'flagged' || current === 'unverified' ? 'open' : current;
}
