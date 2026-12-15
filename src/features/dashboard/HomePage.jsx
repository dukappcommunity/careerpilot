import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight, Briefcase, CalendarClock, CheckCircle2, ChevronDown, Clock, Code2, GraduationCap, LayoutGrid, Megaphone, MessagesSquare, Palette, BarChart3, Building2, Send, ShieldCheck, Sparkles } from 'lucide-react';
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

/** One number in the "At a glance" card. Colour only when it needs the user's attention. */
function Stat({ label, value, sub, to, icon: Icon, tone, attention }) {
  return (
    <Link to={to} className="dash-stat" data-zero={!value}>
      <span className="dash-stat__icon" style={attention ? { background: `var(--${tone})` } : undefined} aria-hidden="true"><Icon size={16} /></span>
      <span className="dash-stat__value">{value ?? '–'}{sub && <span className="dash-stat__sub"> {sub}</span>}</span>
      <span className="dash-stat__label">{label}</span>
    </Link>
  );
}

const ACTION = {
  ready_for_review: [CheckCircle2, 'sky', 'Review'],
  needs_information: [AlertCircle, 'peach', 'Fix'],
};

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

  const actions = s.action_needed ?? [];
  const dateLine = formatInTimeZone(new Date(), user?.time_zone ?? 'Africa/Kigali', 'EEEE d MMMM');
  return (
    <div className="dash">
      <header className="dash-hero">
        <div style={{ minWidth: 0 }}>
          <p className="dash-hero__date">{dateLine}</p>
          <h1 className="dash-hero__title">{t(greet, { name: firstName })}</h1>
          <p className="dash-hero__sub">
            <span className={today ? 'dash-hero__new' : undefined}>{today ? t('greeting.matches', { count: today }) : t('greeting.noMatches')}</span>
            {summary.data && <span> · {actions.length ? `${actions.length} ${actions.length === 1 ? 'thing needs' : 'things need'} you` : 'nothing waiting on you'}</span>}
          </p>
        </div>
        <div className="dash-hero__actions">
          <Link className="btn" to="/app/jobs"><Briefcase size={16} aria-hidden="true" /> Jobs</Link>
          <Link className="btn" to="/app/scholarships"><GraduationCap size={16} aria-hidden="true" /> Scholarships</Link>
        </div>
      </header>

      <section className="dash-card" aria-labelledby="glance-h">
        <h2 id="glance-h" className="pf-card__title">At a glance</h2>
        <div className="dash-stats">
          <Stat icon={Sparkles} tone="mint" attention={s.new_matches > 0} label={t('tiles.newMatches')} value={s.new_matches} to="/app/jobs?sort=score" />
          <Stat icon={ShieldCheck} tone="sky" attention={s.pending_approval > 0} label={t('tiles.pending')} value={s.pending_approval} to="/app/applications?status=ready_for_review" />
          <Stat icon={AlertCircle} tone="peach" attention={s.needs_information > 0} label={t('tiles.needsInfo')} value={s.needs_information} to="/app/applications?status=needs_information" />
          <Stat icon={CalendarClock} tone="pink" attention={s.deadlines_7d > 0} label={t('tiles.deadlines')} value={s.deadlines_7d} to="/app/calendar" />
          <Stat icon={MessagesSquare} tone="lavender" attention={s.interviews > 0} label={t('tiles.interviews')} value={s.interviews} to="/app/applications?status=interview" />
          <Stat icon={Send} label={t('tiles.submitted')} value={s.submitted_month} sub={s.submitted_all != null ? `of ${s.submitted_all}` : null} to="/app/applications?view=table" />
        </div>
      </section>

      {summary.data && (
        <section className="dash-card" aria-labelledby="action-h">
          <div className="spread">
            <h2 id="action-h" className="pf-card__title">{t('home.actionNeeded')} {actions.length > 0 && <span className="doc-count">{actions.length}</span>}</h2>
            {actions.length > 0 && <Link className="link small" to="/app/applications">All applications</Link>}
          </div>
          {actions.length ? (
            <ul className="list-plain dash-actions">
              {actions.map((a) => {
                const [Icon, tone, cta] = ACTION[a.status] ?? [Clock, 'slate', 'Open'];
                return (
                  <li key={a.id} className="dash-action">
                    <span className="dash-action__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><Icon size={18} /></span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="dash-action__title">{a.title} <span className="muted">· {a.organization}</span></div>
                      <div className="hint">
                        {STATUS_LABEL[a.status]}
                        {a.status === 'needs_information' && a.missing_items?.length ? `: ${a.missing_items.map((m) => m.label).join(', ')}` : ''}
                        {a.deadline ? ` · due ${fmtDate(a.deadline, user?.time_zone)}` : ''}
                      </div>
                    </div>
                    <Link className="btn btn-sm btn-primary" to={a.status === 'ready_for_review' ? `/app/applications/${a.id}/review` : `/app/applications/${a.id}`}>
                      {cta}<span className="sr-only">: {a.title}</span> <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="dash-clear"><CheckCircle2 size={18} aria-hidden="true" /> All caught up. Nothing is waiting for your approval or information.</p>
          )}
        </section>
      )}

      <section className="stack-sm" aria-labelledby="top-h">
        <div className="spread">
          <h2 id="top-h" className="card-title">{t('home.topMatches')}</h2>
          <Link className="link small" to={isSch ? '/app/scholarships' : '/app/jobs'}>See all</Link>
        </div>
        <div className="pill-row dash-filters" role="toolbar" aria-label="Filter by category">
          {CATEGORY_PILLS.map(([key, i18nKey, Icon, label]) => (
            <button key={key || 'all'} className="choice-chip" aria-pressed={category === key} onClick={() => setParams(key ? { category: key } : {}, { replace: true })}>
              <Icon size={15} aria-hidden="true" /> {i18nKey ? t(i18nKey) : label}
            </button>
          ))}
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
        <details className="dash-card dash-possible">
          <summary>
            <span><span className="dash-possible__title">{t('home.possible')}</span> <span className="doc-count">{possible.data.length}</span></span>
            <span className="hint">Scores 50–69. We don't notify you about these. <ChevronDown size={16} aria-hidden="true" className="dash-possible__chev" /></span>
          </summary>
          <div className="stack-sm" style={{ marginTop: 12 }}>
            {possible.data.map((m) => <OpportunityCard key={m.id} variant="list" o={m.opportunity} score={m.score} reasons={m.reasons} onPrefetch={prefetch} />)}
          </div>
        </details>
      )}
      <SkillGaps compact />
      <p className="hint row"><Briefcase size={14} aria-hidden="true" /> Listings come from official job-board APIs and programme pages, re-checked daily.</p>
    </div>
  );
}
