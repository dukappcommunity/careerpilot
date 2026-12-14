// OAuth redirect target (no JWT: identified by the one-time state). Stores the refresh token in Supabase Vault.
import { adminClient, audit, siteUrl } from '../_shared/http.js';
import { emailFromIdToken, exchangeCode } from '../_shared/mail/providers.js';

const back = (path, params) => Response.redirect(`${siteUrl()}${path}?${new URLSearchParams(params)}`, 302);

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const admin = adminClient();
  if (!state) return back('/app/settings/email', { email: 'error' });
  const { data: st } = await admin.from('oauth_states').select('*').eq('state', state).maybeSingle();
  await admin.from('oauth_states').delete().eq('state', state); // one-time
  if (!st || new Date(st.expires_at) < new Date()) return back('/app/settings/email', { email: 'expired' });
  if (!code) return back(st.redirect_to, { email: 'cancelled' });

  try {
    const tokens = await exchangeCode(st.provider, code, st.code_verifier);
    if (!tokens.refresh_token) return back(st.redirect_to, { email: 'no_offline_access' });
    const granted = (tokens.scope ?? st.scopes.join(' ')).split(/\s+/);
    const address = emailFromIdToken(tokens.id_token);
    if (!address) return back(st.redirect_to, { email: 'error' });
    const canSend = granted.some((s) => /gmail\.send|Mail\.Send/i.test(s));
    if (!canSend) return back(st.redirect_to, { email: 'scope_denied' });
    const replyTracking = granted.some((s) => /gmail\.readonly|Mail\.Read$/i.test(s));
    const { data: acct } = await admin.from('email_accounts')
      .upsert({ user_id: st.user_id, provider: st.provider, address: address.toLowerCase(), scopes: granted, reply_tracking: replyTracking, status: 'connected', last_error: null }, { onConflict: 'user_id,provider,address' })
      .select('id').single();
    await admin.rpc('store_email_token', { p_account: acct.id, p_token: tokens.refresh_token });
    await audit(admin, { userId: st.user_id, actor: 'user', action: 'email.connected', target: acct.id, details: { provider: st.provider, address, scopes: granted } });
    return back(st.redirect_to, { email: 'connected' });
  } catch (e) {
    console.error('[oauth]', e.message);
    return back(st.redirect_to, { email: 'error' });
  }
});
