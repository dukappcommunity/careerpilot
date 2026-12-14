// Cross-source deduplication: organization + normalized title + location, plus embedding similarity.
import { normalizeOrg, normalizeTitle, sha256Hex, stableStringify } from './text.js';

export const SIMILARITY_THRESHOLD = 0.92;

export function dedupeKey(listing) {
  const loc = (listing.remote_type === 'fully_remote' ? 'remote' : (listing.locations ?? [])[0] ?? '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
  return [listing.type, normalizeOrg(listing.organization), normalizeTitle(listing.title), loc].join('|');
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Is `candidate` the same opportunity as `existing`?
 * Same org required; then either the exact key matches or titles are near-identical by embedding.
 */
export function isDuplicate(candidate, existing, threshold = SIMILARITY_THRESHOLD) {
  if (candidate.type !== existing.type) return false;
  if (normalizeOrg(candidate.organization) !== normalizeOrg(existing.organization)) return false;
  if (dedupeKey(candidate) === dedupeKey(existing)) return true;
  if (candidate.embedding && existing.embedding) return cosine(candidate.embedding, existing.embedding) >= threshold;
  return false;
}

/** Hash of the fields that matter, to skip unchanged listings on re-ingestion. */
export function contentHash(n) {
  return sha256Hex(stableStringify({
    t: n.title, o: n.organization, d: n.description_md, dl: n.deadline, a: n.application_url, e: n.apply_email,
    s: [n.salary_min, n.salary_max, n.salary_currency, n.salary_period], l: n.locations, r: n.remote_type,
  }));
}

/** Keep the first of each duplicate group within one batch (e.g. a board listing the same job twice). */
export function dedupeBatch(listings) {
  const seen = new Map();
  for (const l of listings) {
    const k = dedupeKey(l);
    if (!seen.has(k)) seen.set(k, l);
  }
  return [...seen.values()];
}
