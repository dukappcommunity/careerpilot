// System-admin tools (MFA required): source registry, scholarship curation by URL, listing review, health stats.
import { z } from 'zod';
import { HttpError, audit, json, readJson, requireAdmin, serve } from '../_shared/http.js';
import { htmlToMarkdown, listingSlug } from '../_shared/core/text.js';
import { isAllowed, parseRobots } from '../_shared/core/robots.js';
import { detectFlags } from '../_shared/core/scam.js';
import { extractFields, mergeExtraction } from '../_shared/jobs/ingest.js';
import { embed, listingText, toVector } from '../_shared/embeddings.js';
import { runSource } from '../_shared/jobs/ingest.js';
import { CONNECTORS } from '../_shared/connectors/index.js';
import { regionRank } from '../_shared/core/region.js';
import { sectionsFromText } from '../_shared/core/sections.js';
import { detectPortal, portalsInHtml } from '../_shared/core/portal.js';

const UA = 'CareerPilotBot/1.0 (+https://careerpilot.app/editorial-policy)';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('stats') }),
  z.object({ action: z.literal('update_source'), source_id: z.uuid(), patch: z.object({
    enabled: z.boolean().optional(), tos_url: z.url().optional(), tos_reviewed_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), tos_notes: z.string().max(2000).optional(),
    republish_allowed: z.boolean().optional(), allow_structured_data: z.boolean().optional(), attribution: z.string().max(300).nullable().optional(),
    schedule_hour: z.number().int().min(0).max(23).optional(), schedule_minute: z.number().int().min(0).max(59).optional(), schedule_every_hours: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(6), z.literal(8), z.literal(12), z.literal(24)]).optional(),
    config: z.record(z.string(), z.any()).optional(), rate_limit_per_min: z.number().int().min(1).max(600).optional(),
  }) }),
  z.object({ action: z.literal('create_source'), source: z.object({
    key: z.string().regex(/^[a-z0-9:_-]+$/), connector: z.string().refine((c) => c in CONNECTORS, 'Unknown connector'), name: z.string().min(2).max(120),
    type: z.enum(['job', 'scholarship', 'mixed']), access_method: z.enum(['official_api', 'feed', 'licensed_provider', 'permitted_crawl', 'manual_curation']),
    config: z.record(z.string(), z.any()).default({}), tos_url: z.url().optional(), attribution: z.string().max(300).optional(),
  }) }),
  z.object({ action: z.literal('run_source'), source_id: z.uuid() }),
  z.object({ action: z.literal('reprocess_listings') }),
  z.object({ action: z.literal('discover_portal'), url: z.url({ protocol: /^https$/ }) }),
  z.object({ action: z.literal('add_portal'), connector: z.enum(['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'workday', 'oracle_hcm', 'un_careers']),
    config: z.record(z.string(), z.any()), name: z.string().min(2).max(120), company: z.string().min(2).max(120), scope: z.enum(['', 'africa_or_remote', 'remote']).default('') }),
  z.object({ action: z.literal('curate_url'), url: z.url({ protocol: /^https$/ }), type: z.enum(['job', 'scholarship']).default('scholarship'), organization: z.string().min(2).max(200), title: z.string().min(2).max(300) }),
  z.object({ action: z.literal('support_documents'), email: z.email() }),
  z.object({ action: z.literal('review_listing'), opportunity_id: z.uuid(), decision: z.enum(['publish', 'reject', 'close']), patch: z.record(z.string(), z.any()).optional() }),
]);

const EDITABLE = ['title', 'organization', 'summary', 'deadline', 'deadline_tz', 'application_url', 'apply_email', 'category', 'degree_levels', 'fields_of_study', 'host_country',
  'host_institution', 'funding_type', 'coverage', 'eligibility', 'required_documents', 'number_of_awards', 'ai_essay_policy', 'salary_min', 'salary_max', 'salary_currency', 'salary_period', 'remote_type', 'allowed_timezones', 'eligible_countries'];

serve(async (req) => {
  const { user, admin } = await requireAdmin(req);
  const body = await readJson(req, Body);
  const log = (action, target, details = {}) => audit(admin, { userId: user.id, actor: 'admin', action, target, details });

  switch (body.action) {
    case 'stats': {
      const since = new Date(Date.now() - 7 * 86400000).toISOString();
      const [{ data: runs }, { data: depths }, { count: pending }, { count: flagged }, { data: apps }, { data: failedMail }] = await Promise.all([
        admin.from('ingestion_runs').select('*, source:sources(name)').gte('started_at', since).order('started_at', { ascending: false }).limit(100),
        admin.rpc('queue_depths'),
        admin.from('opportunities').select('*', { count: 'exact', head: true }).eq('status', 'pending_review'),
        admin.from('opportunities').select('*', { count: 'exact', head: true }).eq('status', 'flagged'),
        admin.from('applications').select('status, route').in('route', ['api', 'email']).gte('updated_at', since),
        admin.from('email_messages').select('id').eq('status', 'failed').gte('created_at', since),
      ]);
      const { data: dbSize } = await admin.rpc('database_size_mb');
      const { data: monitoring } = await admin.rpc('monitoring_summary', { p_days: 30 });
      const submitted = (apps ?? []).filter((a) => a.status === 'submitted').length;
      const failed = (apps ?? []).filter((a) => ['send_manually', 'needs_check'].includes(a.status)).length;
      return json(req, { runs, queue_depths: depths ?? {}, pending_review: pending, flagged, submissions: { submitted, failed, error_rate: submitted + failed ? failed / (submitted + failed) : 0 }, email_failures: failedMail?.length ?? 0, database_mb: dbSize, database_limit_mb: Number(Deno.env.get('DB_LIMIT_MB') ?? 500), monitoring });
    }
    case 'update_source': {
      if (body.patch.enabled) {
        // Sources that cannot run without a setting are not switched on without it.
        const { data: cur } = await admin.from('sources').select('connector, config').eq('id', body.source_id).single();
        const cfg = { ...(cur?.config ?? {}), ...(body.patch.config ?? {}) };
        if (cur?.connector === 'reliefweb' && !cfg.appname) throw new HttpError(400, 'Add the ReliefWeb app name (Terms → ReliefWeb app name) before switching this source on. Request one at apidoc.reliefweb.int.');
      }
      const { error } = await admin.from('sources').update(body.patch).eq('id', body.source_id);
      if (error) throw new HttpError(400, /reviewed_before_enable/.test(error.message) ? 'Record the terms URL and review date before enabling a source.' : error.message);
      await log('source.updated', body.source_id, body.patch);
      return json(req, { ok: true });
    }
    case 'create_source': {
      const { data, error } = await admin.from('sources').insert({ ...body.source, enabled: false }).select('id').single();
      if (error) throw new HttpError(400, error.message);
      await log('source.created', data.id, body.source);
      return json(req, { id: data.id });
    }
    case 'discover_portal': {
      // Which recruitment platform runs this organization's careers site? The URL itself, else links on the page.
      const direct = detectPortal(body.url);
      if (direct) return json(req, { portals: [direct], checked: body.url });
      const u = new URL(body.url);
      const robots = await fetch(`${u.origin}/robots.txt`, { headers: { 'User-Agent': UA } }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      if (!isAllowed(parseRobots(robots), u.pathname, 'CareerPilotBot')) throw new HttpError(403, 'robots.txt does not allow automated access to this page.');
      const res = await fetch(body.url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) }).catch(() => null);
      if (!res?.ok) throw new HttpError(400, `The page could not be read${res ? ` (HTTP ${res.status})` : ''}.`);
      const portals = [detectPortal(res.url), ...portalsInHtml((await res.text()).slice(0, 3_000_000))].filter(Boolean);
      return json(req, { portals: [...new Map(portals.map((p) => [p.key, p])).values()], checked: res.url });
    }
    case 'add_portal': {
      // A new source for an organization's official portal: disabled until an admin records the terms review.
      const key = `${body.connector}:${Object.values(body.config).filter((v) => typeof v === 'string').join(':')}`.toLowerCase().replace(/[^a-z0-9:_-]/g, '-').slice(0, 80);
      const config = { ...body.config, company: body.company, ...(body.scope ? { scope: body.scope } : {}) };
      const docs = CONNECTORS[body.connector]?.meta?.docs ?? null;
      const { data, error } = await admin.from('sources').insert({
        key, connector: body.connector, name: body.name, type: 'job', access_method: 'official_api', config, enabled: false,
        tos_url: docs, tos_notes: 'Official recruitment portal of the organization (public job list used by its own career site). Check its terms before enabling.',
        rate_limit_per_min: 10, schedule_every_hours: body.connector === 'workday' ? 24 : 12, schedule_minute: Math.floor(Math.random() * 60), schedule_hour: 1, allow_structured_data: false,
      }).select('id').single();
      if (error) throw new HttpError(400, /duplicate key/.test(error.message) ? 'This portal is already a source.' : error.message);
      await log('source.created', data.id, { key, connector: body.connector });
      return json(req, { id: data.id, key });
    }
    case 'reprocess_listings': {
      // Re-read every open listing of every enabled source on its next run (AI step again: description sections,
      // work arrangement, summary). Nothing is deleted; unchanged listings are simply processed again.
      const { data: srcs } = await admin.from('sources').select('id').eq('enabled', true).neq('connector', 'manual');
      const ids = (srcs ?? []).map((s) => s.id);
      if (!ids.length) return json(req, { listings: 0, sources: 0 });
      const { data: rows, error } = await admin.from('opportunities').update({ content_hash: null }).in('source_id', ids).in('status', ['open', 'closing_soon', 'unverified', 'pending_review']).select('id');
      if (error) throw new HttpError(400, error.message);
      await admin.from('sources').update({ last_run_at: null, etag: null, last_modified: null }).in('id', ids);
      await log('listings.reprocess', null, { sources: ids.length, listings: rows?.length ?? 0 });
      return json(req, { listings: rows?.length ?? 0, sources: ids.length });
    }
    case 'run_source':
      return json(req, await runSource(admin, body.source_id));
    case 'curate_url': {
      // Fetch the official page once, only if robots.txt allows; a human approves before publication.
      const u = new URL(body.url);
      const robots = await fetch(`${u.origin}/robots.txt`, { headers: { 'User-Agent': UA } }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
      if (!isAllowed(parseRobots(robots), u.pathname, 'CareerPilotBot')) throw new HttpError(403, 'robots.txt does not allow automated access to this page. Enter the details by hand.');
      const res = await fetch(body.url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new HttpError(400, `The page returned ${res.status}`);
      const md = htmlToMarkdown((await res.text()).slice(0, 2_000_000));
      const n = { type: body.type, title: body.title, organization: body.organization, description_md: md, locations: [], skills: [], apply_email: null, deadline: null, allowed_timezones: [] };
      const x = await extractFields(n, admin);
      const merged = mergeExtraction(n, x, md);
      if (body.type === 'job' && !merged.description_sections) merged.description_sections = sectionsFromText(md, body.organization);
      const { data: src } = await admin.from('sources').select('id').eq('connector', 'manual').limit(1).single();
      const row = {
        type: body.type, title: body.title, organization: body.organization, source_id: src?.id ?? null, source_url: body.url, application_url: body.url,
        external_id: body.url, category: body.type === 'scholarship' ? 'scholarships' : merged.category ?? 'other', status: 'pending_review',
        ...Object.fromEntries(Object.entries(merged).filter(([k, v]) => v !== undefined && k !== 'category')),
        slug: listingSlug({ title: body.title, organization: body.organization, externalKey: body.url }), posted_at: new Date().toISOString(), last_verified: new Date().toISOString(),
      };
      row.region_rank = regionRank(row);
      row.flags = detectFlags({ ...row, description_md: md }); // the page text is used for checks, then discarded
      row.apply_routes = row.apply_email ? ['email', 'link'] : ['link'];
      const [vec] = await embed([listingText({ ...row, description_md: md })]);
      row.embedding = toVector(vec);
      const { data, error } = await admin.from('opportunities').insert(row).select('id').single();
      if (error) throw new HttpError(400, error.message);
      if (src) await admin.from('opportunity_sources').insert({ opportunity_id: data.id, source_id: src.id, external_id: body.url, source_url: body.url });
      await log('listing.curated', data.id, { url: body.url });
      return json(req, { id: data.id, extracted: !!x, flags: row.flags, unverifiable: x?.unverifiable ?? ['AI extraction unavailable: fill in every field'] });
    }
    case 'support_documents': {
      // Only with the user's active, time-limited grant; every viewing is logged in THEIR activity log.
      const { data: target } = await admin.from('users').select('id, email').ilike('email', body.email.trim()).maybeSingle();
      if (!target) throw new HttpError(404, 'No user with that email');
      const now = new Date().toISOString();
      const { data: g } = await admin.from('support_grants').select('*').eq('user_id', target.id).is('revoked_at', null).gt('expires_at', now).order('expires_at', { ascending: false }).limit(1).maybeSingle();
      if (!g) throw new HttpError(403, 'This user has not given support access (or it expired). Ask them to grant it in Settings → Privacy & data.');
      const { data: docs } = await admin.from('documents').select('id, type, version_label, file_name, size_bytes, scan_status, storage_key, created_at').eq('user_id', target.id).order('created_at', { ascending: false });
      const files = [];
      for (const d of docs ?? []) {
        const { data: signed } = d.scan_status === 'clean' ? await admin.storage.from('documents').createSignedUrl(d.storage_key, 600) : { data: null };
        files.push({ id: d.id, type: d.type, version_label: d.version_label, file_name: d.file_name, size_bytes: d.size_bytes, scan_status: d.scan_status, url: signed?.signedUrl ?? null });
      }
      await audit(admin, { userId: target.id, actor: 'admin', action: 'support.documents_viewed', target: g.id, details: { admin_id: user.id, documents: files.length, grant_expires_at: g.expires_at } });
      await admin.from('notifications').insert({ user_id: target.id, type: 'support_access', channel: 'in_app', title: 'Support viewed your documents', body: `Under the access you granted (until ${g.expires_at.slice(0, 16).replace('T', ' ')} UTC).`, link: '/app/activity', sent_at: now });
      return json(req, { grant: { reason: g.reason, expires_at: g.expires_at }, files });
    }
    case 'review_listing': {
      const patch = Object.fromEntries(Object.entries(body.patch ?? {}).filter(([k]) => EDITABLE.includes(k)));
      const status = body.decision === 'publish' ? 'open' : 'closed';
      const { data: current } = await admin.from('opportunities').select('locations, eligible_countries, host_country, remote_type').eq('id', body.opportunity_id).single();
      const update = { ...patch, region_rank: regionRank({ ...current, ...patch }), status, last_verified: new Date().toISOString(), ...(status === 'closed' ? { closed_at: new Date().toISOString() } : { flags: [] }) };
      const { error } = await admin.from('opportunities').update(update).eq('id', body.opportunity_id);
      if (error) throw new HttpError(400, error.message);
      if (status === 'open') await admin.rpc('enqueue', { p_queue: 'match', p_message: { kind: 'listing', opportunity_id: body.opportunity_id } });
      await log(`listing.${body.decision}`, body.opportunity_id, { fields: Object.keys(patch) });
      return json(req, { status });
    }
  }
});
