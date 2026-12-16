// Helpers shared by connectors. Every connector implements:
//   meta: { id, type, accessMethod, docs }
//   fetch(ctx, since) -> { items: raw[], etag?, lastModified?, notModified? }
//   normalize(raw, source) -> normalized listing (validated by normalizedListingSchema)
//   applyRoute(listing) -> subset of ['api', 'email', 'link']
//   fetchOne(ctx, externalId) -> raw | null   OPTIONAL: live details for one listing (null = no longer listed).
//     Sources without a per-item endpoint (Remotive: max 4 calls a day; curated scholarships) omit it, and the app
//     links to the original page for the full description instead.
import { canonicalSkills, extractSkills } from '../core/skills.js';
import { parseOffset } from '../core/timezones.js';

export class ConnectorError extends Error {
  constructor(message, { status, retryable = false } = {}) {
    super(message);
    this.name = 'ConnectorError';
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * GET JSON with conditional request headers, a polite User-Agent, timeout and exponential backoff on 429/5xx.
 * Never bypasses blocks: a 401/403 stops the run.
 */
export async function getJson(ctx, url, { etag, lastModified, retries = 3, timeoutMs = 20000, method = 'GET', body } = {}) {
  const fetchFn = ctx.fetch ?? globalThis.fetch;
  for (let attempt = 0; ; attempt++) {
    const headers = { Accept: 'application/json', 'User-Agent': ctx.userAgent ?? 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)' };
    if (etag) headers['If-None-Match'] = etag;
    if (lastModified) headers['If-Modified-Since'] = lastModified;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchFn(url, { method, headers, signal: ctrl.signal, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch (e) {
      clearTimeout(timer);
      if (attempt < retries) {
        await sleep((ctx.backoffBaseMs ?? 1000) * 2 ** attempt);
        continue;
      }
      throw new ConnectorError(`Network error: ${e.message}`, { retryable: true });
    }
    clearTimeout(timer);
    if (res.status === 304) return { notModified: true };
    if (res.status === 429 || res.status >= 500) {
      if (attempt < retries) {
        const ra = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) * 1000 : (ctx.backoffBaseMs ?? 1000) * 2 ** attempt);
        continue;
      }
      throw new ConnectorError(`HTTP ${res.status}`, { status: res.status, retryable: true });
    }
    if (!res.ok) throw new ConnectorError(`HTTP ${res.status}`, { status: res.status });
    const data = await res.json();
    return { data, etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified') };
  }
}

/** Detect remote type from free text such as "Remote - EMEA", "Hybrid (Berlin)", "Anywhere". */
export function remoteTypeFrom(...texts) {
  const t = texts.filter(Boolean).join(' ').toLowerCase();
  if (/\bhybrid\b/.test(t)) return 'hybrid';
  if (/\b(remote|anywhere|worldwide|distributed|work from home)\b/.test(t)) {
    return /\b(remote|anywhere)\b.*\b(us|usa|united states|uk|eu|europe|emea|apac|americas|latam|africa|canada|germany|only)\b|\b(us|usa|uk|eu|europe|emea|apac|americas|latam|canada)\b.*\bremote\b|\butc\s*[+-]/.test(t)
      ? 'remote_regions'
      : 'fully_remote';
  }
  return t.trim() ? 'onsite' : null;
}

/** "UTC-2 to UTC+3" -> ['UTC-2','UTC-1',...,'UTC+3'] */
export function timezonesFrom(text = '') {
  const m = String(text).match(/(?:UTC|GMT)\s*([+-−]\s*\d{1,2})\s*(?:to|-|–|until)\s*(?:UTC|GMT)?\s*([+-−]\s*\d{1,2})/i);
  if (m) {
    const a = parseOffset(`UTC${m[1].replace(/\s/g, '')}`);
    const b = parseOffset(`UTC${m[2].replace(/\s/g, '')}`);
    if (a != null && b != null && Math.abs(b - a) <= 14) {
      const out = [];
      for (let h = Math.min(a, b); h <= Math.max(a, b); h++) out.push(`UTC${h >= 0 ? '+' : '-'}${Math.abs(h)}`);
      return out;
    }
  }
  return [...String(text).matchAll(/(?:UTC|GMT)\s*([+-−]\s*\d{1,2})/gi)].map((x) => `UTC${x[1].replace(/\s|−/g, (c) => (c === '−' ? '-' : ''))}`);
}

const EMPLOYMENT = {
  full_time: 'full_time', 'full-time': 'full_time', fulltime: 'full_time', permanent: 'full_time',
  part_time: 'part_time', 'part-time': 'part_time', contract: 'contract', contractor: 'contract', freelance: 'freelance',
  internship: 'internship', intern: 'internship', temporary: 'temporary', temp: 'temporary',
};
export const employmentTypeFrom = (s) => (s ? EMPLOYMENT[String(s).toLowerCase().trim().replace(/\s+/g, '_')] ?? EMPLOYMENT[String(s).toLowerCase().trim()] ?? null : null);

const CATEGORY_RULES = [
  ['data', /\b(data|analytics|analyst|machine learning|ml|ai engineer|scientist|bi\b|business intelligence)\b/i],
  ['design', /\b(design|designer|ux|ui|product design|graphic|illustrat)/i],
  ['it-software', /\b(engineer|developer|software|devops|sre|backend|frontend|full[- ]?stack|mobile|qa|security|it\b|cloud|programm)/i],
  ['marketing', /\b(marketing|seo|growth|content|copywrit|social media|brand)/i],
  ['sales', /\b(sales|account executive|business development|bdr|sdr)\b/i],
  ['support', /\b(support|customer success|customer service|help ?desk)\b/i],
  ['finance', /\b(finance|accountant|accounting|bookkeep|controller|payroll)\b/i],
  ['media', /\b(writer|editor|journalis|video|media|podcast|translator)\b/i],
  ['education', /\b(teacher|tutor|instructor|education|curriculum)\b/i],
  ['health', /\b(nurse|medical|health|clinical|therap)\b/i],
  ['business', /\b(manager|operations|product|project|hr|recruit|people|business|legal|admin)/i],
];
// Engineers outside software (mechanical, civil, electrical, ...) are not IT jobs.
const NON_SOFTWARE_ENGINEER = /\b(mechanical|industrial|civil|electrical|electromechanical|structural|chemical|agricultural|water|sanitation|wash|environmental|mining|petroleum|biomedical|process|production|maintenance|site|field|construction|hydraulic|geotechnical|irrigation|energy|power|telecom(munications)?)\b[\w/ -]{0,30}?\b(engineer(ing)?|technician)s?\b/gi;
export function categoryFrom(...texts) {
  const t = texts.filter(Boolean).join(' ').replace(NON_SOFTWARE_ENGINEER, ' ');
  return CATEGORY_RULES.find(([, re]) => re.test(t))?.[0] ?? 'other';
}

/** Parse loose salary strings: "$60k - $80k", "€50,000–€65,000 per year", "USD 30/hour". */
export function salaryFrom(text = '') {
  const t = String(text);
  if (!t.trim()) return { min: null, max: null, currency: null, period: null };
  const currency = /€|eur/i.test(t) ? 'EUR' : /£|gbp/i.test(t) ? 'GBP' : /\$|usd/i.test(t) ? 'USD' : /cad/i.test(t) ? 'CAD' : /inr|₹/i.test(t) ? 'INR' : null;
  const nums = [...t.matchAll(/(\d[\d,.]*)\s*(k)?/gi)]
    .map((m) => {
      const n = Number(m[1].replace(/,/g, ''));
      return m[2] ? n * 1000 : n;
    })
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!nums.length) return { min: null, max: null, currency, period: null };
  const period = /hour|hr|\/h\b/i.test(t) ? 'hour' : /month|mo\b/i.test(t) ? 'month' : /week/i.test(t) ? 'week' : /day/i.test(t) ? 'day' : 'year';
  return { min: Math.min(...nums.slice(0, 2)), max: Math.max(...nums.slice(0, 2)), currency, period };
}

export const skillsFrom = (...texts) => canonicalSkills(extractSkills(texts.filter(Boolean).join('\n')));

export const domainOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

export const isoOrNull = (v) => {
  if (v == null || v === '') return null;
  const d = typeof v === 'number' ? new Date(v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
