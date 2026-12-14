import { Suspense, lazy, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { AlertTriangle, ArrowLeft, Bookmark, BookmarkCheck, Clock, ExternalLink, Share2, BellRing, Columns3 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useListingDetails, useOpportunity, useRates } from '@/hooks/useOpportunities';
import { useMatchFor, useSetMatchState } from '@/hooks/useMatches';
import { useApplicationFor, useStartApplication } from '@/hooks/useApplications';
import KeyFacts from '@/components/KeyFacts';
import { DeadlineChip, ErrorState, LineSkeleton, ScoreRing } from '@/components/ui';
import { bestOverlap } from '@core/timezones.js';
import { FX_ATTRIBUTION } from '@core/fx.js';
import { CATEGORY_LABEL, STATUS_LABEL, fmtDate, payLabel } from '@/lib/format';

const Markdown = lazy(() => import('@/components/Markdown'));

const GAP_LINK = { skills: '/app/profile#skills', experience: '/app/profile#experience', education: '/app/profile#education', 'preferences.citizenships': '/app/settings/preferences' };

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

  return (
    <div>
      <button className="btn btn-ghost btn-sm" onClick={() => navigate(-1)} style={{ marginBottom: 12 }}><ArrowLeft size={16} /> {t('common.back')}</button>
      <div className="detail">
        <article className="stack">
          <header className={`panel cat-${o.category}`} style={{ background: 'var(--cat)', color: 'var(--pastel-ink)', border: 0 }}>
            <div className="stack-sm">
              <span className="chip" style={{ alignSelf: 'flex-start' }}>{CATEGORY_LABEL[o.category]}</span>
              <h1 className="page-title">{o.title}</h1>
              <p style={{ fontWeight: 500 }}>{o.organization}{o.host_institution ? ` · ${o.host_institution}` : ''}</p>
              <div className="row">
                <DeadlineChip deadline={o.deadline} />
                {pay && <span className="chip">{pay.base}{pay.converted ? ` (${pay.converted})` : ''}</span>}
                {pay?.converted && fx?.asOf && (
                  <span className="small">
                    Converted with rates from {fmtDate(fx.asOf, 'UTC')}
                    {fx.source === 'exchangerate-api' && <> · <a className="link" href={FX_ATTRIBUTION.url} target="_blank" rel="noopener noreferrer">{FX_ATTRIBUTION.label}</a></>}
                  </span>
                )}
                {overlap != null && <span className="chip"><Clock size={14} /> {overlap}h overlap with your working day</span>}
              </div>
            </div>
          </header>

          {closed && <div className="notice notice-danger" role="status">{t('detail.closed')}</div>}
          {(o.status === 'unverified' || (o.flags ?? []).length > 0) && (
            <div className="notice notice-warn" role="note"><AlertTriangle size={18} aria-hidden="true" /> {t('detail.unverified')}</div>
          )}

          {o.summary && <p style={{ fontSize: 17 }}>{o.summary}</p>}
          <section className="card stack-sm" aria-labelledby="kf-h">
            <h2 id="kf-h" style={{ fontSize: 18 }}>{t('detail.keyFacts')}</h2>
            <KeyFacts o={o} timeZone={user?.time_zone} />
          </section>

          {!!(o.requirements ?? []).length && (
            <section className="card stack-sm"><h2 style={{ fontSize: 18 }}>Requirements</h2><ul>{o.requirements.map((r) => <li key={r}>{r}</li>)}</ul></section>
          )}
          {!!(o.required_documents ?? []).length && (
            <section className="card stack-sm"><h2 style={{ fontSize: 18 }}>Required documents</h2><ul>{o.required_documents.map((r) => <li key={r}>{r.replace(/_/g, ' ')}</li>)}</ul></section>
          )}

          <section className="card stack-sm" aria-labelledby="desc-h">
            <h2 id="desc-h" style={{ fontSize: 18 }}>Description</h2>
            {live.isLoading && <><p className="small muted" role="status">Loading the latest details from {o.source?.name ?? 'the original site'}…</p><LineSkeleton lines={6} /></>}
            {live.data?.available === false && <div className="notice notice-warn" role="status">This opportunity is no longer listed on {live.data.source ?? 'the original site'}. It will disappear from CareerPilot shortly.</div>}
            {live.data?.description_md ? (
              <>
                <div style={showFull ? undefined : { maxHeight: 420, overflow: 'hidden', maskImage: 'linear-gradient(#000 70%, transparent)' }}>
                  <Suspense fallback={<LineSkeleton lines={6} />}><Markdown>{live.data.description_md}</Markdown></Suspense>
                </div>
                <button className="btn btn-sm" onClick={() => setShowFull((v) => !v)} aria-expanded={showFull}>{showFull ? 'Show less' : 'Show full description'}</button>
                <p className="small muted">Fetched live from {live.data.source} just now; not stored by CareerPilot.</p>
              </>
            ) : !live.isLoading && live.data?.available !== false && <p className="muted">Read the full description on the official page.</p>}
            <p className="small muted">
              Source: {o.source?.name ?? 'official page'}{o.source?.attribution ? ` · ${o.source.attribution}` : ''} · {o.last_verified ? t('detail.lastVerified', { date: fmtDate(o.last_verified, user?.time_zone) }) : 'not yet verified'}
            </p>
            <a className="btn btn-sm" href={o.source_url || o.application_url} target="_blank" rel="noopener noreferrer nofollow">{t('detail.original')} <ExternalLink size={14} /></a>
          </section>
          {o.ai_essay_policy && <div className="notice notice-info"><strong>Programme rule on AI:</strong>&nbsp;{o.ai_essay_policy}</div>}
        </article>

        <aside className="panel action-card" aria-label="Your match and actions">
          {match ? (
            <>
              <div className="row"><ScoreRing value={match.score} label={`Match score ${match.score}`} /><div><strong>Match score</strong><div className="small muted">Weights v{match.weights_version}</div></div></div>
              <div className="stack-sm">
                <h2 style={{ fontSize: 16 }}>{t('detail.reasons')}</h2>
                <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{match.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              </div>
              {!!match.gaps.length && (
                <div className="stack-sm">
                  <h2 style={{ fontSize: 16 }}>{t('detail.gaps')}</h2>
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                    {match.gaps.map((g) => <li key={g.text}>{g.text}. {GAP_LINK[g.field] && <Link className="link" to={GAP_LINK[g.field]}>Add it if you have it</Link>}</li>)}
                  </ul>
                </div>
              )}
            </>
          ) : <p className="muted small">No match score yet. Complete your profile to see how well this fits.</p>}
          <div className="row"><strong>Deadline</strong> <DeadlineChip deadline={o.deadline} /></div>
          {o.deadline && <p className="small muted">{fmtDate(o.deadline, user?.time_zone, "EEEE d MMMM yyyy, HH:mm")} your time</p>}

          {app ? (
            <Link className="btn btn-primary" to={`/app/applications/${app.id}`}>Open application · {STATUS_LABEL[app.status]}</Link>
          ) : (
            <button className="btn btn-primary" onClick={begin} disabled={closed || start.isPending}>{start.isPending ? 'Preparing…' : cta}</button>
          )}
          <p className="small muted">{route === 'manual' ? 'We prepare everything; you submit on the official site.' : 'You will see exactly what will be sent before anything leaves CareerPilot.'}</p>
          <div className="row">
            {match && (
              <button className="btn btn-sm" aria-pressed={match.state === 'saved'} onClick={() => setState.mutate({ matchId: match.id, state: match.state === 'saved' ? 'seen' : 'saved' })}>
                {match.state === 'saved' ? <BookmarkCheck size={16} /> : <Bookmark size={16} />} {match.state === 'saved' ? 'Saved' : 'Save'}
              </button>
            )}
            {match && <button className="btn btn-sm" onClick={remind}><BellRing size={16} /> Remind me in 3 days</button>}
            <button className="btn btn-sm" onClick={share}><Share2 size={16} /> Share</button>
            <button className="btn btn-sm" onClick={addCompare}><Columns3 size={16} /> Compare</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
