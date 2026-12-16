import { Suspense, lazy, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { AlertTriangle, ArrowLeft, Bookmark, BookmarkCheck, CalendarClock, Check, CircleAlert, Clock, ExternalLink, Globe2, Share2, BellRing, Columns3, Briefcase, Wallet, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useListingDetails, useOpportunity, useRates } from '@/hooks/useOpportunities';
import { useMatchFor, useSetMatchState } from '@/hooks/useMatches';
import { useApplicationFor, useStartApplication } from '@/hooks/useApplications';
import DescriptionSections from '@/components/DescriptionSections';
import KeyFacts from '@/components/KeyFacts';
import { DeadlineChip, ErrorState, LineSkeleton, ScoreRing } from '@/components/ui';
import { bestOverlap } from '@core/timezones.js';
import { FX_ATTRIBUTION } from '@core/fx.js';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, REMOTE_LABEL, STATUS_LABEL, fmtDate, initials, payLabel } from '@/lib/format';
import { useProfile } from '@/hooks/useProfile';
import { userSkillSet } from '@core/scoring.js';
import { canonicalSkill } from '@core/skills.js';

const Markdown = lazy(() => import('@/components/Markdown'));

const GAP_LINK = { skills: '/app/profile#skills', experience: '/app/profile#experience', education: '/app/profile#education', 'preferences.citizenships': '/app/settings/preferences' };

/** Readable skill names: "sql" -> "SQL", "power bi" -> "Power BI", "python" -> "Python". */
export function skillLabel(k) {
  return String(k).split(' ').map((w) => (w.length <= 3 && /^[a-z]+$/.test(w) && !['and', 'of', 'for', 'the'].includes(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
}

export function routeFor(o) {
  if ((o.apply_routes ?? []).includes('api')) return 'api';
  if (o.apply_email) return 'email';
  return 'manual';
}

export default function OpportunityDetail() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: o, isLoading, error, refetch } = useOpportunity(id);
  const { data: match } = useMatchFor(id);
  const { data: app } = useApplicationFor(id);
  const { data: fx } = useRates();
  const live = useListingDetails({ opportunity_id: id });
  const start = useStartApplication();
  const setState = useSetMatchState();
  const [showFull, setShowFull] = useState(false);
  const { data: profile } = useProfile();

  if (isLoading) return <div className="detail"><div className="panel"><LineSkeleton lines={8} /></div><div className="panel"><LineSkeleton /></div></div>;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  const route = routeFor(o);
  const cta = route === 'api' ? t('detail.reviewApply') : route === 'email' ? t('detail.reviewEmail') : t('detail.guided');
  const closed = o.status === 'closed' || (o.deadline && new Date(o.deadline) < new Date());
  const overlap = o.type === 'job' ? bestOverlap(user?.time_zone ?? 'Africa/Kigali', o.allowed_timezones ?? []) : null;
  const pay = o.type === 'job' ? payLabel(o, { currency: user?.currency, rates: fx?.rates }) : null;

  const begin = async () => {
    const res = await start.mutateAsync({ opportunity_id: o.id });
    navigate(res.route === 'manual' ? `/app/applications/${res.application_id}/guided` : res.status === 'ready_for_review' ? `/app/applications/${res.application_id}/review` : `/app/applications/${res.application_id}`);
  };
  const share = async () => {
    const url = `${window.location.origin}/${o.type === 'job' ? 'jobs' : 'scholarships'}/${o.slug}`;
    if (navigator.share) await navigator.share({ title: o.title, url }).catch(() => {});
    else {
      await navigator.clipboard.writeText(url);
      toast.success('Public link copied');
    }
  };
  const remind = () => {
    setState.mutate({ matchId: match.id, state: 'saved', remindAt: new Date(Date.now() + 3 * 86400000).toISOString() });
    toast.success('We will remind you in 3 days.');
  };
  const addCompare = () => {
    const ids = JSON.parse(sessionStorage.getItem('compare') ?? '[]').filter((x) => x !== o.id);
    const next = [o.id, ...ids].slice(0, 3);
    sessionStorage.setItem('compare', JSON.stringify(next));
    navigate(`/app/compare?ids=${next.join(',')}`);
  };

  const have = userSkillSet(profile?.data ?? {});
  const skillRows = [...(o.skills ?? []).map((k) => [k, false]), ...(o.preferred_skills ?? []).map((k) => [k, true])];
  const band = !match ? null : match.score >= 85 ? ['Strong match', 'mint'] : match.score >= 70 ? ['Good match', 'sky'] : ['Possible match', 'slate'];
  const meta = [
    [CalendarClock, null, <DeadlineChip key="d" deadline={o.deadline} />],
    pay && [Wallet, `${pay.base}${pay.converted ? ` (${pay.converted})` : ''}`],
    o.type === 'job' && o.remote_type && [Globe2, REMOTE_LABEL[o.remote_type]],
    o.type === 'job' && o.employment_type && [Briefcase, [EMPLOYMENT_LABEL[o.employment_type], o.seniority].filter(Boolean).join(' · ')],
    overlap != null && [Clock, `${overlap}h overlap with your day`],
  ].filter(Boolean);

  return (
    <div className="opp">
      <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)} style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> {t('common.back')}</button>

      <header className={`opp-hero cat-${o.category}`}>
        <div className="opp-hero__top">
          <span className="opp-hero__logo" aria-hidden="true">{initials(o.organization)}</span>
          <div style={{ minWidth: 0 }}>
            <span className="chip">{CATEGORY_LABEL[o.category]}</span>
            <h1 className="opp-hero__title">{o.title}</h1>
            <p className="opp-hero__org">{o.organization}{o.host_institution ? ` · ${o.host_institution}` : ''}</p>
          </div>
        </div>
        <ul className="opp-hero__meta">
          {meta.map(([Icon, text, node], i) => <li key={i}>{node ?? <><Icon size={14} aria-hidden="true" /> {text}</>}</li>)}
        </ul>
        {pay?.converted && fx?.asOf && (
          <p className="small opp-hero__fx">
            Converted with rates from {fmtDate(fx.asOf, 'UTC')}
            {fx.source === 'exchangerate-api' && <> · <a className="link" href={FX_ATTRIBUTION.url} target="_blank" rel="noopener noreferrer">{FX_ATTRIBUTION.label}</a></>}
          </p>
        )}
      </header>

      <div className="detail">
        <article className="stack">
          {closed && <div className="notice notice-danger" role="status">{t('detail.closed')}</div>}
          {(o.status === 'unverified' || (o.flags ?? []).length > 0) && (
            <div className="notice notice-warn" role="note"><AlertTriangle size={18} aria-hidden="true" /> {t('detail.unverified')}</div>
          )}

          {o.summary && <p className="opp-summary">{o.summary}</p>}

          {skillRows.length > 0 && (
            <section className="dash-card" aria-labelledby="skills-h">
              <div className="spread">
                <h2 id="skills-h" className="pf-card__title">Skills</h2>
                <span className="hint">{skillRows.filter(([k]) => have.has(canonicalSkill(k))).length} of {skillRows.length} on your profile</span>
              </div>
              <ul className="opp-skills">
                {skillRows.map(([k, preferred]) => {
                  const ok = have.has(canonicalSkill(k));
                  return (
                    <li key={k} className="opp-skill" data-have={ok}>
                      {ok ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}
                      <span>{skillLabel(k)}</span>
                      {preferred && <span className="opp-skill__pref">nice to have</span>}
                      <span className="sr-only">{ok ? ' (on your profile)' : ' (not on your profile)'}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="dash-card" aria-labelledby="kf-h">
            <h2 id="kf-h" className="pf-card__title">{t('detail.keyFacts')}</h2>
            <KeyFacts o={o} timeZone={user?.time_zone} />
          </section>

          {o.description_sections && (
            <section className="dash-card" aria-label="Job description">
              <DescriptionSections sections={o.description_sections} organization={o.organization} />
              <p className="hint">Organized by CareerPilot from the original posting. The official page is the reference.</p>
            </section>
          )}
          {!o.description_sections && !!(o.requirements ?? []).length && (
            <section className="dash-card" aria-labelledby="req-h">
              <h2 id="req-h" className="pf-card__title">Requirements</h2>
              <ul className="opp-checks">{o.requirements.map((r) => <li key={r}><Check size={15} aria-hidden="true" />{r}</li>)}</ul>
            </section>
          )}
          {!!(o.required_documents ?? []).length && (
            <section className="dash-card" aria-labelledby="docs-req-h">
              <h2 id="docs-req-h" className="pf-card__title">Required documents</h2>
              <ul className="opp-checks">{o.required_documents.map((r) => <li key={r}><Check size={15} aria-hidden="true" /><span style={{ textTransform: 'capitalize' }}>{r.replace(/_/g, ' ')}</span></li>)}</ul>
              <Link className="link small" to="/app/profile#documents">Check your documents</Link>
            </section>
          )}

          <section className="dash-card" aria-labelledby="desc-h">
            <h2 id="desc-h" className="pf-card__title">Description</h2>
            {live.isLoading && <><p className="small muted" role="status">Loading the latest details from {o.source?.name ?? 'the original site'}…</p><LineSkeleton lines={6} /></>}
            {live.data?.available === false && <div className="notice notice-warn" role="status">This opportunity is no longer listed on {live.data.source ?? 'the original site'}. It will disappear from CareerPilot shortly.</div>}
            {live.data?.description_md ? (
              <>
                <div className="opp-desc" style={showFull ? undefined : { maxHeight: 420, overflow: 'hidden', maskImage: 'linear-gradient(#000 70%, transparent)' }}>
                  <Suspense fallback={<LineSkeleton lines={6} />}><Markdown>{live.data.description_md}</Markdown></Suspense>
                </div>
                <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowFull((v) => !v)} aria-expanded={showFull}>{showFull ? 'Show less' : 'Show full description'}</button>
              </>
            ) : !live.isLoading && live.data?.available !== false && <p className="muted">Read the full description on the official page.</p>}
            <div className="opp-source">
              <span className="hint">
                {live.data?.description_md ? `Fetched live from ${live.data.source}; not stored by CareerPilot. ` : ''}
                Source: {o.source?.name ?? 'official page'}{o.source?.attribution ? ` · ${o.source.attribution}` : ''} · {o.last_verified ? t('detail.lastVerified', { date: fmtDate(o.last_verified, user?.time_zone) }) : 'not yet verified'}
              </span>
              <a className="btn btn-sm" href={o.source_url || o.application_url} target="_blank" rel="noopener noreferrer nofollow">{t('detail.original')} <ExternalLink size={14} /></a>
            </div>
          </section>
          {o.ai_essay_policy && <div className="notice notice-info"><strong>Programme rule on AI:</strong>&nbsp;{o.ai_essay_policy}</div>}
        </article>

        <aside className="action-card opp-side" aria-label="Your match and actions">
          <div className="dash-card">
            {match ? (
              <>
                <div className="opp-score">
                  <ScoreRing value={match.score} label={`Match score ${match.score}`} />
                  <div>
                    <span className="opp-band" style={{ background: `var(--${band[1]})` }}>{band[0]}</span>
                    <div className="hint" style={{ marginTop: 4 }}>Based on your profile and preferences</div>
                  </div>
                </div>
                <div className="stack-sm">
                  <h2 className="opp-side__h">{t('detail.reasons')}</h2>
                  <ul className="opp-checks opp-checks--ok">{match.reasons.map((r) => <li key={r}><Check size={15} aria-hidden="true" />{r}</li>)}</ul>
                </div>
                {!!match.gaps.length && (
                  <div className="stack-sm">
                    <h2 className="opp-side__h">{t('detail.gaps')}</h2>
                    <ul className="opp-checks opp-checks--gap">
                      {match.gaps.map((g) => <li key={g.text}><CircleAlert size={15} aria-hidden="true" /><span>{g.text}. {GAP_LINK[g.field] && <Link className="link" to={GAP_LINK[g.field]}>Add it if you have it</Link>}</span></li>)}
                    </ul>
                  </div>
                )}
              </>
            ) : <p className="muted small"><Sparkles size={14} aria-hidden="true" /> No match score yet. Complete your profile to see how well this fits.</p>}
          </div>

          <div className="dash-card">
            <div className="spread"><span className="opp-side__h">Deadline</span><DeadlineChip deadline={o.deadline} /></div>
            {o.deadline && <p className="hint" style={{ marginTop: -8 }}>{fmtDate(o.deadline, user?.time_zone, "EEEE d MMMM yyyy, HH:mm")} your time</p>}
            {app ? (
              <Link className="btn btn-primary opp-cta" to={`/app/applications/${app.id}`}>Open application · {STATUS_LABEL[app.status]}</Link>
            ) : (
              <button className="btn btn-primary opp-cta" onClick={begin} disabled={closed || start.isPending}>{start.isPending ? 'Preparing…' : cta}</button>
            )}
            <p className="hint opp-safe"><ShieldCheck size={14} aria-hidden="true" /> {route === 'manual' ? 'We prepare everything; you submit on the official site.' : 'You see exactly what will be sent before anything leaves CareerPilot.'}</p>
            <div className="opp-actions">
              {match && (
                <button className="btn btn-sm" aria-pressed={match.state === 'saved'} onClick={() => setState.mutate({ matchId: match.id, state: match.state === 'saved' ? 'seen' : 'saved' })}>
                  {match.state === 'saved' ? <BookmarkCheck size={16} /> : <Bookmark size={16} />} {match.state === 'saved' ? 'Saved' : 'Save'}
                </button>
              )}
              {match && <button className="btn btn-sm" onClick={remind}><BellRing size={16} /> Remind me in 3 days</button>}
              <button className="btn btn-sm" onClick={share}><Share2 size={16} /> Share</button>
              <button className="btn btn-sm" onClick={addCompare}><Columns3 size={16} /> Compare</button>
            </div>
          </div>
        </aside>
      </div>

      {/* Phones: score and the main action stay within reach while reading. */}
      <div className="opp-mobilebar" aria-hidden="true">
        {match && <span className="opp-mobilebar__score">{match.score}%</span>}
        {app
          ? <Link tabIndex={-1} className="btn btn-primary" to={`/app/applications/${app.id}`}>Open application</Link>
          : <button tabIndex={-1} className="btn btn-primary" onClick={begin} disabled={closed || start.isPending}>{start.isPending ? 'Preparing…' : cta}</button>}
      </div>
    </div>
  );
}
