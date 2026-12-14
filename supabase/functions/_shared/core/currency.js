// Pay conversion: currency (via USD rates) and period (hour/day/week/month/year).

const HOURS = { hour: 1, day: 8, week: 40, month: 40 * 52 / 12, year: 40 * 52 };

/** rates: { USD: 1, EUR: 0.92, ... } meaning 1 USD = rate units. */
export function convertAmount(amount, from, to, rates) {
  if (amount == null || !Number.isFinite(Number(amount))) return null;
  const f = (from || 'USD').toUpperCase();
  const t = (to || 'USD').toUpperCase();
  if (f === t) return Number(amount);
  const rf = rates?.[f];
  const rt = rates?.[t];
  if (!rf || !rt) return null;
  return (Number(amount) / rf) * rt;
}

export function convertPeriod(amount, from = 'year', to = 'year') {
  if (amount == null) return null;
  return (Number(amount) / (HOURS[from] ?? HOURS.year)) * (HOURS[to] ?? HOURS.year);
}

export function convertPay(amount, { currency, period }, target, rates) {
  const c = convertAmount(amount, currency, target.currency, rates);
  return c == null ? null : convertPeriod(c, period || 'year', target.period || 'year');
}

export function formatMoney(amount, currency = 'USD', locale = 'en') {
  if (amount == null) return null;
  try {
    const compact = amount >= 100000;
    // Compact keeps one decimal (1,234,567 -> $1.2M); standard drops cents on large amounts.
    return new Intl.NumberFormat(locale, { style: 'currency', currency, notation: compact ? 'compact' : 'standard', maximumFractionDigits: compact ? 1 : amount >= 1000 ? 0 : 2 }).format(amount);
  } catch {
    return `${Math.round(amount)} ${currency}`;
  }
}
