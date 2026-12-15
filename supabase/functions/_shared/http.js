// Small helpers shared by the Edge Functions (Deno).
import { createClient } from '@supabase/supabase-js';

const env = (k) => Deno.env.get(k);
const ALLOWED_ORIGINS = (env('ALLOWED_ORIGINS') ?? env('SITE_URL') ?? 'http://localhost:5173').split(',').map((s) => s.trim());

export function corsHeaders(req) {
  const origin = req?.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  };
}

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const json = (req, body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

/** Wrap a handler: CORS preflight, JSON errors, no stack traces or PII in responses. */
export function serve(handler) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof HttpError) return json(req, { error: e.message, ...e.extra }, e.status);
      if (e?.name === 'ZodError') return json(req, { error: 'Invalid input', issues: e.issues?.map((i) => ({ path: i.path, message: i.message })) }, 400);
      console.error('[unhandled]', e?.message);
      return json(req, { error: 'Something went wrong. Nothing was sent.' }, 500);
    }
  });
}

/** Service-role client: bypasses RLS, so only use after checking the caller. */
/**
 * Server key for privileged database access. Projects on Supabase's newer API keys expose the secret key in
 * SUPABASE_SECRET_KEYS (JSON) and may have the legacy service_role JWT disabled, so prefer the new secret key
 * and fall back to the legacy one.
 */
export function serviceKey(read = env) {
  try {
    const keys = JSON.parse(read('SUPABASE_SECRET_KEYS') ?? '{}');
    const secret = keys.default ?? Object.values(keys).find((k) => typeof k === 'string' && k.startsWith('sb_secret_'));
    if (secret) return secret;
  } catch {
    /* not set or not JSON: use the legacy key */
  }
  return read('SUPABASE_SERVICE_ROLE_KEY');
}

/** Public key for acting as the caller (RLS applies): the legacy anon key, or the new publishable key. */
export function publicKey(read = env) {
  try {
    const keys = JSON.parse(read('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
    const pub = keys.default ?? Object.values(keys).find((k) => typeof k === 'string' && k.startsWith('sb_publishable_'));
    if (pub) return pub;
  } catch {
    /* fall back below */
  }
  return read('SUPABASE_ANON_KEY') ?? read('SUPABASE_PUBLISHABLE_KEY');
}

export function adminClient() {
  return createClient(env('SUPABASE_URL'), serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Client acting as the caller (RLS applies). */
export function userClient(req) {
  return createClient(env('SUPABASE_URL'), publicKey(), {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function decodeJwt(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
  } catch {
    return {};
  }
}

/**
 * Authenticated caller with a fully signed-in session (two-step code passed, MFA or OAuth).
 * Pass { allowUnverified: true } only for the two-step endpoint itself.
 */
export async function requireUser(req, { allowUnverified = false } = {}) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Sign in first');
  const admin = adminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Session expired. Sign in again.');
  const claims = decodeJwt(token);
  const sb = userClient(req);
  if (!allowUnverified) {
    const { data: ok } = await sb.rpc('session_ok');
    if (!ok) throw new HttpError(403, 'Enter the code we emailed you to finish signing in.', { code: 'two_step_required' });
  }
  const { data: row, error: rowError } = await admin.from('users').select('*').eq('id', data.user.id).maybeSingle();
  // A failed lookup is a server problem (for example a rejected server key), not a missing account: say so.
  if (rowError) throw new HttpError(500, `Could not load your account (${rowError.code ?? 'database error'}: ${rowError.message}). Nothing was changed.`);
  if (!row || row.deleted_at) throw new HttpError(403, 'Account not available');
  return { user: data.user, row, claims, sb, admin };
}

export async function requireAdmin(req) {
  const ctx = await requireUser(req);
  if (ctx.row.role !== 'admin') throw new HttpError(403, 'Admins only');
  if (ctx.claims.aal !== 'aal2') throw new HttpError(403, 'Admins must sign in with their authenticator app', { code: 'mfa_required' });
  return ctx;
}

/** Scheduled calls from pg_cron carry the shared secret (constant-time compare). */
export function requireCron(req) {
  const got = req.headers.get('x-cron-secret') ?? '';
  const want = env('CRON_SECRET') ?? '';
  if (!want || got.length !== want.length) throw new HttpError(401, 'Unauthorized');
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  if (diff !== 0) throw new HttpError(401, 'Unauthorized');
}

export const clientIp = (req) => req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;

export async function readJson(req, schema) {
  let body;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, 'Expected a JSON body');
  }
  return schema ? schema.parse(body) : body;
}

/** Fixed-window rate limit backed by Postgres (rate_hit RPC). Throws 429 when exceeded. */
export async function rateLimit(admin, key, max, windowSeconds) {
  const { data, error } = await admin.rpc('rate_hit', { p_key: key, p_max: max, p_window: windowSeconds });
  if (error) {
    console.error('[rate_limit]', error.message);
    return; // fail open only for the limiter itself; auth still applies
  }
  if (data === false) throw new HttpError(429, 'Too many requests. Try again in a little while.');
}

export async function audit(admin, { userId, actor = 'system', action, target = null, details = {} }) {
  const { error } = await admin.from('audit_log').insert({ user_id: userId, actor, action, target, details });
  if (error) console.error('[audit]', error.message);
}

export const siteUrl = () => env('SITE_URL') ?? 'http://localhost:5173';
