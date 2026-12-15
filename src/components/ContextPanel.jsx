import { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Pencil, PauseCircle, Search, Send, Workflow } from 'lucide-react';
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

  const months = summary?.by_month ?? [];
  const sum = (k) => months.reduce((n, m) => n + Number(m[k] ?? 0), 0);
  const sent = sum('submitted') + sum('progressing') + sum('closed');
  const progress = summary?.in_progress ?? [];

  return (
    <aside className="context-panel" data-open={open} aria-label="Your profile and progress">
      <div className="cp-card cp-me">
        <div className="avatar" aria-hidden="true">{initials(user?.full_name ?? user?.email)}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="cp-me__name">{user?.full_name || 'Your profile'}</div>
          <div className="hint cp-me__head">{profile.data?.headline || 'Add a headline'}</div>
        </div>
        <Link to="/app/profile" className="btn btn-ghost icon-btn btn-sm" aria-label="Edit profile"><Pencil size={16} /></Link>
        <button className="btn btn-ghost icon-btn panel-toggle" onClick={onClose} aria-label="Close panel">×</button>
      </div>

      <section className="cp-card" aria-labelledby="strength-h">
        <h2 id="strength-h" className="cp-h">{t('home.profileStrength')}</h2>
        <div className="cp-strength">
          <ScoreRing value={strength.score} label={`Profile strength ${strength.score} out of 100`} />
          <p className="hint">{strength.score >= 80 ? 'Strong profile. Matches use everything you have confirmed.' : strength.score >= 40 ? 'Good start. A few more details sharpen your matches.' : 'A complete profile gives much better matches.'}</p>
        </div>
        {strength.next.length > 0 ? (
          <ul className="list-plain cp-steps">
            {strength.next.map((n, i) => (
              <li key={n.key}><Link to={n.to} className="cp-step"><span className="cp-step__n" aria-hidden="true">{i + 1}</span><span style={{ flex: 1, minWidth: 0 }}>{n.tip}</span><ChevronRight size={16} aria-hidden="true" /></Link></li>
            ))}
          </ul>
        ) : <p className="hint">Your profile is complete.</p>}
      </section>

      <section className="cp-card" aria-labelledby="apps-h">
        <div className="spread">
          <h2 id="apps-h" className="cp-h">{t('home.applications')}</h2>
          <label className="sr-only" htmlFor="year">Year</label>
          <select id="year" className="select cp-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[0, 1, 2].map((d) => <option key={d}>{new Date().getFullYear() - d}</option>)}
          </select>
        </div>
        {sent > 0 ? (
          <>
            <div className="cp-stats">
              <div><strong>{sum('submitted')}</strong><span className="hint">Sent</span></div>
              <div><strong>{sum('progressing')}</strong><span className="hint">Interviews / offers</span></div>
              <div><strong>{sum('closed')}</strong><span className="hint">Closed</span></div>
            </div>
            <Suspense fallback={<div className="skeleton" style={{ height: 176 }} />}>
              <ApplicationsChart data={months} year={year} />
            </Suspense>
          </>
        ) : (
          <div className="cp-empty">
            <span className="cp-empty__icon" aria-hidden="true"><Send size={18} /></span>
            <p className="hint">No applications sent in {year} yet. They appear here month by month.</p>
          </div>
        )}
      </section>

      {summary?.automation?.paused && (
        <Link to="/app/settings/automation" className="notice notice-warn small" style={{ textDecoration: 'none' }}><PauseCircle size={16} /> {t('home.automationPaused')}</Link>
      )}
      {summary?.automation?.rules > 0 && !summary.automation.paused && (
        <Link to="/app/settings/automation" className="notice notice-info small" style={{ textDecoration: 'none' }}><Workflow size={16} /> {t('home.rulesActive', { count: summary.automation.rules })}</Link>
      )}

      <section className="cp-card" aria-labelledby="prog-h">
        <div className="spread"><h2 id="prog-h" className="cp-h">{t('home.inProgress')}</h2>{progress.length > 0 && <span className="doc-count">{progress.length}</span>}</div>
        {progress.map((a) => {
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
        {!progress.length && (
          <div className="cp-empty">
            <span className="cp-empty__icon" aria-hidden="true"><Search size={18} /></span>
            <p className="hint">Nothing in progress. Save a match or start an application.</p>
            <Link to="/app/jobs" className="btn btn-sm">Find jobs</Link>
          </div>
        )}
      </section>
    </aside>
  );
}
