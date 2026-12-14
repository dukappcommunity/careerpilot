// Time zone helpers: UTC offsets, IANA -> offset, working-hours overlap.

/** "UTC+3", "UTC-05:30", "GMT+1", "+02:00", "UTC" -> offset in hours, or null. */
export function parseOffset(s) {
  if (s == null) return null;
  const t = String(s).trim().toUpperCase();
  if (t === 'UTC' || t === 'GMT' || t === 'Z') return 0;
  const m = t.match(/^(?:UTC|GMT)?\s*([+-−])\s*(\d{1,2})(?::?(\d{2}))?$/);
  if (!m) return null;
  const sign = m[1] === '-' || m[1] === '−' ? -1 : 1;
  return sign * (Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0));
}

/** Current UTC offset (hours) of an IANA zone, e.g. Africa/Kigali -> 2. */
export function ianaOffset(zone, at = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(at);
    const name = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
    return parseOffset(name) ?? 0;
  } catch {
    return null;
  }
}

export function toOffset(zoneOrOffset) {
  const direct = parseOffset(zoneOrOffset);
  if (direct != null) return direct;
  return ianaOffset(zoneOrOffset);
}

export const formatOffset = (h) => `UTC${h >= 0 ? '+' : '−'}${Math.floor(Math.abs(h))}${Math.abs(h) % 1 ? ':' + String(Math.round((Math.abs(h) % 1) * 60)).padStart(2, '0') : ''}`;

/** Hours of overlap between two 9:00–17:00 working days at the given offsets. */
export function workdayOverlap(offsetA, offsetB, start = 9, end = 17) {
  const a = [start - offsetA, end - offsetA];
  let best = 0;
  for (const shift of [-24, 0, 24]) {
    const b = [start - offsetB + shift, end - offsetB + shift];
    best = Math.max(best, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
  }
  return Math.max(0, Math.round(best * 10) / 10);
}

/**
 * Best working-hours overlap between the user's zone and any zone the employer allows.
 * Returns null when the listing does not restrict time zones.
 */
export function bestOverlap(userZone, allowed = []) {
  const u = toOffset(userZone);
  const offsets = allowed.map(toOffset).filter((x) => x != null);
  if (u == null || offsets.length === 0) return null;
  return Math.max(...offsets.map((o) => workdayOverlap(u, o)));
}

/** True when any acceptable zone falls inside the listing's allowed set (±1h tolerance). */
export function zonesCompatible(acceptable = [], allowed = []) {
  if (!acceptable.length || !allowed.length) return true;
  const a = acceptable.map(toOffset).filter((x) => x != null);
  const b = allowed.map(toOffset).filter((x) => x != null);
  if (!a.length || !b.length) return true;
  return a.some((x) => b.some((y) => Math.abs(x - y) <= 1));
}
