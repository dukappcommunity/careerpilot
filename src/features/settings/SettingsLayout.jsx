import { NavLink, Outlet } from 'react-router';
import { Bell, Lock, Mail, ShieldCheck, SlidersHorizontal, Workflow } from 'lucide-react';

const TABS = [
  ['preferences', 'Preferences', SlidersHorizontal, 'What you want to be matched with'],
  ['notifications', 'Notifications', Bell, 'When and how we tell you'],
  ['email', 'Email accounts', Mail, 'Send from your own address'],
  ['automation', 'Automation', Workflow, 'Approvals and standing rules'],
  ['security', 'Security', Lock, 'Sign-in, two-factor, password'],
  ['privacy', 'Privacy & data', ShieldCheck, 'Permissions, export, delete'],
];

export default function SettingsLayout() {
  return (
    <div className="stack">
      <header>
        <h1 className="page-title">Settings</h1>
        <p className="muted">Everything here can be changed at any time.</p>
      </header>
      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          {TABS.map(([to, label, Icon, hint]) => (
            <NavLink key={to} to={to} className="set-nav__item">
              <span className="set-nav__icon" aria-hidden="true"><Icon size={16} /></span>
              <span className="set-nav__text"><span className="set-nav__label">{label}</span><span className="set-nav__hint">{hint}</span></span>
            </NavLink>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}><Outlet /></div>
      </div>
    </div>
  );
}
