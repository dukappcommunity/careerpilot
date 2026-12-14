// Matching jobs: re-score one user (profile/preference change, daily run) or score one new listing against users.
import { band, scoreMatch, yearsOfExperience } from '../core/scoring.js';
import { embed, profileText, toVector } from '../embeddings.js';

const OPP_COLUMNS = 'id, type, slug, status, title, organization, category, deadline, posted_at, languages, eligible_countries, remote_type, allowed_timezones, employment_type, seniority, min_years_experience, salary_min, salary_max, salary_currency, salary_period, skills, preferred_skills, requirements, visa_sponsorship, degree_levels, fields_of_study, host_country, funding_type, eligibility';

export async function loadRates(admin) {
  const { data } = await admin.from('fx_rates').select('currency, usd_rate');
  return Object.fromEntries((data ?? []).map((r) => [r.currency, Number(r.usd_rate)]));
}

export async function loadUserContext(admin, userId) {
  const [{ data: user }, { data: profile }, { data: prefs }, { data: links }, { data: consent }] = await Promise.all([
    admin.from('users').select('id, email, full_name, time_zone, locale, deleted_at').eq('id', userId).single(),
    admin.from('profiles').select('data, embedding, embedding_updated_at, years_experience, updated_at').eq('user_id', userId).single(),
    admin.from('preferences').select('*').eq('user_id', userId).single(),
    admin.from('portfolio_links').select('enrichment').eq('user_id', userId),
    admin.from('consents').select('granted').eq('user_id', userId).eq('purpose', 'matching').maybeSingle(),
  ]);
  const portfolioTopics = (links ?? []).flatMap((l) => [...(l.enrichment?.languages ?? []), ...(l.enrichment?.topics ?? [])]);
  return { user, profile, prefs, portfolioTopics, matchingConsent: consent?.granted !== false };
}

/** Recompute the profile embedding when the profile changed since the last embedding. */
export async function ensureProfileEmbedding(admin, userId, ctx) {
  const stale = !ctx.profile?.embedding || !ctx.profile.embedding_updated_at || new Date(ctx.profile.embedding_updated_at) < new Date(ctx.profile.updated_at) - 1000;
  if (!stale) return;
  const [vec] = await embed([profileText(ctx.profile, ctx.prefs)], 'query');
  const years = yearsOfExperience(ctx.profile?.data?.experience ?? []);
  // Updating embedding_updated_at fires the rematch trigger; the worker dedupes per user, so this is safe.
  await admin.from('profiles').update({ embedding: toVector(vec), embedding_updated_at: new Date().toISOString(), years_experience: years }).eq('user_id', userId);
}

function scoringContext(ctx, rates, similarity) {
  return {
    profile: ctx.profile?.data ?? {},
    preferences: { ...ctx.prefs, personal_weights: ctx.prefs?.personal_weights },
    timeZone: ctx.user?.time_zone,
    rates,
    portfolioTopics: ctx.portfolioTopics,
    similarity,
    yearsExperience: ctx.profile?.years_experience ?? undefined,
  };
}

async function upsertMatches(admin, userId, rows) {
  if (!rows.length) return [];
  const { data, error } = await admin.from('matches')
    .upsert(rows.map((r) => ({ user_id: userId, ...r })), { onConflict: 'user_id,opportunity_id' })
    .select('id, opportunity_id, score, state, created_at, notified_at');
  if (error) throw new Error(`matches upsert: ${error.message}`);
  return data;
}

/** Re-score one user against the top 500 vector candidates per wanted type. */
export async function matchUser(admin, userId, { rates } = {}) {
  let ctx = await loadUserContext(admin, userId);
  if (!ctx.user || ctx.user.deleted_at || !ctx.matchingConsent) return { skipped: true };
  await ensureProfileEmbedding(admin, userId, ctx);
  ctx = await loadUserContext(admin, userId);
  rates ??= await loadRates(admin);
  const types = [ctx.prefs?.wants_jobs && 'job', ctx.prefs?.wants_scholarships && 'scholarship'].filter(Boolean);
  const keep = [];
  const failing = [];
  for (const type of types) {
    const { data: cands, error } = await admin.rpc('match_candidates', { p_user: userId, p_type: type, p_limit: 500 });
    if (error) throw new Error(error.message);
    const sim = new Map(cands.map((c) => [c.opportunity_id, c.similarity]));
    const ids = [...sim.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      const { data: opps } = await admin.from('opportunities').select(OPP_COLUMNS).in('id', ids.slice(i, i + 100));
      for (const o of opps ?? []) {
        const m = scoreMatch(scoringContext(ctx, rates, sim.get(o.id)), o);
        if (!m) failing.push(o.id);
        else if (band(m.score, 0) !== 'hidden' && m.score >= 50)
          keep.push({ opportunity_id: o.id, score: m.score, breakdown: m.breakdown, reasons: m.reasons, gaps: m.gaps, weights_version: m.weights_version });
      }
    }
  }
  const saved = await upsertMatches(admin, userId, keep);
  // Remove unsaved matches that now violate a hard filter (e.g. preferences changed).
  if (failing.length) await admin.from('matches').delete().eq('user_id', userId).eq('state', 'new').in('opportunity_id', failing);
  await notifyNewMatches(admin, ctx, saved);
  return { scored: keep.length, removed: failing.length };
}

const PAGE = 100;

/**
 * Score one new/changed listing against the most similar active users, 100 users per queue message.
 * When a page is full, the next page is queued, so each run stays within Free-plan Edge Function limits.
 */
export async function matchListing(admin, opportunityId, { rates, offset = 0 } = {}) {
  const { data: o } = await admin.from('opportunities').select(OPP_COLUMNS).eq('id', opportunityId).single();
  if (!o || !['open', 'closing_soon', 'unverified'].includes(o.status)) return { skipped: true };
  rates ??= await loadRates(admin);
  const { data: users, error } = await admin.rpc('users_for_listing', { p_opportunity: opportunityId, p_limit: PAGE, p_offset: offset });
  if (error) throw new Error(error.message);
  if ((users ?? []).length === PAGE && offset + PAGE < 10000)
    await admin.rpc('enqueue', { p_queue: 'match', p_message: { kind: 'listing', opportunity_id: opportunityId, offset: offset + PAGE } });
  let n = 0;
  for (const u of users ?? []) {
    const ctx = await loadUserContext(admin, u.user_id);
    if (!ctx.matchingConsent) continue;
    const m = scoreMatch(scoringContext(ctx, rates, u.similarity), o);
    if (!m) {
      await admin.from('matches').delete().eq('user_id', u.user_id).eq('opportunity_id', o.id).eq('state', 'new');
      continue;
    }
    if (m.score < 50) continue;
    const saved = await upsertMatches(admin, u.user_id, [{ opportunity_id: o.id, score: m.score, breakdown: m.breakdown, reasons: m.reasons, gaps: m.gaps, weights_version: m.weights_version }]);
    await notifyNewMatches(admin, ctx, saved, o);
    n++;
  }
  return { users: n, offset };
}

/** In-app notification right away for new matches above the user's threshold; 90+ instant email if enabled. Others go in the daily digest. */
async function notifyNewMatches(admin, ctx, saved, opp) {
  const threshold = ctx.prefs?.match_threshold ?? 70;
  const fresh = saved.filter((m) => m.score >= threshold && !m.notified_at && m.state === 'new');
  if (!fresh.length) return;
  const instant = ctx.prefs?.notifications?.instant_90 !== false;
  for (const m of fresh.filter((x) => x.score >= 90 && instant)) {
    await admin.from('notifications').upsert(
      { user_id: ctx.user.id, type: 'new_matches', channel: 'email', title: `${m.score}% match${opp ? `: ${opp.title}` : ''}`, link: `/app/opportunities/${m.opportunity_id}`, payload: { match_ids: [m.id] }, dedupe_key: `instant:${m.id}` },
      { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
    );
  }
  await admin.from('notifications').upsert(
    { user_id: ctx.user.id, type: 'new_matches', channel: 'in_app', title: fresh.length === 1 ? `New ${fresh[0].score}% match` : `${fresh.length} new matches`, link: '/app', payload: { match_ids: fresh.map((m) => m.id) }, dedupe_key: `matches:${fresh.map((m) => m.id).sort().join(',').slice(0, 200)}`, sent_at: new Date().toISOString() },
    { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true },
  );
}
