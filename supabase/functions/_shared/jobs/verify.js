// Daily re-check of open listings: link checks (respecting robots.txt), re-flagging, deadline sweep.
import { isAllowed, parseRobots } from '../core/robots.js';
import { detectFlags, statusFor } from '../core/scam.js';

const UA = 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)';

async function robotsFor(admin, origin) {
  const host = new URL(origin).host;
  const { data } = await admin.from('robots_cache').select('body, fetched_at').eq('host', host).maybeSingle();
  if (data && Date.now() - new Date(data.fetched_at) < 7 * 86400000) return parseRobots(data.body ?? '');
  let body = '';
  try {
    const res = await fetch(`${origin}/robots.txt`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    body = res.ok ? await res.text() : '';
  } catch {
    body = '';
  }
  await admin.from('robots_cache').upsert({ host, body: body.slice(0, 100000), fetched_at: new Date().toISOString() });
  return parseRobots(body);
}

/** true = reachable, false = gone (404/410), null = could not check (blocked by robots, timeouts, 403/429). */
export async function checkLink(admin, url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const rules = await robotsFor(admin, u.origin);
  if (!isAllowed(rules, u.pathname + u.search, 'CareerPilotBot')) return null;
  try {
    let res = await fetch(url, { method: 'HEAD', redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (res.status === 405 || res.status === 501) res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    if (res.status === 404 || res.status === 410) return false;
    if (res.ok) return true;
    return null;
  } catch {
    return null;
  }
}

export async function verifyBatch(admin, { limit = 40 } = {}) {
  await admin.rpc('sweep_deadlines');
  const cutoff = new Date(Date.now() - 20 * 3600000).toISOString();
  const { data: rows } = await admin.from('opportunities').select('*')
    .in('status', ['open', 'closing_soon', 'unverified']).or(`last_verified.is.null,last_verified.lt.${cutoff}`).order('last_verified', { ascending: true, nullsFirst: true }).limit(limit);
  let checked = 0;
  for (const o of rows ?? []) {
    const linkOk = o.application_url ? await checkLink(admin, o.application_url) : null;
    const now = new Date().toISOString();
    if (linkOk === false) {
      // The application page is gone (404/410): treat the listing as no longer available; it leaves the cache.
      await admin.from('opportunities').update({ link_ok: false, status: 'closed', closed_at: now, cache_expires_at: now }).eq('id', o.id);
    } else {
      // Text-based flags (fees, bank details) were set at ingestion from the description, which is not stored:
      // keep them, and only re-evaluate what can be checked from the cached fields.
      const flags = [...new Set([...(o.flags ?? []).filter((f) => f !== 'broken_link'), ...detectFlags(o)])];
      await admin.from('opportunities').update({ link_ok: linkOk, flags, status: statusFor(flags, o.status), last_verified: now }).eq('id', o.id);
    }
    checked++;
  }
  return { checked, remaining: (rows ?? []).length === limit };
}
