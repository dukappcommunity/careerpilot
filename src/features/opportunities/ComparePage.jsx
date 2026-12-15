// Compare up to 3 jobs or scholarships side by side.
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Columns3, X } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { EmptyState, LineSkeleton, ScoreBadge } from '@/components/ui';
import { eligibilityText } from '@/components/KeyFacts';
import { CATEGORY_LABEL, LEVEL_LABEL, REMOTE_LABEL, countryName, deadlineLabel, initials, payLabel } from '@/lib/format';

export default function ComparePage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const ids = (params.get('ids') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 3);
  const { data, isLoading } = useQuery({
    queryKey: ['compare', ids],
    enabled: ids.length > 0,
    queryFn: async () => {
      const [opps, matches] = await Promise.all([
        supabase.from('opportunities').select('*').in('id', ids).then(unwrap),
        supabase.from('matches').select('opportunity_id, score').eq('user_id', user.id).in('opportunity_id', ids).then(unwrap),
      ]);
      const score = Object.fromEntries(matches.map((m) => [m.opportunity_id, m.score]));
      return ids.map((id) => opps.find((o) => o.id === id)).filter(Boolean).map((o) => ({ ...o, score: score[o.id] }));
    },
  });
  if (!ids.length)
    return (
      <div className="stack">
        <h1 className="page-title">Compare</h1>
        <EmptyState icon={Columns3} title="Nothing to compare yet">Open a listing and choose "Compare" to add it here (up to 3).</EmptyState>
      </div>
    );
  if (isLoading) return <LineSkeleton lines={6} />;
  const rows = [
    ['Match', (o) => <ScoreBadge score={o.score} />],
    ['Organisation', (o) => o.organization],
    ['Field', (o) => CATEGORY_LABEL[o.category]],
    ['Deadline', (o) => deadlineLabel(o.deadline).text],
    ['Pay / funding', (o) => (o.type === 'job' ? payLabel(o)?.base ?? 'Not listed' : o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : 'Not stated')],
    ['Where', (o) => (o.type === 'job' ? REMOTE_LABEL[o.remote_type] ?? '–' : countryName(o.host_country) ?? '–')],
    ['Level', (o) => (o.type === 'job' ? (o.seniority ? o.seniority[0].toUpperCase() + o.seniority.slice(1) : '–') : (o.degree_levels ?? []).map((l) => LEVEL_LABEL[l]).join(', '))],
    ['Eligibility', (o) => eligibilityText(o)],
    ['Skills / fields', (o) => (o.type === 'job' ? o.skills : o.fields_of_study)?.slice(0, 6).join(', ') || '–'],
  ];
  return (
    <div className="stack">
      <header>
        <h1 className="page-title">Compare</h1>
        <p className="muted">{data.length} of 3 side by side. Add more from any listing with “Compare”.</p>
      </header>
      <div className="dash-card cmp-wrap">
        <table className="cmp">
          <thead>
            <tr><th scope="col"><span className="sr-only">Attribute</span></th>{data.map((o) => (
              <th key={o.id} scope="col">
                <div className={`cmp-head cat-${o.category}`}>
                  <span className="cmp-head__logo" aria-hidden="true">{initials(o.organization)}</span>
                  <Link className="cmp-head__title" to={`/app/opportunities/${o.id}`}>{o.title}</Link>
                  <button className="btn btn-ghost icon-btn btn-sm cmp-head__x" onClick={() => setParams({ ids: ids.filter((x) => x !== o.id).join(',') })} aria-label={`Remove ${o.title}`}><X size={14} /></button>
                </div>
              </th>
            ))}</tr>
          </thead>
          <tbody>{rows.map(([label, fn]) => <tr key={label}><th scope="row">{label}</th>{data.map((o) => <td key={o.id}>{fn(o)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
