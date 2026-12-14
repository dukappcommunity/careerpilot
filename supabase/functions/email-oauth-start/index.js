// Start connecting a Gmail or Outlook mailbox (OAuth 2 + PKCE). Sending scopes only; reply tracking is a separate opt-in.
import { z } from 'zod';
import { HttpError, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { PROVIDERS, buildAuthUrl, pkcePair } from '../_shared/mail/providers.js';

const Body = z.object({ provider: z.enum(['gmail', 'outlook']), reply_tracking: z.boolean().default(false) });

serve(async (req) => {
  const { user, row, admin } = await requireUser(req);
  const { provider, reply_tracking } = await readJson(req, Body);
  await rateLimit(admin, `oauth:${user.id}`, 10, 3600);
  if (!PROVIDERS[provider].clientId()) throw new HttpError(503, `${provider === 'gmail' ? 'Gmail' : 'Outlook'} connection is not configured yet.`);

  const { data: consent } = await admin.from('consents').select('granted').eq('user_id', user.id).eq('purpose', 'email_access').maybeSingle();
  if (!consent?.granted) throw new HttpError(403, 'Allow email access in the consent screen first.', { code: 'consent_required' });
  if (reply_tracking) {
    const { data: c2 } = await admin.from('consents').select('granted').eq('user_id', user.id).eq('purpose', 'reply_tracking').maybeSingle();
    if (!c2?.granted) throw new HttpError(403, 'Allow reply tracking in the consent screen first.', { code: 'consent_required' });
  }

  const scopes = [...PROVIDERS[provider].scopes.send, ...(reply_tracking ? PROVIDERS[provider].scopes.replies : [])];
  const { verifier, challenge } = await pkcePair();
  const state = crypto.randomUUID();
  await admin.from('oauth_states').insert({ state, user_id: user.id, provider, scopes, code_verifier: verifier, redirect_to: '/app/settings/email' });
  return json(req, { url: buildAuthUrl(provider, { state, challenge, scopes, loginHint: row.email }) });
});
