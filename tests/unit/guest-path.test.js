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

it('recognises the platform from a pasted link', async () => {
  const { platformFor } = await import('@/features/profile/LinksAndAnswers');
  expect(platformFor('https://github.com/aline')).toBe('github');
  expect(platformFor('https://www.linkedin.com/in/aline')).toBe('linkedin');
  expect(platformFor('https://scholar.google.com/citations?user=x')).toBe('google_scholar');
  expect(platformFor('https://orcid.org/0000-0002-1825-0097')).toBe('orcid');
  expect(platformFor('https://aline.dev')).toBeNull();
  expect(platformFor('not a link')).toBeNull();
});

it('explains why a resume file cannot be uploaded', async () => {
  const { resumeFileProblem } = await import('@/features/profile/DocumentsPanel');
  const f = (name, type, size) => ({ name, type, size });
  expect(resumeFileProblem(f('cv.pdf', 'application/pdf', 200_000))).toBeNull();
  expect(resumeFileProblem(f('cv.docx', '', 200_000))).toBeNull();
  expect(resumeFileProblem(f('cv.png', 'image/png', 200_000))).toMatch(/PDF or DOCX/);
  expect(resumeFileProblem(f('cv.pdf', 'application/pdf', 11 * 1024 * 1024))).toMatch(/over 10 MB/);
  expect(resumeFileProblem(f('cv.pdf', 'application/pdf', 0))).toMatch(/empty/);
});

it('writes skill names readably', async () => {
  const { skillLabel } = await import('@/features/opportunities/OpportunityDetail');
  expect(skillLabel('sql')).toBe('SQL');
  expect(skillLabel('power bi')).toBe('Power BI');
  expect(skillLabel('python')).toBe('Python');
  expect(skillLabel('node.js')).toBe('Node.js');
});

it('sends admins to the Admin dashboard and everyone else to their dashboard', async () => {
  const { homePath } = await import('@/hooks/useAuth');
  expect(homePath({ role: 'admin' })).toBe('/app/admin');
  expect(homePath({ role: 'user' })).toBe('/app');
  expect(homePath(null)).toBe('/app');
});
