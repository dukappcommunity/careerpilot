import { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PauseCircle } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useDashboard } from '@/hooks/useDashboard';
import { useProfile, useDocuments, useLinks, usePreferences, useAnswers } from '@/hooks/useProfile';
import { profileStrength } from '@core/profile-strength.js';
import { STATUS_LABEL, initials, fmtDate } from '@/lib/format';
import { ScoreRing } from './ui';

const ApplicationsChart = lazy(() => import('./ApplicationsChart'));

// Right context panel (Image 1): profile strength, applications chart, items in progress. Loaded lazily.
export default function ContextPanel({ open, onClose }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [year, setYear] = useState(new Date().getFullYear());
  const { data: summary } = useDashboard(year);
  const profile = useProfile();
  const docs = useDocuments();
  const links = useLinks();
  const prefs = usePreferences();
  const answers = useAnswers();
  const strength = profileStrength({ profile: profile.data ?? {}, documents: docs.data ?? [], links: links.data ?? [], preferences: prefs.data ?? {}, answers: answers.data ?? [] });

  return (
    <aside className="context-panel" data-open={open} aria-label="Your profile and progress">
      <div className="spread">
        <div className="row">
          <div className="avatar" aria-hidden="true">{initials(user?.full_name ?? user?.email)}</div>
          <div>
            <div style={{ fontWeight: 600 }}>{user?.full_name ?? 'Your profile'}</div>
            <div className="muted small">{profile.data?.headline ?? 'Add a headline'}</div>
          </div>
        </div>
        <button className="btn btn-ghost icon-btn panel-toggle" onClick={onClose} aria-label="Close panel">×</button>
      </div>

      <section className="stack-sm" aria-labelledby="strength-h">
        <h2 id="strength-h" style={{ fontSize: 17 }}>{t('home.profileStrength')}</h2>
        <div className="strength">
          <ScoreRing value={strength.score} label={`Profile strength ${strength.score} out of 100`} />
          <ul className="list-plain stack-sm small">
            {strength.next.map((n) => <li key={n.key}><Link className="link" to={n.to}>{n.tip}</Link></li>)}
            {!strength.next.length && <li>Your profile is complete.</li>}
          </ul>
        </div>
      </section>

      <section className="stack-sm" aria-labelledby="apps-h">
        <div className="spread">
          <h2 id="apps-h" style={{ fontSize: 17 }}>{t('home.applications')}</h2>
          <label className="sr-only" htmlFor="year">Year</label>
          <select id="year" className="select" style={{ width: 'auto', minHeight: 36, padding: '4px 12px', borderRadius: 999 }} value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2].map((d) => <option key={d}>{new Date().getFullYear() - d}</option>)}
          </select>
        </div>
        <Suspense fallback={<div className="skeleton" style={{ height: 176 }} />}>
          <ApplicationsChart data={summary?.by_month ?? []} year={year} />
        </Suspense>
      </section>

      {summary?.automation?.paused && (
        <Link to="/app/settings/automation" className="notice notice-warn small" style={{ textDecoration: 'none' }}><PauseCircle size={16} /> {t('home.automationPaused')}</Link>
      )}
      {summary?.automation?.rules > 0 && !summary.automation.paused && (
        <Link to="/app/settings/automation" className="notice notice-info small" style={{ textDecoration: 'none' }}>{t('home.rulesActive', { count: summary.automation.rules })}</Link>
      )}

      <section className="stack-sm" aria-labelledby="prog-h">
        <h2 id="prog-h" style={{ fontSize: 17 }}>{t('home.inProgress')}</h2>
        {(summary?.in_progress ?? []).map((a) => {
          const done = Object.values(a.guided_progress?.steps ?? {}).filter(Boolean).length;
          const total = Math.max(1, Object.keys(a.guided_progress?.steps ?? {}).length);
          return (
            <Link key={a.id} to={`/app/applications/${a.id}`} className={`progress-card cat-${a.category}`}>
              <div className="logo-circle" style={{ background: 'var(--cat)', color: 'var(--pastel-ink)' }} aria-hidden="true">{initials(a.organization)}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.title}</div>
                <div className="muted small">{STATUS_LABEL[a.status]}{a.deadline ? ` · due ${fmtDate(a.deadline, user?.time_zone, 'd MMM')}` : ''}</div>
                <div className="progress-bar" style={{ marginTop: 6 }}><span style={{ width: `${Math.round((done / total) * 100)}%` }} /></div>
              </div>
            </Link>
          );
        })}
        {!summary?.in_progress?.length && <p className="muted small">Nothing in progress. Save a match or start an application.</p>}
      </section>
    </aside>
  );
}
