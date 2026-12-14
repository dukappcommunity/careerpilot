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
      <h1 className="page-title">Saved</h1>
      <div className="pill-row" role="tablist">
        {[['job', 'Jobs'], ['scholarship', 'Scholarships']].map(([k, l]) => <button key={k} role="tab" aria-selected={type === k} className="pill" onClick={() => setType(k)}>{l}</button>)}
      </div>
      <div className="grid-3">
        {isLoading ? <CardSkeleton count={3} /> : data.map((m) => (
          <OpportunityCard key={m.id} o={m.opportunity} score={m.score} reasons={m.reasons} matchState={m.state} onPrefetch={prefetch} rates={fx?.rates} currency={user?.currency}
            onBookmark={() => setState.mutate({ matchId: m.id, state: 'seen' })} />
        ))}
      </div>
      {!!removed?.length && (
        <section className="stack-sm" aria-labelledby="removed-h">
          <h2 id="removed-h" className="card-title">Expired</h2>
          <p className="small muted">These listings passed their deadline and were removed after 5 days. Your saved copy is kept.</p>
          <ul className="list-plain stack-sm">
            {removed.map((m) => {
              const o = m.opportunity_snapshot;
              return (
                <li key={m.id} className="list-row" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                  <div><strong>{o.title}</strong> <span className="muted">· {o.organization}</span><div className="small muted">Deadline was {fmtDate(o.deadline, user?.time_zone)}</div></div>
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
