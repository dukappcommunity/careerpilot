// Gmail (Gmail API) and Outlook (Microsoft Graph) with the narrowest scopes.
// Sending: gmail.send (+ gmail.compose for drafts) / Mail.Send (+ Mail.ReadWrite for drafts).
// Reply tracking is a separate, opt-in consent: gmail.readonly / Mail.Read. Google has no thread-limited read scope, so
// the code only ever fetches threads CareerPilot started (thread ids stored in email_messages) and never lists the inbox.
import { b64url } from '../core/mime.js';

const env = (k) => Deno.env.get(k);

export const PROVIDERS = {
  gmail: {
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    clientId: () => env('GOOGLE_CLIENT_ID'),
    clientSecret: () => env('GOOGLE_CLIENT_SECRET'),
    scopes: { send: ['https://www.googleapis.com/auth/gmail.send', 'https://www.googleapis.com/auth/gmail.compose', 'openid', 'email'], replies: ['https://www.googleapis.com/auth/gmail.readonly'] },
    extraAuthParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
  },
  outlook: {
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    revokeUrl: null, // Graph has no token revoke endpoint for delegated tokens; we delete our refresh token and the user can remove the app consent
    clientId: () => env('MICROSOFT_CLIENT_ID'),
    clientSecret: () => env('MICROSOFT_CLIENT_SECRET'),
    scopes: { send: ['offline_access', 'openid', 'email', 'https://graph.microsoft.com/Mail.Send', 'https://graph.microsoft.com/Mail.ReadWrite'], replies: ['https://graph.microsoft.com/Mail.Read'] },
    extraAuthParams: { response_mode: 'query' },
  },
};

export const redirectUri = () => `${env('SUPABASE_URL')}/functions/v1/email-oauth-callback`;

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)).reduce((s, b) => s + String.fromCharCode(b), ''));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const challenge = btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { verifier, challenge };
}

export function buildAuthUrl(provider, { state, challenge, scopes, loginHint }) {
  const p = PROVIDERS[provider];
  const q = new URLSearchParams({
    client_id: p.clientId(), redirect_uri: redirectUri(), response_type: 'code', scope: scopes.join(' '), state,
    code_challenge: challenge, code_challenge_method: 'S256', ...p.extraAuthParams, ...(loginHint ? { login_hint: loginHint } : {}),
  });
  return `${p.authUrl}?${q}`;
}

async function tokenRequest(provider, params) {
  const p = PROVIDERS[provider];
  const res = await fetch(p.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: p.clientId(), client_secret: p.clientSecret(), ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`OAuth token error: ${body.error ?? res.status}`);
    err.status = res.status;
    err.oauth = body.error;
    throw err;
  }
  return body;
}

export const exchangeCode = (provider, code, verifier) =>
  tokenRequest(provider, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri() });

export const refreshAccess = (provider, refreshToken) => tokenRequest(provider, { grant_type: 'refresh_token', refresh_token: refreshToken });

export async function revoke(provider, token) {
  const url = PROVIDERS[provider].revokeUrl;
  if (!url) return false;
  const res = await fetch(`${url}?token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  return res.ok;
}

/** Address of the connected mailbox from the ID token (no extra scope needed). */
export function emailFromIdToken(idToken) {
  try {
    const part = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const c = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
    return c.email ?? c.preferred_username ?? null;
  } catch {
    return null;
  }
}

async function api(url, accessToken, init = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  if (!res.ok) {
    const err = new Error(`Mail API ${res.status}`);
    err.status = res.status;
    err.body = await res.text().catch(() => '');
    throw err;
  }
  return res.status === 202 || res.status === 204 ? {} : res.json();
}

// ----------------------------------------------------------------------------- Gmail

export const gmail = {
  createDraft: (token, mime) => api('https://gmail.googleapis.com/gmail/v1/users/me/drafts', token, { method: 'POST', body: JSON.stringify({ message: { raw: b64url(mime) } }) }),
  /** Sends the draft; returns { id, threadId }. */
  sendDraft: (token, draftId) => api('https://gmail.googleapis.com/gmail/v1/users/me/drafts/send', token, { method: 'POST', body: JSON.stringify({ id: draftId }) }),
  getThread: (token, threadId) => api(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, token),
  getMessageText: async (token, id) => {
    const m = await api(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, token);
    const find = (p) => (p.mimeType === 'text/plain' && p.body?.data ? p.body.data : (p.parts ?? []).map(find).find(Boolean));
    const data = find(m.payload ?? {});
    return data ? new TextDecoder().decode(Uint8Array.from(atob(data.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))) : m.snippet ?? '';
  },
};

// ----------------------------------------------------------------------------- Outlook (Graph)

export const outlook = {
  /** Create a draft from MIME (Graph accepts base64 MIME as text/plain). */
  createDraft: async (token, mime) => {
    const res = await fetch('https://graph.microsoft.com/v1.0/me/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
      body: btoa(unescape(encodeURIComponent(mime))),
    });
    if (!res.ok) {
      const err = new Error(`Mail API ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json(); // { id, conversationId, internetMessageId }
  },
  sendDraft: (token, id) => api(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(id)}/send`, token, { method: 'POST' }),
  getThread: (token, conversationId) =>
    api(`https://graph.microsoft.com/v1.0/me/messages?$filter=conversationId eq '${conversationId.replace(/'/g, "''")}'&$select=id,from,subject,receivedDateTime,bodyPreview&$top=20`, token),
};
