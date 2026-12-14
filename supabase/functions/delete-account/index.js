// Delete the account and all data now: revoke mailbox tokens, delete files, delete the auth user (rows cascade).
// The audit log keeps entries without the user link, as legally required.
import { z } from 'zod';
import { audit, json, readJson, requireUser, serve } from '../_shared/http.js';
import { revoke } from '../_shared/mail/providers.js';

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  await readJson(req, z.object({ confirm: z.literal('DELETE') }));

  const { data: accounts } = await admin.from('email_accounts').select('id, provider').eq('user_id', user.id);
  for (const a of accounts ?? []) {
    const { data: token } = await admin.rpc('read_email_token', { p_account: a.id });
    if (token) await revoke(a.provider, token).catch(() => false);
    await admin.rpc('delete_email_token', { p_account: a.id });
  }
  for (const bucket of ['documents', 'exports']) {
    const { data: files } = await admin.storage.from(bucket).list(user.id, { limit: 1000 });
    if (files?.length) await admin.storage.from(bucket).remove(files.map((f) => `${user.id}/${f.name}`));
  }
  await audit(admin, { userId: user.id, actor: 'user', action: 'account.deleted', details: { mailboxes_revoked: accounts?.length ?? 0 } });
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw error;
  return json(req, { deleted: true });
});
