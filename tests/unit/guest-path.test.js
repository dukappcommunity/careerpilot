import { expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
const { guestPath } = await import('@/App');

it('sends signed-out visitors on listing pages to the public pages, and others to sign-in', () => {
  expect(guestPath('/app/jobs', '?q=react')).toBe('/jobs?q=react');
  expect(guestPath('/app/jobs/')).toBe('/jobs');
  expect(guestPath('/app/scholarships')).toBe('/scholarships');
  expect(guestPath('/app/opportunities/0f428a88-3273-4936-ab7f-0130465ddbfa')).toEqual({ id: '0f428a88-3273-4936-ab7f-0130465ddbfa' });
  for (const p of ['/app', '/app/applications', '/app/profile', '/app/settings/preferences', '/app/opportunities/not-an-id']) expect(guestPath(p)).toBeNull();
});
