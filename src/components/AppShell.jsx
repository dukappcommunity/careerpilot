import { Suspense, lazy, useEffect, useState } from 'react';
import { NavLink, Link, Outlet, useLocation } from 'react-router';
import { useT, withI18n } from '@/i18n/lazy';
import { Briefcase, CalendarDays, GraduationCap, Home, KanbanSquare, PanelRight, Search, Settings, ShieldCheck, Compass, LogOut } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useNotifications } from '@/hooks/useDashboard';
import { useRealtime } from '@/hooks/useRealtime';
import { initials } from '@/lib/initials';

const CommandPalette = lazy(() => import('./CommandPalette'));
const ContextPanel = lazy(withI18n(() => import('./ContextPanel')));

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

function RailItem({ to, icon: Icon, label, dot, end }) {
  return (
    <NavLink to={to} end={end} className="rail__item">
      <span className="rail__icon" aria-hidden="true"><Icon size={20} /></span>
      <span className="rail__label">{label}</span>
      {dot && <span className="rail__dot"><span className="sr-only">(unread)</span></span>}
    </NavLink>
  );
}

export default function AppShell() {
  const { t } = useT();
  const { user, isAdmin, logout } = useAuth();
  const [panelOpen, setPanelOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const location = useLocation();
  const { data: notes } = useNotifications();
  const unread = (type) => (notes ?? []).some((n) => !n.read_at && (!type || type.includes(n.type)));
  useRealtime();

  useEffect(() => setPanelOpen(false), [location.pathname]);
  useEffect(() => {
    const onKey = (e) => {
      const typing = /input|textarea|select/i.test(document.activeElement?.tagName ?? '') || document.activeElement?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      } else if (e.key === '/' && !typing) {
        const search = document.querySelector('[data-search]');
        if (search) {
          e.preventDefault();
          search.focus();
        } else {
          e.preventDefault();
          setPalette(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="shell">
      <a href="#main" className="skip-link">{t('nav.skip')}</a>
      <nav className="rail" aria-label="Main">
        <Link to="/app" className="rail__brand" aria-label="CareerPilot home"><span className="rail__logo"><Compass size={22} aria-hidden="true" /></span><span className="rail__name">CareerPilot</span></Link>
        <RailItem to="/app" end icon={Home} label={t('nav.home')} dot={unread(['new_matches'])} />
        <RailItem to="/app/jobs" icon={Briefcase} label={t('nav.jobs')} />
        <RailItem to="/app/scholarships" icon={GraduationCap} label={t('nav.scholarships')} />
        <RailItem to="/app/applications" icon={KanbanSquare} label={t('nav.applications')} dot={unread(['needs_information', 'awaiting_approval', 'failed', 'reply'])} />
        <RailItem to="/app/calendar" icon={CalendarDays} label={t('nav.calendar')} dot={unread(['deadline'])} />
        <RailItem to="/app/settings" icon={Settings} label={t('nav.settings')} />
        {isAdmin && <RailItem to="/app/admin" icon={ShieldCheck} label={t('nav.adminConsole')} />}
        <div className="rail__spacer" />
        <NavLink to="/app/profile" className="rail__me" aria-label={t('nav.profile')}>
          <span className="avatar" aria-hidden="true">{initials(user?.full_name ?? user?.email)}</span>
          <span className="rail__me-text"><span className="rail__me-name">{user?.full_name || user?.email || t('nav.profile')}</span><span className="rail__me-sub">{t('nav.profile')}</span></span>
        </NavLink>
        <button type="button" className="rail__item rail__signout" onClick={() => logout()}>
          <span className="rail__icon" aria-hidden="true"><LogOut size={20} /></span>
          <span className="rail__label">{t('nav.signOut')}</span>
        </button>
      </nav>

      <main id="main" className="main" tabIndex={-1}>
        <div className="topbar">
          <button className="searchbox" onClick={() => setPalette(true)} aria-label={`${t('nav.search')}: jobs, applications, documents or pages (${isMac ? '⌘' : 'Ctrl'} K)`}>
            <Search size={18} aria-hidden="true" />
            <span className="searchbox__text">{t('nav.search')} jobs, applications, documents or pages</span>
            <span className="searchbox__keys" aria-hidden="true"><kbd>{isMac ? '⌘' : 'Ctrl'}</kbd><kbd>K</kbd></span>
          </button>
          <button className="btn icon-btn panel-toggle" onClick={() => setPanelOpen(true)} aria-label={t('nav.openPanel')} aria-expanded={panelOpen}><PanelRight size={20} /></button>
          <button type="button" className="btn icon-btn topbar-signout" onClick={() => logout()} aria-label={t('nav.signOut')} title={t('nav.signOut')}><LogOut size={20} /></button>
        </div>
        <Outlet />
      </main>

      <Suspense fallback={<aside className="context-panel" aria-hidden="true" />}><ContextPanel open={panelOpen} onClose={() => setPanelOpen(false)} /></Suspense>

      <nav className="bottom-tabs" aria-label="Main">
        {[['/app', Home, t('nav.home'), true], ['/app/jobs', Briefcase, t('nav.jobs')], ['/app/scholarships', GraduationCap, t('nav.scholarships')], ['/app/applications', KanbanSquare, t('nav.applications')], ['/app/settings', Settings, t('nav.settings')]].map(([to, Icon, label, end]) => (
          <NavLink key={to} to={to} end={end}><Icon size={20} aria-hidden="true" />{label}</NavLink>
        ))}
      </nav>
      {palette && <Suspense fallback={null}><CommandPalette open={palette} onClose={() => setPalette(false)} /></Suspense>}
    </div>
  );
}
