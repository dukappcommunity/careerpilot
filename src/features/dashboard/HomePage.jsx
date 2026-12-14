import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Briefcase, CheckCircle2, Clock, Code2, GraduationCap, LayoutGrid, Megaphone, Palette, BarChart3, Building2, Sparkles } from 'lucide-react';
import { formatInTimeZone } from 'date-fns-tz';
import { useAuth } from '@/hooks/useAuth';
import { useDashboard } from '@/hooks/useDashboard';
import { useMatches, useSetMatchState } from '@/hooks/useMatches';
import { usePrefetchOpportunity, useRates } from '@/hooks/useOpportunities';
import { useUpdateUser } from '@/hooks/useProfile';
import { OpportunityCard } from '@/components/OpportunityCard';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/ui';
import { STATUS_LABEL, fmtDate } from '@/lib/format';
import SkillGaps from '@/features/matches/SkillGaps';

export const CATEGORY_PILLS = [
  ['', 'home.all', LayoutGrid], ['it-software', null, Code2, 'IT & Software'], ['data', null, BarChart3, 'Data'], ['design', null, Palette, 'Design'],
  ['business', null, Building2, 'Business'], ['media', null, Megaphone, 'Media'], ['scholarships', null, GraduationCap, 'Scholarships'],
];

function Tile({ label, value, to, tone }) {
  return (
    <Link to={to} className="card" style={{ textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: 4, background: tone ? `var(--${tone})` : undefined, color: tone ? 'var(--pastel-ink)' : undefined }}>
      <span className="small" style={{ opacity: 0.8 }}>{label}</span>
      <span style={{ fontSize: 28, fontWeight: 600 }}>{value ?? '–'}</span>
    </Link>
  );
}

export default function HomePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const category = params.get('category') ?? '';
  const isSch = category === 'scholarships';
  const summary = useDashboard();
  const top = useMatches({ minScore: user ? 70 : 70, category: category && !isSch ? category : undefined, type: isSch ? 'scholarship' : undefined, limit: 8 });
  const possible = useMatches({ minScore: 50, maxScore: 69, limit: 6 });
  const setState = useSetMatchState();
  const prefetch = usePrefetchOpportunity();
  const { data: fx } = useRates();
  const updateUser = useUpdateUser();
  const marked = useRef(false);

  // "New since last visit" is computed from last_seen_at; mark this visit once the summary has loaded.
  useEffect(() => {
    if (summary.data && !marked.current) {
      marked.current = true;
      const timer = setTimeout(() => updateUser.mutate({ last_seen_at: new Date().toISOString() }), 5000);
      return () => clearTimeout(timer);
    }
  }, [summary.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const hour = Number(formatInTimeZone(new Date(), user?.time_zone ?? 'Africa/Kigali', 'H'));
  const greet = hour < 12 ? 'greeting.morning' : hour < 18 ? 'greeting.afternoon' : 'greeting.evening';
  const firstName = (user?.full_name ?? '').split(' ')[0] || 'there';
  const today = summary.data?.new_matches_today ?? 0;
  const s = summary.data ?? {};

  const bookmark = (m) => () => setState.mutate({ matchId: m.id, state: m.state === 'saved' ? 'seen' : 'saved' });

  return (
    <div>
      <header className="section">
        <h1 className="headline">
          {t(greet, { name: firstName })}{' '}
          <span className="muted">{today ? t('greeting.matches', { count: today }) : t('greeting.noMatches')}</span>
        </h1>
        <div className="pill-row" role="toolbar" aria-label="Filter by category">
          {CATEGORY_PILLS.map(([key, i18nKey, Icon, label]) => (
            <button key={key || 'all'} className="pill" aria-pressed={category === key} onClick={() => setParams(key ? { category: key } : {}, { replace: true })}>
              <Icon size={16} aria-hidden="true" /> {i18nKey ? t(i18nKey) : label}
            </button>
          ))}
        </div>
      </header>

      <section className="section" aria-label="Summary">
        <div className="grid-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Tile label={t('tiles.newMatches')} value={s.new_matches} to="/app/jobs?sort=score" tone="mint" />
          <Tile label={t('tiles.submitted')} value={s.submitted_month != null ? `${s.submitted_month} / ${s.submitted_all}` : null} to="/app/applications?view=table" />
          <Tile label={t('tiles.pending')} value={s.pending_approval} to="/app/applications?status=ready_for_review" tone={s.pending_approval ? 'sky' : undefined} />
          <Tile label={t('tiles.needsInfo')} value={s.needs_information} to="/app/applications?status=needs_information" tone={s.needs_information ? 'peach' : undefined} />
          <Tile label={t('tiles.deadlines')} value={s.deadlines_7d} to="/app/calendar" tone={s.deadlines_7d ? 'pink' : undefined} />
          <Tile label={t('tiles.interviews')} value={s.interviews} to="/app/applications?status=interview" tone={s.interviews ? 'lavender' : undefined} />
        </div>
      </section>

      {!!s.action_needed?.length && (
        <section className="section" aria-labelledby="action-h">
          <h2 id="action-h" className="card-title">{t('home.actionNeeded')}</h2>
          <ul className="list-plain stack-sm">
            {s.action_needed.map((a) => (
              <li key={a.id} className="list-row">
                <span aria-hidden="true">{a.status === 'ready_for_review' ? <CheckCircle2 /> : a.status === 'needs_information' ? <AlertCircle /> : <Clock />}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{a.title} <span className="muted">· {a.organization}</span></div>
                  <div className="small muted">
                    {STATUS_LABEL[a.status]}
                    {a.status === 'needs_information' && a.missing_items?.length ? `: ${a.missing_items.map((m) => m.label).join(', ')}` : ''}
                    {a.deadline ? ` · due ${fmtDate(a.deadline, user?.time_zone)}` : ''}
                  </div>
                </div>
                <Link className="btn btn-sm btn-primary" to={a.status === 'ready_for_review' ? `/app/applications/${a.id}/review` : `/app/applications/${a.id}`}>
                  {a.status === 'ready_for_review' ? 'Review' : a.status === 'needs_information' ? 'Fix' : 'Open'}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="top-h">
        <div className="spread">
          <h2 id="top-h" className="card-title">{t('home.topMatches')}</h2>
          <Link className="btn btn-sm" to={isSch ? '/app/scholarships' : '/app/jobs'}>See all</Link>
        </div>
        {top.isError ? <ErrorState error={top.error} onRetry={top.refetch} /> : (
          <div className="grid-2">
            {top.isLoading ? <CardSkeleton count={4} /> : top.data.map((m) => (
              <OpportunityCard key={m.id} o={m.opportunity} score={m.score} reasons={m.reasons} matchState={m.state} onBookmark={bookmark(m)} onPrefetch={prefetch} rates={fx?.rates} currency={user?.currency} />
            ))}
          </div>
        )}
        {top.data?.length === 0 && (
          <EmptyState icon={Sparkles} title="No strong matches yet" action={<div className="row"><Link className="btn btn-primary" to="/app/profile">Complete your profile</Link><Link className="btn" to="/app/settings/preferences">Adjust preferences</Link></div>}>
            New listings arrive every day. A complete profile and clear preferences give the best matches.
          </EmptyState>
        )}
      </section>

      {!!possible.data?.length && (
        <section className="section" aria-labelledby="possible-h">
          <h2 id="possible-h" className="card-title">{t('home.possible')} <span className="muted small">(scores 50–69, not notified)</span></h2>
          <div className="stack-sm">
            {possible.data.map((m) => <OpportunityCard key={m.id} variant="list" o={m.opportunity} score={m.score} reasons={m.reasons} onPrefetch={prefetch} />)}
          </div>
        </section>
      )}
      <div className="section"><SkillGaps compact /></div>
      <p className="small muted row"><Briefcase size={14} aria-hidden="true" /> Listings come from official job-board APIs and programme pages, re-checked daily.</p>
    </div>
  );
}
