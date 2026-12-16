// Admin console layout: its own menu, separate from the user app. Access is decided by RequireAdmin (role + aal2)
// and, for every piece of data, again on the server (admin-tools requireAdmin and RLS is_admin()).
import { NavLink, Link, Outlet } from 'react-router';
import { AppWindow, Database, FilePlus2, LayoutDashboard, LifeBuoy, ListChecks, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { initials } from '@/lib/initials';

export const ADMIN_NAV = [
  ['/app/admin', LayoutDashboard, 'Overview', true],
  ['/app/admin/sources', Database, 'Sources'],
  ['/app/admin/review', ListChecks, 'Review queue'],
  ['/app/admin/curation', FilePlus2, 'Add a listing'],
  ['/app/admin/support', LifeBuoy, 'Support'],
];

export default function AdminShell() {
  const { user, logout } = useAuth();
  return (
    <div className="shell shell--admin">
      <a href="#main" className="skip-link">Skip to content</a>
      <nav className="rail" aria-label="Admin">
        <Link to="/app/admin" className="rail__brand" aria-label="Admin console home">
          <span className="rail__logo"><ShieldCheck size={22} aria-hidden="true" /></span>
          <span className="rail__name">Admin console</span>
        </Link>
        {ADMIN_NAV.map(([to, Icon, label, end]) => (
          <NavLink key={to} to={to} end={end} className="rail__item">
            <span className="rail__icon" aria-hidden="true"><Icon size={20} /></span>
            <span className="rail__label">{label}</span>
          </NavLink>
        ))}
        <div className="rail__spacer" />
        <Link to="/app" className="rail__item">
          <span className="rail__icon" aria-hidden="true"><AppWindow size={20} /></span>
          <span className="rail__label">Open user app</span>
        </Link>
        <div className="rail__me" title={user?.email}>
          <span className="avatar" aria-hidden="true">{initials(user?.full_name ?? user?.email)}</span>
          <span className="rail__me-text"><span className="rail__me-name">{user?.full_name || user?.email}</span><span className="rail__me-sub">Administrator</span></span>
        </div>
        <button type="button" className="rail__item rail__signout" onClick={() => logout()}>
          <span className="rail__icon" aria-hidden="true"><LogOut size={20} /></span>
          <span className="rail__label">Sign out</span>
        </button>
      </nav>

      <main id="main" className="main" tabIndex={-1}>
        <div className="topbar admin-topbar">
          <span className="admin-badge"><ShieldCheck size={16} aria-hidden="true" /> Admin console</span>
          <div className="row admin-topbar__actions">
            <Link to="/app" className="btn btn-sm"><AppWindow size={16} aria-hidden="true" /> User app</Link>
            <button type="button" className="btn btn-sm topbar-signout" onClick={() => logout()}><LogOut size={16} aria-hidden="true" /> Sign out</button>
          </div>
        </div>
        <Outlet />
      </main>

      <nav className="bottom-tabs" aria-label="Admin">
        {ADMIN_NAV.map(([to, Icon, label, end]) => (
          <NavLink key={to} to={to} end={end}><Icon size={20} aria-hidden="true" />{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}
