import { differenceInCalendarDays, differenceInHours, formatDistanceToNowStrict } from 'date-fns';
import { formatInTimeZone } from 'date-fns-tz';
import { convertPay, formatMoney } from '@core/currency.js';

export const DEFAULT_TZ = 'Africa/Kigali';

export function fmtDate(d, tz = DEFAULT_TZ, pattern = 'd MMM yyyy') {
  if (!d) return null;
  try {
    return formatInTimeZone(new Date(d), tz || DEFAULT_TZ, pattern);
  } catch {
    return new Date(d).toDateString();
  }
}
export const fmtDateTime = (d, tz) => fmtDate(d, tz, "d MMM yyyy, HH:mm (zzz)");

/** "3 days left", "Closes in 5 hours", "Closed" */
export function deadlineLabel(deadline, now = new Date()) {
  if (!deadline) return { text: 'No deadline listed', tone: 'muted' };
  const d = new Date(deadline);
  if (d < now) return { text: 'Closed', tone: 'danger' };
  const hours = differenceInHours(d, now);
  if (hours < 48) return { text: `${hours} hour${hours === 1 ? '' : 's'} left`, tone: 'danger' };
  const days = differenceInCalendarDays(d, now);
  return { text: `${days} days left`, tone: days <= 7 ? 'warn' : 'muted' };
}

export const ago = (d) => (d ? formatDistanceToNowStrict(new Date(d), { addSuffix: true }) : '');

const PERIOD_LABEL = { hour: '/hr', day: '/day', week: '/wk', month: '/mo', year: '/yr' };

/** Pay in the listing's currency, plus the user's currency when different. */
export function payLabel(o, { currency, period, rates } = {}) {
  if (o.salary_min == null && o.salary_max == null) return null;
  const cur = o.salary_currency || 'USD';
  const per = o.salary_period || 'year';
  const range = (a, b, c) => (a != null && b != null && a !== b ? `${formatMoney(a, c)}–${formatMoney(b, c)}` : formatMoney(a ?? b, c));
  const base = `${range(o.salary_min, o.salary_max, cur)}${PERIOD_LABEL[per] ?? ''}`;
  if (!currency || !rates || (currency === cur && (period ?? per) === per)) return { base };
  const target = { currency, period: period ?? per };
  const a = convertPay(o.salary_min, { currency: cur, period: per }, target, rates);
  const b = convertPay(o.salary_max, { currency: cur, period: per }, target, rates);
  if (a == null && b == null) return { base };
  return { base, converted: `≈ ${range(a && Math.round(a), b && Math.round(b), currency)}${PERIOD_LABEL[target.period]}` };
}

export const REMOTE_LABEL = { fully_remote: 'Fully remote', remote_regions: 'Remote (regions)', hybrid: 'Hybrid', onsite: 'On-site' };
/** Work arrangement (database column work_arrangement): hybrid is its own category, never remote or on-site. */
export const WORK_LABEL = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site (full-time)', part_time: 'Part-time' };
export const WORK_KEYS = Object.keys(WORK_LABEL);
/** Short card label, from the same rules as the database column (works before the column exists too). */
export function workLabel(o = {}) {
  if (o.employment_type === 'part_time') return o.remote_type === 'fully_remote' || o.remote_type === 'remote_regions' ? 'Part-time · Remote' : 'Part-time';
  if (o.remote_type === 'fully_remote' || o.remote_type === 'remote_regions') return 'Remote';
  if (o.remote_type === 'hybrid') return 'Hybrid';
  if (o.remote_type === 'onsite') return o.employment_type === 'full_time' ? 'Full-time · On-site' : 'On-site';
  return null;
}
export const EMPLOYMENT_LABEL = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', freelance: 'Freelance', internship: 'Internship', temporary: 'Temporary' };
export const LEVEL_LABEL = { bachelors: "Bachelor's", masters: "Master's", phd: 'PhD', postdoc: 'Postdoc', diploma: 'Diploma', certificate: 'Certificate', secondary: 'Secondary', other: 'Other' };
export const CATEGORY_LABEL = {
  'it-software': 'IT & Software', data: 'Data', design: 'Design', business: 'Business', media: 'Media', marketing: 'Marketing', sales: 'Sales',
  support: 'Support', finance: 'Finance', education: 'Education', health: 'Health', other: 'Other', scholarships: 'Scholarships',
};
export const STATUS_LABEL = {
  discovered: 'Discovered', saved: 'Saved', needs_information: 'Incomplete: needs information', ready_for_review: 'Pending your review', approved: 'Approved, sending',
  submitted: 'Submitted', acknowledged: 'Acknowledged', interview: 'Interview / Shortlisted', offer: 'Offer / Awarded', rejected: 'Rejected',
  withdrawn: 'Withdrawn', expired: 'Expired', needs_check: 'Needs check', send_manually: 'Send manually',
};

export function countryName(code, locale = 'en') {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code.toUpperCase());
  } catch {
    return code;
  }
}

export { initials } from './initials';
