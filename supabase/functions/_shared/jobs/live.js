// Live listing details from the ORIGINAL SOURCE, so descriptions are never stored in our database.
// Result: { available: true|false|null, listing?, fetched_at, source_url }
//   true  = the source still lists it (listing holds the normalized live data, incl. description_md)
//   false = the source no longer lists it (the cache row, if any, is marked closed and leaves the cache)
//   null  = this source has no per-item endpoint (link to the original page instead)
import { getConnector } from '../connectors/index.js';

export async function fetchLive(admin, { sourceKey, sourceId, externalId, opportunityId }) {
  let q = admin.from('sources').select('id, key, connector, config, name, enabled');
  q = sourceId ? q.eq('id', sourceId) : q.eq('key', sourceKey);
  const { data: source } = await q.maybeSingle();
  const fetched_at = new Date().toISOString();
  if (!source || !externalId) return { available: null, fetched_at };
  const connector = getConnector(source.connector);
  if (typeof connector.fetchOne !== 'function') return { available: null, fetched_at, source: source.name };

  const raw = await connector.fetchOne({ source }, externalId);
  if (!raw) {
    if (opportunityId) await admin.from('opportunities').update({ status: 'closed', closed_at: fetched_at, cache_expires_at: fetched_at }).eq('id', opportunityId);
    return { available: false, fetched_at, source: source.name };
  }
  const listing = connector.normalize(raw, source);
  const expired = listing.deadline && new Date(listing.deadline) < new Date();
  if (opportunityId) await admin.from('opportunities').update({ last_verified: fetched_at, last_seen_at: fetched_at, ...(listing.deadline ? { deadline: listing.deadline } : {}) }).eq('id', opportunityId);
  return { available: !expired, expired: !!expired, listing, fetched_at, source: source.name };
}
