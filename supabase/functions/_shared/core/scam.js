// Listing quality and scam signals. Flagged listings are hidden until an admin reviews them.

const FEE = /\b(application|processing|registration|training|visa|placement|onboarding)\s+(fee|charge|deposit)\b|\bpay\s+(a|the)?\s*(small\s+)?fee\b|\bfee\s+of\s+(\$|usd|€|£|rwf|kes|ngn)/i;
const BANK = /\b(bank\s+(account|details|login)|credit\s+card\s+(number|details)|send\s+(us\s+)?your\s+(bvn|ssn|pin)|western\s+union|moneygram|gift\s+cards?|crypto(currency)?\s+(payment|deposit))\b/i;
const URGENT_MONEY = /\b(guaranteed\s+(job|income|visa)|earn\s+\$?\d{3,}\s*(per|a)\s*(day|hour)|no\s+interview\s+required)\b/i;
const FREE_MAIL = /@(gmail|yahoo|hotmail|outlook|aol|proton(mail)?|icloud|mail|yandex)\.(com|me|ru|net)$/i;

// Employers' own scam warnings ("we will never ask for bank details or a fee") are not requests.
const WARNING = /\b(never|will not|won['’]t|do(es)? not|don['’]t|doesn['’]t|at no (point|time|stage))\b[^.!?\n]{0,80}\b(ask|request|charge|require|collect|solicit)|\bonly be (requested|collected|asked for) after\b|\bclear sign of (a )?(scam|fraud)/i;
/** True when the pattern appears in a sentence that is not a warning or a denial. */
function asked(re, text) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  for (const m of String(text).matchAll(g)) {
    const before = text.slice(0, m.index);
    const start = Math.max(before.search(/[^.!?\n]*$/), 0);
    const endRel = text.slice(m.index).search(/[.!?\n]/);
    const sentence = text.slice(start, endRel < 0 ? undefined : m.index + endRel);
    if (!WARNING.test(sentence)) return true;
  }
  return false;
}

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
// UN Careers lists jobs of every UN entity under un.org; each entity applies or receives mail on its own domain.
const UN_FAMILY = new Set(['un.org', 'undp.org', 'unicef.org', 'unhcr.org', 'wfp.org', 'who.int', 'ilo.org', 'unesco.org', 'fao.org', 'unep.org', 'unops.org',
  'unfpa.org', 'unwomen.org', 'iom.int', 'itu.int', 'wipo.int', 'unctad.org', 'uneca.org', 'unescap.org', 'unece.org', 'cepal.org', 'intracen.org',
  'unido.org', 'ifad.org', 'unaids.org', 'unhabitat.org', 'unrwa.org', 'unodc.org', 'ohchr.org', 'unicc.org', 'unu.edu', 'unitar.org', 'unv.org', 'unfccc.int',
  'cbd.int', 'wmo.int', 'imo.org', 'icao.int', 'upu.int', 'iaea.org', 'unwto.org', 'untourism.int', 'itcilo.org', 'unssc.org', 'unjspf.org', 'un-habitat.org', 'ctbto.org', 'opcw.org']);
const sameOrg = (a, b) => a === b || (UN_FAMILY.has(a) && UN_FAMILY.has(b));
const isAts = (host) => ATS.some((a) => host.endsWith(a)) || ATS_PATTERNS.some((re) => re.test(host));

/**
 * @returns {string[]} flags: 'fee', 'bank_details', 'too_good', 'domain_mismatch', 'free_email', 'no_deadline', 'broken_link', 'no_apply_path'
 */
export function detectFlags(listing, { linkOk } = {}) {
  const flags = [];
  const text = [listing.title, listing.description_md, listing.apply_instructions].filter(Boolean).join('\n');
  // "No fee" statements are fine; only flag positive fee requests.
  if (asked(FEE, text) && !/\b(no|free of|without( any)?)\s+(application\s+)?(fee|charge)s?\b/i.test(text)) flags.push('fee');
  if (asked(BANK, text)) flags.push('bank_details');
  if (URGENT_MONEY.test(text)) flags.push('too_good');

  const orgDomain = listing.organization_domain ? root(listing.organization_domain.replace(/^https?:\/\//, '')) : null;
  const appHost = host(listing.application_url);
  if (orgDomain && appHost && !isAts(appHost) && !sameOrg(root(appHost), orgDomain)) flags.push('domain_mismatch');
  if (listing.apply_email) {
    if (FREE_MAIL.test(listing.apply_email) && listing.type === 'job') flags.push('free_email');
    const mailRoot = root(listing.apply_email.split('@')[1]);
    if (orgDomain && mailRoot && !sameOrg(mailRoot, orgDomain) && !FREE_MAIL.test(listing.apply_email)) flags.push('domain_mismatch');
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
