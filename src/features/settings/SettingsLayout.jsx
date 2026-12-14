import { NavLink, Outlet } from 'react-router';

const TABS = [
  ['preferences', 'Preferences'], ['notifications', 'Notifications'], ['email', 'Email accounts'], ['automation', 'Automation'],
  ['security', 'Security'], ['privacy', 'Privacy & data'],
];

export default function SettingsLayout() {
  return (
    <div className="stack">
      <h1 className="page-title">Settings</h1>
      <nav className="pill-row" aria-label="Settings sections">
        {TABS.map(([to, label]) => <NavLink key={to} to={to} className={({ isActive }) => `pill ${isActive ? 'active' : ''}`} style={({ isActive }) => (isActive ? { background: 'var(--ink)', color: 'var(--bg)' } : undefined)}>{label}</NavLink>)}
      </nav>
      <div style={{ maxWidth: 900 }}><Outlet /></div>
    </div>
  );
}
