// Ingestion: run one connector (fetch -> normalize -> enqueue), then process each queued listing
// (LLM extraction, dedupe, flags, embedding, upsert, trigger matching). Small batches; each step is idempotent.
import { getConnector } from '../connectors/index.js';
import { listingExtractionSchema, normalizedListingSchema } from '../core/schemas.js';
import { contentHash, dedupeKey, isDuplicate } from '../core/dedupe.js';
import { detectFlags, statusFor } from '../core/scam.js';
import { detectApplyEmail, emailInstructions } from '../core/routes.js';
import { clip, listingSlug } from '../core/text.js';
import { mergeExtraction } from '../core/merge.js';
import { LlmUnavailable, structured, untrusted } from '../llm.js';
import { sectionsFromText } from '../core/sections.js';
import { embed, listingText, toVector } from '../embeddings.js';
import { listingExtract } from '../prompts/index.js';
import { announce, listingUrl } from '../publish.js';
import { canonicalUrl, inScope, regionRank } from '../core/region.js';

/** A cached listing not seen in the source for this long leaves the cache (tolerates a failed daily run or two). */
export const CACHE_TTL_MS = 3 * 86400000;

/** Step 1 (ingest-source): fetch one source and enqueue its listings. */
export async function runSource(admin, sourceId, { fetchFn } = {}) {
  const { data: source } = await admin.from('sources').select('*').eq('id', sourceId).single();
  if (!source) throw new Error('Unknown source');
  if (!source.enabled) return { skipped: 'disabled' }; // disabling a source stops fetching immediately
  const connector = getConnector(source.connector);
  const { data: run } = await admin.from('ingestion_runs').insert({ source_id: source.id }).select('id').single();

  try {
    // Sources that discover pages (sitemaps) skip pages we already have.
    let knownIds;
    if (connector.meta?.skipKnown) {
      const { data: known } = await admin.from('opportunity_sources').select('external_id').eq('source_id', source.id);
      knownIds = (known ?? []).map((k) => k.external_id);
    }
    const out = await connector.fetch({ source, fetch: fetchFn, knownIds }, source.last_run_at);
    if (out.notModified) {
      await finishRun(admin, run.id, source, 'ok');
      return { run_id: run.id, notModified: true };
    }
    let enqueued = 0;
    let outOfScope = Number(out.outOfScope ?? 0); // connectors that filter before fetching details report it
    for (const raw of out.items) {
      try {
        const n = normalizedListingSchema.parse(connector.normalize(raw, source));
        // Per-source scope, e.g. only a company's Africa and remote roles (sources.config.scope).
        if (!inScope(n, source.config?.scope)) {
          outOfScope++;
          continue;
        }
        await admin.rpc('enqueue', { p_queue: 'ingest', p_message: { kind: 'listing', source_id: source.id, run_id: run.id, listing: n } });
        enqueued++;
      } catch (e) {
        await admin.rpc('add_run_error', { p_run: run.id, p_error: { stage: 'normalize', id: String(raw?.id ?? ''), message: String(e.message).slice(0, 300) } });
      }
    }
    await admin.rpc('bump_run', { p_run: run.id, p_field: 'fetched', p_n: out.items.length });

    // Close listings the source no longer lists (only when this source is the listing's only source).
    let closed = 0;
    const closedUrls = [];
    if (Array.isArray(out.allIds)) {
      const { data: known } = await admin.from('opportunity_sources').select('external_id, opportunity_id').eq('source_id', source.id);
      const live = new Set(out.allIds);
      // Still listed at the source: keep these in the cache (connectors may skip re-reading postings we already have).
      const stillListed = (known ?? []).filter((k) => live.has(k.external_id)).map((k) => k.opportunity_id);
      const seenAt = new Date().toISOString();
      for (let i = 0; i < stillListed.length; i += 200) {
        await admin.from('opportunities').update({ last_seen_at: seenAt, cache_expires_at: new Date(Date.now() + CACHE_TTL_MS).toISOString() })
          .in('id', stillListed.slice(i, i + 200)).not('cache_expires_at', 'is', null);
      }
      for (const k of known ?? []) {
        if (live.has(k.external_id)) continue;
        const { count } = await admin.from('opportunity_sources').select('*', { count: 'exact', head: true }).eq('opportunity_id', k.opportunity_id);
        if (count === 1) {
          // No longer listed at the source: it leaves the cache within the hour (applications keep their history).
          const { data: upd } = await admin.from('opportunities').update({ status: 'closed', closed_at: new Date().toISOString(), cache_expires_at: new Date().toISOString() })
            .eq('id', k.opportunity_id).in('status', ['open', 'closing_soon', 'unverified']).select('id, type, slug');
          closed += upd?.length ?? 0;
          closedUrls.push(...(upd ?? []).map(listingUrl));
        }
      }
    }
    await admin.rpc('bump_run', { p_run: run.id, p_field: 'closed', p_n: closed });
    await announce(closedUrls);
    await admin.from('sources').update({ etag: out.etag ?? null, last_modified: out.lastModified ?? null }).eq('id', source.id);
    await finishRun(admin, run.id, source, 'ok');
    return { run_id: run.id, enqueued, out_of_scope: outOfScope, closed };
  } catch (e) {
    await admin.rpc('add_run_error', { p_run: run.id, p_error: { stage: 'fetch', message: String(e.message).slice(0, 300) } });
    await finishRun(admin, run.id, source, 'failed', e);
    throw e;
  }
}

/**
 * A failure that will not fix itself: the board is gone (404/410) or a required setting is missing.
 * Such a source is paused automatically (after 3 runs for "not found", at once for a missing setting).
 */
export function pauseReason(error, failures) {
  const msg = String(error?.message ?? '');
  if (/config\.|appname|missing or invalid|is required|must be/i.test(msg)) return `paused: ${msg.slice(0, 160)}`;
  if ((error?.status === 404 || error?.status === 410 || /HTTP 40[4]|HTTP 410/.test(msg)) && failures >= 3) return 'paused: the source answered "not found" 3 runs in a row (board moved or closed)';
  return null;
}

async function finishRun(admin, runId, source, status, error = null) {
  await admin.from('ingestion_runs').update({ finished_at: new Date().toISOString(), status }).eq('id', runId);
  const failures = status === 'failed' ? (source.consecutive_failures ?? 0) + 1 : 0;
  const pause = status === 'failed' ? pauseReason(error, failures) : null;
  await admin.from('sources').update({
    last_run_at: new Date().toISOString(), consecutive_failures: failures,
    ...(pause ? { enabled: false, tos_notes: `${source.tos_notes ?? ''} [${new Date().toISOString().slice(0, 10)} ${pause}]`.trim().slice(0, 2000) } : {}),
  }).eq('id', source.id);
  if (pause) {
    const { data: admins } = await admin.from('users').select('id').eq('role', 'admin');
    for (const a of admins ?? [])
      await admin.from('notifications').upsert(
        { user_id: a.id, type: 'system', channel: 'in_app', title: `Source paused: ${source.name}`, body: pause, link: '/app/admin/sources', sent_at: new Date().toISOString(), dedupe_key: `source-paused:${source.id}:${runId}` },
        { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
      );
    return;
  }
  if (failures >= 2) {
    // Alert admins: a source failed 2 runs in a row.
    const { data: admins } = await admin.from('users').select('id').eq('role', 'admin');
    for (const a of admins ?? [])
      await admin.from('notifications').upsert(
        { user_id: a.id, type: 'system', channel: 'email', title: `Source failing: ${source.name}`, body: `${failures} failed runs in a row.`, link: '/app/admin/sources', dedupe_key: `source-fail:${source.id}:${failures}` },
        { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
      );
  }
}

export { mergeExtraction };

export async function extractFields(n, admin = null) {
  try {
    const { data } = await structured({
      prompt: listingExtract,
      schema: listingExtractionSchema,
      effort: 'low',
      track: admin ? { admin } : undefined,
      content: [{ type: 'text', text: `Listing type: ${n.type}\nTitle: ${n.title}\nOrganization: ${n.organization}\nLocations: ${n.locations.join('; ')}\n\n${untrusted('listing', clip(n.description_md, 30000))}` }],
    });
    return data;
  } catch (e) {
    if (e instanceof LlmUnavailable) return null;
    throw e;
  }
}

/** Step 2 (process-queue): one listing. */
export async function processListing(admin, msg) {
  const { source_id: sourceId, run_id: runId } = msg;
  const n = normalizedListingSchema.parse(msg.listing);
  const { data: source } = await admin.from('sources').select('id, enabled, connector, config').eq('id', sourceId).single();
  if (!source?.enabled) return { skipped: 'source disabled' };
  const hash = await contentHash(n);
  const now = new Date().toISOString();
  // The listing cache keeps a row only while the source keeps listing it (refreshed on every daily run).
  // Sources that cannot say what is still listed (sitemaps keep old pages) keep a listing until 30 days after its
  // deadline, or 45 days without one; the daily link check closes pages that disappear sooner.
  const noAllIds = getConnector(source.connector).meta?.noAllIds;
  const cacheExpiresAt = source.connector === 'manual' ? null
    : noAllIds ? new Date((n.deadline ? Date.parse(n.deadline) + 30 * 86400000 : Date.now() + 45 * 86400000)).toISOString()
    : new Date(Date.now() + CACHE_TTL_MS).toISOString();
  const seen = { last_seen_at: now, last_verified: now, cache_expires_at: cacheExpiresAt };

  const { data: link } = await admin.from('opportunity_sources').select('opportunity_id').eq('source_id', sourceId).eq('external_id', n.external_id).maybeSingle();
  if (link) {
    const { data: existing } = await admin.from('opportunities').select('id, content_hash, status').eq('id', link.opportunity_id).single();
    await admin.from('opportunity_sources').update({ last_seen: now }).eq('source_id', sourceId).eq('external_id', n.external_id);
    if (existing?.content_hash === hash) {
      await admin.from('opportunities').update(seen).eq('id', existing.id);
      return { unchanged: existing.id };
    }
  }

  const raw = n.description_md ?? '';
  const extracted = await extractFields(n, admin);
  const merged = mergeExtraction(n, extracted, `${raw}\n${n.apply_email ?? ''}`);
  const applyEmail = merged.apply_email ?? n.apply_email ?? detectApplyEmail(raw);
  // Without the AI step (or when it found nothing), the four sections come from the posting's own headings.
  if (n.type === 'job' && !merged.description_sections) merged.description_sections = sectionsFromText(raw, n.organization);
  // Only compact fields are cached. The description is used here (extraction, flags, embedding) and then dropped:
  // it is fetched live from the source when someone opens the listing.
  const row = {
    type: n.type, external_id: n.external_id, title: n.title, organization: n.organization, organization_domain: n.organization_domain, logo_url: n.logo_url,
    source_id: sourceId, source_url: n.source_url, application_url: n.application_url,
    posted_at: n.posted_at, locations: n.locations, content_hash: hash, ...seen,
    remote_type: n.remote_type, employment_type: n.employment_type, category: n.category ?? 'other', skills: n.skills,
    salary_min: n.salary_min, salary_max: n.salary_max, salary_currency: n.salary_currency, salary_period: n.salary_period,
    allowed_timezones: n.allowed_timezones, deadline: n.deadline,
    ...Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined)),
    apply_email: applyEmail,
    apply_routes: [...new Set([...(n.apply_routes ?? ['link']), ...(applyEmail ? ['email'] : [])])],
  };
  if (row.type === 'scholarship') row.category = 'scholarships';
  // Rwanda first, then East Africa, Africa and roles open worldwide (public lists sort by this, then by date).
  row.region_rank = regionRank(row);
  if (!row.summary) row.summary = null; // no LLM: the public page shows key facts only and stays noindex until reviewed
  if (row.apply_instructions == null && applyEmail) {
    const notes = emailInstructions(raw);
    // Plain sentences (descriptions are not stored, so the send step re-reads these instructions).
    const say = { subject_reference: (v) => `Quote reference ${v} in the subject`, pdf_only: () => 'PDF only', subject_format: (v) => `Use the subject "${v}"` };
    row.apply_instructions = notes.length ? notes.map((x) => say[x.kind]?.(x.value) ?? x.kind).join('. ') : null;
  }
  const withText = { ...row, description_md: raw };
  const flags = detectFlags(withText);
  row.flags = flags;
  const [vec] = await embed([listingText(withText)], 'document');
  row.embedding = toVector(vec);

  if (link) {
    const { data: cur } = await admin.from('opportunities').select('status').eq('id', link.opportunity_id).single();
    // Reopen a closed/expired listing only if its deadline is in the future again; the sweep re-expires otherwise.
    const reopen = ['closed', 'expired'].includes(cur?.status) && (!row.deadline || new Date(row.deadline) > new Date());
    row.status = statusFor(flags, reopen ? 'open' : cur?.status ?? 'open');
    if (reopen) row.closed_at = null;
    const { data: upd } = await admin.from('opportunities').update(row).eq('id', link.opportunity_id).select('type, slug').single();
    if (upd) await announce([listingUrl(upd)]);
    await admin.rpc('bump_run', { p_run: runId, p_field: 'updated' });
    await admin.rpc('enqueue', { p_queue: 'match', p_message: { kind: 'listing', opportunity_id: link.opportunity_id } });
    return { updated: link.opportunity_id };
  }

  // Listings this source already has: a source never duplicates itself (its own board says they are different jobs).
  const { data: ownLinks } = await admin.from('opportunity_sources').select('opportunity_id').eq('source_id', sourceId);
  const own = new Set((ownLinks ?? []).map((l) => l.opportunity_id));

  // Cross-source dedupe 1: the same apply page (ignoring tracking parameters) is the same opportunity.
  const canon = canonicalUrl(row.application_url ?? row.source_url);
  if (canon) {
    const urls = [...new Set([row.application_url, row.source_url, canon, `https://${canon.replace(/^https?:\/\//, '')}`, `https://www.${canon.replace(/^https?:\/\//, '')}`].filter(Boolean))];
    const { data: sameUrl } = await admin.from('opportunities').select('id, application_url, source_url').eq('type', n.type)
      .in('status', ['open', 'closing_soon', 'unverified', 'flagged', 'pending_review']).in('application_url', urls).limit(5);
    const hit = (sameUrl ?? []).find((o) => !own.has(o.id) && canonicalUrl(o.application_url) === canon);
    if (hit) {
      await admin.from('opportunity_sources').upsert({ opportunity_id: hit.id, source_id: sourceId, external_id: n.external_id, source_url: n.source_url, last_seen: now });
      await admin.from('opportunities').update({ last_seen_at: now, ...(cacheExpiresAt ? { cache_expires_at: cacheExpiresAt } : {}) }).eq('id', hit.id);
      return { duplicate_of: hit.id, key: canon };
    }
  }

  // Cross-source dedupe 2: same organization, then key or embedding similarity.
  const { data: sameOrg } = await admin.from('opportunities').select('id, type, title, organization, remote_type, locations, embedding')
    .eq('type', n.type).ilike('organization', n.organization.replace(/[%_]/g, '')).in('status', ['open', 'closing_soon', 'unverified', 'flagged']).limit(50);
  const candidate = { ...row, embedding: vec };
  const dup = (sameOrg ?? []).filter((o) => !own.has(o.id)).find((o) => isDuplicate(candidate, { ...o, embedding: typeof o.embedding === 'string' ? JSON.parse(o.embedding) : o.embedding }));
  if (dup) {
    await admin.from('opportunity_sources').upsert({ opportunity_id: dup.id, source_id: sourceId, external_id: n.external_id, source_url: n.source_url, last_seen: now });
    await admin.from('opportunities').update({ last_seen_at: now, ...(cacheExpiresAt ? { cache_expires_at: cacheExpiresAt } : {}) }).eq('id', dup.id);
    return { duplicate_of: dup.id, key: dedupeKey(row) };
  }

  row.status = statusFor(flags, 'open');
  // Sources whose facts come from reading a page (official_pages) wait for an admin before publication.
  if (source.config?.review_new && row.status !== 'flagged') row.status = 'pending_review';
  row.slug = listingSlug({ title: n.title, organization: n.organization, remote: n.remote_type === 'fully_remote', externalKey: `${source.connector}:${n.external_id}` });
  let { data: created, error } = await admin.from('opportunities').insert(row).select('id, status, type, slug').single();
  if (error && /opportunities_slug_key/.test(error.message)) {
    // Another listing already uses this address (e.g. one that earlier absorbed this posting): use a longer one.
    row.slug = listingSlug({ title: n.title, organization: n.organization, remote: n.remote_type === 'fully_remote', externalKey: `${source.connector}:${n.external_id}:${sourceId}` });
    ({ data: created, error } = await admin.from('opportunities').insert(row).select('id, status, type, slug').single());
  }
  if (error) throw new Error(`insert failed: ${error.message}`);
  await admin.from('opportunity_sources').insert({ opportunity_id: created.id, source_id: sourceId, external_id: n.external_id, source_url: n.source_url });
  await admin.rpc('bump_run', { p_run: runId, p_field: 'new' });
  if (created.status === 'flagged') await admin.rpc('bump_run', { p_run: runId, p_field: 'flagged' });
  else if (created.status !== 'pending_review') {
    await admin.rpc('enqueue', { p_queue: 'match', p_message: { kind: 'listing', opportunity_id: created.id } });
    await announce([listingUrl(created)]);
  }
  return { created: created.id, status: created.status };
}
