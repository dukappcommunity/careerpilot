// The approval gate. Nothing leaves the system unless an approval record matches the exact payload hash,
// or an active standing rule covers this exact action (and automation is not paused). Fail closed everywhere.
import { sha256Hex, stableStringify } from './text.js';

export const DEFAULT_CAPS = { perDay: 20, perListing: 1, perEmployerWeek: 3 };

/** What exactly will be sent. Hash covers every field, file and text; any edit changes it. */
export function buildSendable(application) {
  const p = application.payload ?? {};
  return {
    route: application.route,
    opportunity_id: application.opportunity_id,
    fields: (p.fields ?? []).map((f) => ({ key: f.key, value: f.value ?? null })),
    files: (p.files ?? []).map((f) => ({ document_id: f.document_id, checksum: f.checksum ?? null })),
    email: p.email ? { to: p.email.to, subject: p.email.subject, body: p.email.body } : null,
    destination: application.route === 'email' ? (p.email?.to ?? null) : (p.destination ?? null),
  };
}

export const payloadHash = (application) => sha256Hex(stableStringify(buildSendable(application)));

/** Does a standing rule cover this action? Everything outside the rule's scope still needs manual approval. */
export function ruleCovers(rule, { application, opportunity, match, connector }) {
  if (!rule?.active) return { covered: false, reason: 'Rule inactive' };
  const s = rule.scope ?? {};
  if (!(s.types ?? []).includes(opportunity.type)) return { covered: false, reason: 'Listing type outside rule' };
  if (!(s.routes ?? []).includes(application.route)) return { covered: false, reason: 'Route outside rule' };
  if (!match || match.score < (s.min_score ?? 101)) return { covered: false, reason: `Score below ${s.min_score}` };
  if ((s.connectors ?? []).length && !s.connectors.includes(connector)) return { covered: false, reason: 'Source outside rule' };
  if ((s.categories ?? []).length && !s.categories.includes(opportunity.category)) return { covered: false, reason: 'Category outside rule' };
  if (s.resume_document_id && application.resume_document_id !== s.resume_document_id) return { covered: false, reason: 'Different resume version' };
  return { covered: true };
}

/**
 * Final check right before sending. Returns { allowed, reason, approval?, rule? }.
 * @param ctx.application   applications row (with payload)
 * @param ctx.approvals     approvals rows for this application
 * @param ctx.rules         user's automation_rules
 * @param ctx.user          users row (automation_paused, automation_level)
 * @param ctx.counts        { today, employer_week, rule_today: {ruleId: n} }
 * @param ctx.readiness     readinessCheck result (must be ok)
 */
export async function gate(ctx) {
  const { application, approvals = [], rules = [], user, counts = {}, readiness, opportunity, match, connector, caps = DEFAULT_CAPS } = ctx;
  if (!application || !opportunity) return { allowed: false, reason: 'Unknown application' };
  if (!['api', 'email'].includes(application.route)) return { allowed: false, reason: 'Manual applications are submitted by the user' };
  if (['submitted', 'acknowledged', 'interview', 'offer', 'needs_check'].includes(application.status))
    return { allowed: false, reason: 'Already submitted or outcome unknown: never resubmit' };
  if (!readiness?.ok) return { allowed: false, reason: 'Readiness check has missing items' };
  if (readiness.needsReview?.length && !approvals.some((a) => !a.rule_id))
    return { allowed: false, reason: 'AI-drafted text needs the user to review it' };
  if (opportunity.status === 'closed' || opportunity.status === 'flagged') return { allowed: false, reason: 'Listing is closed or flagged' };
  if ((counts.today ?? 0) >= caps.perDay) return { allowed: false, reason: `Daily cap of ${caps.perDay} reached` };
  if ((counts.employer_week ?? 0) >= caps.perEmployerWeek) return { allowed: false, reason: `Already ${caps.perEmployerWeek} applications to this employer this week` };

  const hash = await payloadHash(application);

  // 1) An explicit approval of this exact payload, not yet used.
  const approval = approvals.find((a) => a.payload_hash === hash && !a.used_at && !a.rule_id);
  if (approval) return { allowed: true, approval, hash };

  // 2) A standing rule, only when automation is on and not paused.
  if (user?.automation_level === 'rules' && !user.automation_paused) {
    for (const rule of rules) {
      const cover = ruleCovers(rule, { application, opportunity, match, connector });
      if (!cover.covered) continue;
      if ((counts.rule_today?.[rule.id] ?? 0) >= rule.daily_cap) continue;
      if (readiness.needsReview?.length) return { allowed: false, reason: 'AI-drafted text needs the user to review it' };
      return { allowed: true, rule, hash };
    }
  }
  return { allowed: false, reason: 'No approval for this exact content', hash };
}

/** Transient errors are retried (max 3, with backoff); unknown outcomes never are. */
export function classifySendError(err) {
  const status = err?.status ?? 0;
  if (err?.name === 'AbortError' || err?.code === 'ETIMEDOUT' || err?.unknownOutcome) return 'unknown';
  if (status === 429 || status === 502 || status === 503 || status === 504) return 'transient';
  if (status >= 500) return 'unknown'; // the server may have accepted it
  if (status === 401 || status === 403) return 'auth';
  return 'permanent';
}

export const backoffMs = (attempt) => Math.min(60000, 2000 * 2 ** attempt) + Math.floor(Math.random() * 500);
