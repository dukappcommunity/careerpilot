// Breached-password check for the Supabase Free plan (Supabase's built-in "leaked password protection" is Pro-only).
// k-anonymity: only the first 5 hex characters of the password's SHA-1 hash leave the browser; the password never does.
// Fails open on network errors so sign-up is never blocked by the third-party service.

export async function timesPwned(password, fetchFn = globalThis.fetch) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const prefix = hex.slice(0, 5);
  const suffix = hex.slice(5);
  try {
    const res = await fetchFn(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { 'Add-Padding': 'true' } });
    if (!res.ok) return 0;
    const body = await res.text();
    for (const line of body.split('\n')) {
      const [s, count] = line.trim().split(':');
      if (s === suffix) return Number(count) || 0;
    }
    return 0;
  } catch {
    return 0;
  }
}

export const PWNED_MESSAGE = 'This password has appeared in a data breach. Choose a different one.';
