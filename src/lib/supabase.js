import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
// Either name works: the legacy anon key or the newer publishable key (sb_publishable_…).
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) console.warn('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY); see .env.example');

/** Browser client: only the publishable/anon key. The database (RLS) decides what each person can read or change. */
export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
});

export class ApiError extends Error {
  constructor(message, { status, code, data } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/** Call an Edge Function with the user's session. Errors carry the server's plain-language message. */
export async function callFunction(name, body = {}) {
  const { data, error, response } = await supabase.functions.invoke(name, { body });
  if (error) {
    let payload = {};
    try {
      payload = await (error.context ?? response)?.json?.();
    } catch {
      /* not JSON */
    }
    throw new ApiError(payload?.error ?? 'Something went wrong. Nothing was sent.', { status: error.context?.status, code: payload?.code, data: payload });
  }
  return data;
}

/** Throw on PostgREST errors so TanStack Query sees them. */
export function unwrap({ data, error }) {
  if (error) throw new ApiError(error.message, { code: error.code });
  return data;
}

/** Signed URL for a private document (15 minutes max). */
export async function signedUrl(storageKey, seconds = 600) {
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(storageKey, Math.min(seconds, 900));
  if (error) throw new ApiError(error.message);
  return data.signedUrl;
}
