// Edge Functions pick a working server key on projects with Supabase's newer API keys (legacy JWT keys may be off).
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('Deno', { env: { get: () => undefined } });
const { publicKey, serviceKey } = await import('../../supabase/functions/_shared/http.js');
const reader = (vars) => (k) => vars[k];

describe('server keys', () => {
  it('prefers the new secret key and falls back to the legacy service role key', () => {
    expect(serviceKey(reader({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_abc"}', SUPABASE_SERVICE_ROLE_KEY: 'eyJlegacy' }))).toBe('sb_secret_abc');
    expect(serviceKey(reader({ SUPABASE_SERVICE_ROLE_KEY: 'eyJlegacy' }))).toBe('eyJlegacy');
    expect(serviceKey(reader({ SUPABASE_SECRET_KEYS: 'not json', SUPABASE_SERVICE_ROLE_KEY: 'eyJlegacy' }))).toBe('eyJlegacy');
  });
  it('prefers the new publishable key and falls back to the anon key', () => {
    expect(publicKey(reader({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}', SUPABASE_ANON_KEY: 'eyJanon' }))).toBe('sb_publishable_x');
    expect(publicKey(reader({ SUPABASE_ANON_KEY: 'eyJanon' }))).toBe('eyJanon');
  });
});
