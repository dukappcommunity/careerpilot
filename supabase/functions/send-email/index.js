// Mailbox actions for email applications:
//   draft      create the email as a draft in the user's mailbox (default before approval)
//   send       send an application email that already has a matching approval (e.g. after reconnecting)
//   confirm    the user sent it manually ("Send manually" fallback) -> mark submitted
//   disconnect revoke the mailbox token and delete it from Vault
import { z } from 'zod';
import { HttpError, audit, json, readJson, requireUser, serve } from '../_shared/http.js';
import { createMailboxDraft, submitApplication } from '../_shared/jobs/applications.js';
import { revoke } from '../_shared/mail/providers.js';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft'), application_id: z.uuid() }),
  z.object({ action: z.literal('send'), application_id: z.uuid() }),
  z.object({ action: z.literal('confirm'), application_id: z.uuid(), confirmation: z.string().max(200).optional() }),
  z.object({ action: z.literal('disconnect'), account_id: z.uuid() }),
]);

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const body = await readJson(req, Body);

  if (body.action === 'disconnect') {
    const { data: acct } = await admin.from('email_accounts').select('*').eq('id', body.account_id).eq('user_id', user.id).single();
    if (!acct) throw new HttpError(404, 'Mailbox not found');
    const { data: token } = await admin.rpc('read_email_token', { p_account: acct.id });
    let revoked = false;
    if (token) revoked = await revoke(acct.provider, token).catch(() => false);
    await admin.rpc('delete_email_token', { p_account: acct.id });
    await audit(admin, { userId: user.id, actor: 'user', action: 'email.disconnected', target: acct.id, details: { provider: acct.provider, provider_revoked: revoked } });
    return json(req, { disconnected: true, provider_revoked: revoked });
  }

  const { data: app } = await admin.from('applications').select('id, user_id, route, status').eq('id', body.application_id).single();
  if (!app || app.user_id !== user.id) throw new HttpError(404, 'Application not found');
  if (app.route !== 'email') throw new HttpError(400, 'Not an email application');

  if (body.action === 'draft') return json(req, { draft: await createMailboxDraft(admin, app.id) });
  if (body.action === 'send') return json(req, await submitApplication(admin, app.id));

  if (!['send_manually', 'needs_check'].includes(app.status)) throw new HttpError(400, 'Nothing to confirm');
  await admin.from('applications').update({ status: 'submitted', submitted_at: new Date().toISOString(), confirmation: body.confirmation ?? 'Sent manually by the user' }).eq('id', app.id);
  await audit(admin, { userId: user.id, actor: 'user', action: 'application.confirmed_manual_send', target: app.id });
  return json(req, { status: 'submitted' });
});
