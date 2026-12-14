// Access a connected mailbox: refresh token from Vault -> short-lived access token (never stored).
import { refreshAccess } from './providers.js';

export async function accessTokenFor(admin, account) {
  const { data: refresh, error } = await admin.rpc('read_email_token', { p_account: account.id });
  if (error || !refresh) {
    const e = new Error('Mailbox not connected');
    e.status = 401;
    throw e;
  }
  try {
    const t = await refreshAccess(account.provider, refresh);
    if (t.refresh_token && t.refresh_token !== refresh) await admin.rpc('store_email_token', { p_account: account.id, p_token: t.refresh_token });
    return t.access_token;
  } catch (e) {
    if (e.oauth === 'invalid_grant') {
      // The user revoked access in their Google/Microsoft account.
      await admin.rpc('delete_email_token', { p_account: account.id });
      await admin.from('email_accounts').update({ status: 'revoked', last_error: 'Access was revoked. Connect the mailbox again.' }).eq('id', account.id);
    }
    throw Object.assign(new Error('Mailbox access failed'), { status: 401 });
  }
}
