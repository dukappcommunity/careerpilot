// Admin console routing: regular users and admins without an authenticator-app session never see it.
// (The server enforces the same rule independently: admin-tools requireAdmin and RLS is_admin().)
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';

let auth = {};
vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth, homePath: (u) => (u?.role === 'admin' ? '/app/admin' : '/app') }));
const { RequireAdmin } = await import('@/App');

function at(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<RequireAdmin />}><Route path="/app/admin/*" element={<p>admin console</p>} /></Route>
        <Route path="/app" element={<p>user home</p>} />
        <Route path="/auth/mfa" element={<p>mfa</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

it('sends a regular user who types an admin URL back to their dashboard', () => {
  auth = { isAdmin: false, aal: 'aal2' };
  at('/app/admin/sources');
  expect(screen.getByText('user home')).toBeTruthy();
  expect(screen.queryByText('admin console')).toBeNull();
});

it('asks an admin without an authenticator-app session to verify first', () => {
  auth = { isAdmin: true, aal: 'aal1' };
  at('/app/admin');
  expect(screen.getByText('mfa')).toBeTruthy();
});

it('opens the console for a verified admin', () => {
  auth = { isAdmin: true, aal: 'aal2' };
  at('/app/admin/review');
  expect(screen.getByText('admin console')).toBeTruthy();
});
