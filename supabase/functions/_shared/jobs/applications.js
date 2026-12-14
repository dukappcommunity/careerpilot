// Application orchestrator: route -> readiness check -> preview payload -> approval gate -> submit & record.
// Any failure falls back to the user (needs information / send manually / needs check); nothing is retried blindly.
import { defaultForm, readinessCheck, statusAfterReadiness } from '../core/readiness.js';
import { backoffMs, buildSendable, classifySendError, DEFAULT_CAPS, gate, payloadHash } from '../core/approval.js';
import { chooseRoute, emailInstructions } from '../core/routes.js';
import { buildMime, mailtoLink } from '../core/mime.js';
import { toBase64 } from '../docs.js';
import { accessTokenFor } from '../mail/mailbox.js';
import { gmail, outlook } from '../mail/providers.js';
import { submitViaApi } from './apply-api.js';
import { audit } from '../http.js';

export async function loadContext(admin, applicationId) {
  const { data: app } = await admin.from('applications').select('*').eq('id', applicationId).single();
  if (!app) throw Object.assign(new Error('Application not found'), { status: 404 });
  // The listing was removed by the expired-opportunity cleanup: the application is kept as history only.
  if (!app.opportunity_id) throw Object.assign(new Error('This listing has expired and was removed. Your application history is kept.'), { status: 410 });
  const uid = app.user_id;
  const [{ data: opp }, { data: user }, { data: profile }, { data: links }, { data: answers }, { data: documents }, { data: match }] = await Promise.all([
    admin.from('opportunities').select('*, source:sources(id, connector, config, enabled)').eq('id', app.opportunity_id).single(),
    admin.from('users').select('*').eq('id', uid).single(),
    admin.from('profiles').select('data').eq('user_id', uid).single(),
    admin.from('portfolio_links').select('type, url, status').eq('user_id', uid),
    admin.from('answer_bank').select('question_key, answer, is_sensitive').eq('user_id', uid),
    admin.from('documents').select('id, type, file_name, mime, size_bytes, scan_status, is_default, default_for, version_label, expires_at, storage_key, checksum').eq('user_id', uid),
    admin.from('matches').select('id, score').eq('user_id', uid).eq('opportunity_id', app.opportunity_id).maybeSingle(),
  ]);
  return { app, opp, user, profile: profile?.data ?? {}, links: links ?? [], answers: answers ?? [], documents: documents ?? [], match };
}

/** Greenhouse publishes each job's application questions; use them instead of the default form when available. */
async function sourceForm(opp, route) {
  if (route !== 'api' || opp.source?.connector !== 'greenhouse') return null;
  const ext = await externalIdFor(opp);
  try {
    const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(opp.source.config.board)}/jobs/${encodeURIComponent(ext)}?questions=true`);
    if (!res.ok) return null;
    const body = await res.json();
    const out = [];
    for (const q of body.questions ?? []) {
      for (const f of q.fields ?? []) {
        const type = f.type === 'input_file' ? 'file' : f.type === 'textarea' ? 'textarea' : f.type?.startsWith('multi_value') ? 'select' : 'text';
        const key = f.name === 'resume' ? 'resume' : f.name === 'cover_letter' ? 'cover_letter' : f.name;
        out.push({ key, label: q.label, type, required: !!q.required, ...(type === 'file' ? { doc_type: key === 'resume' ? 'resume' : key === 'cover_letter' ? 'cover_letter' : 'other', accept: ['pdf', 'docx'], max_bytes: 10485760 } : {}) });
      }
    }
    return out.length ? out : null;
  } catch {
    return null;
  }
}
let externalIdFor = async () => null; // set by prepareApplication (needs admin)

function chooseResume(ctx) {
  const resumes = ctx.documents.filter((d) => d.type === 'resume');
  return (
    resumes.find((d) => d.id === ctx.app.resume_document_id) ??
    resumes.find((d) => (d.default_for ?? []).includes(ctx.opp.type)) ??
    resumes.find((d) => d.is_default) ??
    resumes[0] ??
    null
  );
}

/** Build the exact preview of what would be sent and run the readiness check. Idempotent. */
export async function prepareApplication(admin, applicationId) {
  const ctx = await loadContext(admin, applicationId);
  const { app, opp } = ctx;
  externalIdFor = async (o) => (await admin.from('opportunity_sources').select('external_id').eq('opportunity_id', o.id).eq('source_id', o.source_id).maybeSingle()).data?.external_id;
  const authorized = new Set(opp.source?.config?.apply_api_authorized && opp.source?.enabled ? [opp.source_id] : []);
  const route = app.route === 'manual' && app.payload?.route_locked ? 'manual' : chooseRoute(opp, { authorizedApiSources: authorized });
  const resume = chooseResume(ctx);
  const form = (await sourceForm(opp, route)) ?? defaultForm(opp, route === 'api' ? 'api' : route);
  const overrides = app.payload?.overrides ?? {};
  const drafts = app.payload?.drafts ?? {};
  const r = readinessCheck({ form, profile: ctx.profile, user: ctx.user, links: ctx.links, answers: ctx.answers, documents: ctx.documents, overrides, drafts, resumeDocumentId: resume?.id, route });

  const files = r.fields.filter((f) => f.type === 'file' && f.value?.document_id).map((f) => {
    const d = ctx.documents.find((x) => x.id === f.value.document_id);
    return { field: f.key, document_id: d.id, name: d.file_name, size_bytes: d.size_bytes, checksum: d.checksum ?? null };
  });
  const value = (k) => r.fields.find((f) => f.key === k)?.value ?? null;
  const email = route === 'email'
    ? { to: opp.apply_email, subject: value('email_subject'), body: value('email_body'), instructions: emailInstructions(opp.apply_instructions ?? '') }
    : null;
  if (email && email.instructions.some((i) => i.kind === 'pdf_only') && files.some((f) => !/\.pdf$/i.test(f.name)))
    r.missing.push({ key: 'attachments', label: 'Attachments', reason: 'The listing asks for PDF files only', fix: { kind: 'document' } });
  const ref = email?.instructions.find((i) => i.kind === 'subject_reference');
  if (ref && email.subject && !email.subject.includes(ref.value))
    r.missing.push({ key: 'email_subject', label: 'Subject', reason: `Put the reference ${ref.value} in the subject`, fix: { kind: 'edit' } });

  const payload = {
    ...app.payload,
    route,
    fields: r.fields.map(({ key, label, type, value: v, state, source, sensitive, max_words, max_chars, required }) => ({ key, label, type, value: v, state, source, sensitive: !!sensitive, max_words, max_chars, required })),
    files,
    email,
    destination: route === 'api' ? `${opp.source?.connector} apply API` : route === 'email' ? opp.apply_email : opp.application_url,
    needs_review: r.needsReview,
  };
  const ok = r.ok && !r.missing.length;
  const status = ['submitted', 'acknowledged', 'interview', 'offer', 'rejected', 'withdrawn', 'expired', 'needs_check', 'send_manually'].includes(app.status)
    ? app.status
    : route === 'manual' ? (ok ? 'saved' : 'needs_information') : statusAfterReadiness({ ok });
  await admin.from('applications').update({ route, payload, missing_items: r.missing, status, resume_document_id: resume?.id ?? null, payload_hash: null }).eq('id', app.id);

  if (status === 'needs_information' && app.status !== 'needs_information')
    await notify(admin, app.user_id, { type: 'needs_information', title: `Missing information: ${opp.title}`, body: r.missing.map((m) => `${m.label}: ${m.reason}`).join('\n'), link: `/app/applications/${app.id}`, key: `needs:${app.id}:${r.missing.length}`, email: true });
  if (status === 'ready_for_review' && app.status !== 'ready_for_review')
    await notify(admin, app.user_id, { type: 'awaiting_approval', title: `Ready for your review: ${opp.title}`, link: `/app/applications/${app.id}/review`, key: `review:${app.id}` });
  return { route, status, missing: r.missing, needsReview: r.needsReview, ok };
}

async function notify(admin, userId, { type, title, body = null, link, key, email = false }) {
  const rows = [{ user_id: userId, type, channel: 'in_app', title, body, link, dedupe_key: key, sent_at: new Date().toISOString() }];
  if (email) rows.push({ user_id: userId, type, channel: 'email', title, body, link, dedupe_key: key });
  await admin.from('notifications').upsert(rows, { onConflict: 'user_id,channel,dedupe_key', ignoreDuplicates: true });
}

async function downloadFiles(admin, ctx, files) {
  const out = [];
  for (const f of files) {
    const doc = ctx.documents.find((d) => d.id === f.document_id);
    const { data, error } = await admin.storage.from('documents').download(doc.storage_key);
    if (error) throw Object.assign(new Error(`Could not read ${doc.file_name}`), { status: 400 });
    out.push({ field: f.field, name: doc.file_name, mime: doc.mime, bytes: new Uint8Array(await data.arrayBuffer()) });
  }
  return out;
}

async function sendViaMailbox(admin, ctx, approvedHash) {
  const { app } = ctx;
  const { data: account } = await admin.from('email_accounts').select('*').eq('user_id', app.user_id).eq('status', 'connected').order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!account) throw Object.assign(new Error('No connected mailbox'), { status: 401, noMailbox: true });
  const token = await accessTokenFor(admin, account);
  const files = await downloadFiles(admin, ctx, app.payload.files ?? []);
  const mime = buildMime({
    from: `${ctx.profile?.contact?.name ?? ctx.user.full_name ?? ''} <${account.address}>`,
    to: app.payload.email.to,
    subject: app.payload.email.subject,
    text: app.payload.email.body,
    attachments: files.map((f) => ({ name: f.name, mime: f.mime, base64: toBase64(f.bytes) })),
  });
  const p = account.provider === 'gmail' ? gmail : outlook;
  // A draft made at review time is reused only if it is byte-for-byte the approved content.
  const existing = app.payload.mailbox_draft?.hash === approvedHash ? app.payload.mailbox_draft.id : null;
  const draft = existing ? { id: existing } : await p.createDraft(token, mime);
  const draftId = draft.id;
  let sent;
  try {
    sent = await p.sendDraft(token, draftId);
  } catch (e) {
    if (e.status >= 500 || !e.status) e.unknownOutcome = true;
    throw e;
  }
  const messageId = sent.id ?? draft.id;
  const threadId = sent.threadId ?? draft.conversationId ?? null;
  await admin.from('email_messages').insert({ application_id: app.id, user_id: app.user_id, email_account_id: account.id, provider_message_id: messageId, thread_id: threadId, direction: 'outbound', status: 'sent', subject: app.payload.email.subject });
  return { confirmation: `Email sent from ${account.address}`, to: app.payload.email.to, messageId, threadId };
}

/**
 * Final gate + send. `trigger`: 'user' (just approved) or 'worker' (standing rule / retry).
 * Returns { sent, status, reason }.
 */
export async function submitApplication(admin, applicationId, { attempt = 0 } = {}) {
  const prep = await prepareApplication(admin, applicationId); // re-check right before sending (fail closed)
  const ctx = await loadContext(admin, applicationId);
  const { app, opp, user, match } = ctx;
  if (!['api', 'email'].includes(app.route)) return { sent: false, status: app.status, reason: 'Manual application' };

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const [{ data: approvals }, { data: rules }, { data: counts }, { data: ruleUses }] = await Promise.all([
    admin.from('approvals').select('*').eq('application_id', app.id),
    admin.from('automation_rules').select('*').eq('user_id', app.user_id).eq('active', true),
    admin.rpc('submission_counts', { p_user: app.user_id, p_organization: opp.organization }),
    admin.from('approvals').select('rule_id').eq('user_id', app.user_id).not('rule_id', 'is', null).gte('approved_at', today.toISOString()),
  ]);
  const ruleToday = {};
  for (const u of ruleUses ?? []) ruleToday[u.rule_id] = (ruleToday[u.rule_id] ?? 0) + 1;

  const verdict = await gate({
    application: app, approvals: approvals ?? [], rules: rules ?? [], user, opportunity: opp, match, connector: opp.source?.connector,
    counts: { ...(counts ?? {}), rule_today: ruleToday }, readiness: { ok: prep.ok, missing: prep.missing, needsReview: prep.needsReview }, caps: DEFAULT_CAPS,
  });
  if (!verdict.allowed) return { sent: false, status: prep.status, reason: verdict.reason };

  // Record the rule-based approval (who approved: the standing rule), then claim the approval exactly once.
  let approval = verdict.approval;
  if (!approval && verdict.rule) {
    const { data } = await admin.from('approvals').insert({ application_id: app.id, user_id: app.user_id, rule_id: verdict.rule.id, payload_hash: verdict.hash, user_agent: 'standing-rule' }).select('*').single();
    approval = data;
  }
  if (attempt === 0) {
    const { data: claimed } = await admin.from('approvals').update({ used_at: new Date().toISOString() }).eq('id', approval.id).is('used_at', null).select('id');
    if (!claimed?.length) return { sent: false, status: app.status, reason: 'Already being sent' };
  }
  await admin.from('applications').update({ status: 'approved', payload_hash: verdict.hash, attempts: attempt + 1 }).eq('id', app.id);

  const sendable = buildSendable(app);
  try {
    let result;
    if (app.route === 'email') result = await sendViaMailbox(admin, ctx, verdict.hash);
    else {
      const files = await downloadFiles(admin, ctx, app.payload.files ?? []);
      const ext = (await admin.from('opportunity_sources').select('external_id').eq('opportunity_id', opp.id).eq('source_id', opp.source_id).single()).data.external_id;
      result = await submitViaApi({ source: opp.source, externalId: ext, payload: app.payload, files });
    }
    await admin.from('applications').update({ status: 'submitted', submitted_at: new Date().toISOString(), confirmation: result.confirmation, last_error: null }).eq('id', app.id);
    await audit(admin, {
      userId: app.user_id, actor: 'system', action: `application.submitted.${app.route}`, target: app.id,
      details: { approval_id: approval.id, approved_by: approval.rule_id ? `rule:${approval.rule_id}` : 'user', approved_at: approval.approved_at, payload_hash: verdict.hash, destination: sendable.destination, fields: sendable.fields.map((f) => f.key), files: sendable.files.map((f) => f.document_id), confirmation: result.confirmation },
    });
    await notify(admin, app.user_id, { type: 'submitted', title: `Sent: ${opp.title}`, body: result.confirmation, link: `/app/applications/${app.id}`, key: `submitted:${app.id}` });
    return { sent: true, status: 'submitted' };
  } catch (e) {
    const kind = classifySendError(e);
    const msg = String(e.message).slice(0, 300);
    if (kind === 'transient' && attempt < 2) {
      await admin.from('applications').update({ last_error: msg }).eq('id', app.id);
      await admin.rpc('enqueue', { p_queue: 'submit', p_message: { application_id: app.id, attempt: attempt + 1 }, p_delay: Math.ceil(backoffMs(attempt) / 1000) });
      return { sent: false, status: 'approved', reason: 'Temporary error; retrying' };
    }
    // Unknown outcome: never resubmit, ask the user. Otherwise: ready-to-send draft for manual sending.
    const status = kind === 'unknown' ? 'needs_check' : 'send_manually';
    const manual = app.route === 'email' ? { mailto: mailtoLink({ to: app.payload.email.to, subject: app.payload.email.subject, body: app.payload.email.body }) } : { url: opp.application_url };
    await admin.from('applications').update({ status, last_error: msg, payload: { ...app.payload, manual_fallback: manual } }).eq('id', app.id);
    await audit(admin, { userId: app.user_id, action: `application.failed.${app.route}`, target: app.id, details: { kind, error: msg, destination: sendable.destination } });
    await notify(admin, app.user_id, {
      type: 'failed', email: true, link: `/app/applications/${app.id}`, key: `failed:${app.id}:${status}`,
      title: status === 'needs_check' ? `Check if this was sent: ${opp.title}` : `Send manually: ${opp.title}`,
      body: status === 'needs_check' ? 'We could not confirm whether it went through. We will not resend it automatically.' : 'Automatic sending failed. Your email is ready to copy and send yourself.',
    });
    return { sent: false, status, reason: msg };
  }
}

/** Create the email as a draft in the user's mailbox at review time (default behaviour), when a mailbox is connected. */
export async function createMailboxDraft(admin, applicationId) {
  const ctx = await loadContext(admin, applicationId);
  const { app } = ctx;
  if (app.route !== 'email' || app.status !== 'ready_for_review' || !app.payload?.email?.subject) return null;
  const hash = await payloadHash(app);
  if (app.payload.mailbox_draft?.hash === hash) return app.payload.mailbox_draft;
  const { data: account } = await admin.from('email_accounts').select('*').eq('user_id', app.user_id).eq('status', 'connected').limit(1).maybeSingle();
  if (!account) return null;
  try {
    const token = await accessTokenFor(admin, account);
    const files = await downloadFiles(admin, ctx, app.payload.files ?? []);
    const mime = buildMime({ from: account.address, to: app.payload.email.to, subject: app.payload.email.subject, text: app.payload.email.body, attachments: files.map((f) => ({ name: f.name, mime: f.mime, base64: toBase64(f.bytes) })) });
    const d = await (account.provider === 'gmail' ? gmail : outlook).createDraft(token, mime);
    const mailbox_draft = { id: d.id, hash, account_id: account.id };
    await admin.from('applications').update({ payload: { ...app.payload, mailbox_draft } }).eq('id', app.id);
    await admin.from('email_messages').insert({ application_id: app.id, user_id: app.user_id, email_account_id: account.id, provider_message_id: d.id, direction: 'outbound', status: 'draft', subject: app.payload.email.subject });
    return mailbox_draft;
  } catch (e) {
    console.error('[draft]', e.message);
    return null;
  }
}
