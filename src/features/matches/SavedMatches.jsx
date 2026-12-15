// Bookmarked matches (jobs and scholarships tabs).
import { useState } from 'react';
import { Link } from 'react-router';
import { Bookmark } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useMatches, useRemovedSaved, useSetMatchState } from '@/hooks/useMatches';
import { fmtDate } from '@/lib/format';
import { usePrefetchOpportunity, useRates } from '@/hooks/useOpportunities';
import { OpportunityCard } from '@/components/OpportunityCard';
import { CardSkeleton, EmptyState } from '@/components/ui';

export default function SavedMatches() {
  const { user } = useAuth();
  const [type, setType] = useState('job');
  const { data, isLoading } = useMatches({ state: 'saved', type, minScore: 0, limit: 100 });
  const { data: removed } = useRemovedSaved(type);
  const setState = useSetMatchState();
  const prefetch = usePrefetchOpportunity();
  const { data: fx } = useRates();
  return (
    <div className="stack">
      <header className="spread" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1 className="page-title">Saved</h1>
          <p className="muted">{isLoading ? 'Loading…' : `${data?.length ?? 0} saved ${type === 'job' ? 'job' : 'scholarship'}${data?.length === 1 ? '' : 's'}. Bookmark any card to keep it here.`}</p>
        </div>
        <div className="segmented" role="group" aria-label="Type">
          {[['job', 'Jobs'], ['scholarship', 'Scholarships']].map(([k, l]) => <button key={k} type="button" aria-pressed={type === k} onClick={() => setType(k)}>{l}</button>)}
        </div>
      </header>
      <div className="grid-2">
        {isLoading ? <CardSkeleton count={3} /> : data.map((m) => (
          <OpportunityCard key={m.id} o={m.opportunity} score={m.score} reasons={m.reasons} matchState={m.state} onPrefetch={prefetch} rates={fx?.rates} currency={user?.currency}
            onBookmark={() => setState.mutate({ matchId: m.id, state: 'seen' })} />
        ))}
      </div>
      {!!removed?.length && (
        <section className="dash-card" aria-labelledby="removed-h">
          <div><h2 id="removed-h" className="pf-card__title">Expired <span className="doc-count">{removed.length}</span></h2>
          <p className="hint">These listings passed their deadline and are no longer listed. Your saved copy is kept.</p></div>
          <ul className="list-plain stack-sm">
            {removed.map((m) => {
              const o = m.opportunity_snapshot;
              return (
                <li key={m.id} className="ad-reply" style={{ alignItems: 'center' }}>
                  <div style={{ minWidth: 0, flex: 1 }}><strong>{o.title}</strong> <span className="muted">· {o.organization}</span><div className="hint">Deadline was {fmtDate(o.deadline, user?.time_zone)}</div></div>
                  <button className="btn btn-sm" onClick={() => setState.mutate({ matchId: m.id, state: 'seen' })}>Remove</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {data?.length === 0 && !removed?.length && <EmptyState icon={Bookmark} title="Nothing saved" action={<Link className="btn btn-primary" to={type === 'job' ? '/app/jobs' : '/app/scholarships'}>Browse matches</Link>}>Use the bookmark on any card to keep it here.</EmptyState>}
    </div>
  );
}
