import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { BellPlus, LayoutGrid, List, SearchX } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useOpportunitySearch, usePrefetchOpportunity, useRates } from '@/hooks/useOpportunities';
import { useSetMatchState } from '@/hooks/useMatches';
import { useSaveSearch } from '@/hooks/useDashboard';
import { OpportunityCard } from '@/components/OpportunityCard';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/ui';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, REMOTE_LABEL } from '@/lib/format';
import SalaryRange from './SalaryRange';
import DismissDialog from './DismissDialog';

const SALARY_MAX = 300000;
const list = (v) => (v ? v.split(',').filter(Boolean) : []);

/** Filters and sort live in the URL so results can be shared and Back works. */
function useUrlFilters() {
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) ?? '';
  const set = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      const val = Array.isArray(v) ? v.join(',') : v;
      if (val === '' || val == null) next.delete(k);
      else next.set(k, String(val));
    }
    setParams(next, { replace: true });
  };
  return { params, get, set };
}

function CheckGroup({ title, name, options, selected, onChange, open = true }) {
  return (
    <details open={open}>
      <summary>{title}<span className="muted small">{selected.length || ''}</span></summary>
      <div className="stack-sm" style={{ paddingTop: 4 }}>
        {options.map(([value, label]) => (
          <label key={value} className="checkbox">
            <input type="checkbox" name={name} checked={selected.includes(value)} onChange={(e) => onChange(e.target.checked ? [...selected, value] : selected.filter((x) => x !== value))} />
            {label}
          </label>
        ))}
      </div>
    </details>
  );
}

export default function FindPage({ type }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { params, get, set } = useUrlFilters();
  const [dismissing, setDismissing] = useState(null);
  const isJob = type === 'job';
  const view = get('view') || 'grid';
  const salary = [Number(get('smin') || 0), Number(get('smax') || SALARY_MAX)];

  const query = useMemo(() => {
    const q = { type, sort: get('sort') || 'score' };
    if (get('q')) q.q = get('q');
    if (get('min_score')) q.min_score = Number(get('min_score'));
    if (isJob) {
      if (list(get('emp')).length) q.employment_types = list(get('emp'));
      if (list(get('remote')).length) q.remote_types = list(get('remote'));
      if (list(get('level')).length) q.seniority = list(get('level'));
      if (list(get('cat')).length) q.categories = list(get('cat'));
      if (get('period')) q.salary_period = get('period');
      if (get('tz')) q.timezone = get('tz');
      if (salary[0] > 0) q.salary_min = salary[0];
      if (salary[1] < SALARY_MAX) q.salary_max = salary[1];
      if (get('posted')) q.posted_within_days = Number(get('posted'));
    } else {
      if (list(get('degree')).length) q.degree_levels = list(get('degree'));
      if (get('country')) q.host_country = get('country').toUpperCase();
      if (get('funding')) q.funding_type = get('funding');
      if (get('before')) q.deadline_before = new Date(get('before')).toISOString();
    }
    return q;
  }, [params.toString(), type]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = useOpportunitySearch(query);
  const rows = useMemo(() => search.data?.pages.flat() ?? [], [search.data]);
  const total = rows[0]?.total ?? 0;
  const prefetch = usePrefetchOpportunity();
  const setState = useSetMatchState();
  const saveSearch = useSaveSearch();
  const { data: fx } = useRates();

  const listRef = useRef(null);
  const virtualizer = useWindowVirtualizer({ count: view === 'list' ? rows.length : 0, estimateSize: () => 84, overscan: 8, scrollMargin: listRef.current?.offsetTop ?? 0 });

  const matchAction = (row) => ({
    onBookmark: () => setState.mutate({ matchId: row.match_id, state: row.match_state === 'saved' ? 'seen' : 'saved' }),
    onDismiss: () => setDismissing(row),
  });

  const card = (r) => <OpportunityCard key={r.id} o={r} score={r.score} reasons={r.reasons} matchState={r.match_state} onPrefetch={prefetch} rates={fx?.rates} currency={user?.currency} variant={view} {...(r.match_id ? matchAction(r) : {})} />;

  return (
    <div>
      <form className="filterbar" role="search" aria-label={isJob ? 'Search jobs' : 'Search scholarships'} onSubmit={(e) => e.preventDefault()}>
        <div className="seg">
          <label htmlFor="kw">{t('find.keyword')}</label>
          <input id="kw" data-search defaultValue={get('q')} placeholder={isJob ? 'Title, skill or company' : 'Programme, field or university'} onKeyDown={(e) => e.key === 'Enter' && set({ q: e.currentTarget.value })} onBlur={(e) => e.currentTarget.value !== get('q') && set({ q: e.currentTarget.value })} />
        </div>
        {isJob ? (
          <>
            <div className="seg">
              <label htmlFor="tz">{t('find.timezone')}</label>
              <select id="tz" value={get('tz')} onChange={(e) => set({ tz: e.target.value })}>
                <option value="">Any time zone</option>
                {Array.from({ length: 27 }, (_, i) => i - 12).map((h) => <option key={h} value={`UTC${h >= 0 ? '+' : '-'}${Math.abs(h)}`}>UTC{h >= 0 ? '+' : '−'}{Math.abs(h)}</option>)}
              </select>
            </div>
            <div className="seg">
              <label htmlFor="lvl">{t('find.experience')}</label>
              <select id="lvl" value={list(get('level'))[0] ?? ''} onChange={(e) => set({ level: e.target.value })}>
                <option value="">Any level</option>
                {['intern', 'junior', 'mid', 'senior', 'lead', 'executive'].map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
              </select>
            </div>
            <div className="seg">
              <label htmlFor="per">{t('find.payPeriod')}</label>
              <select id="per" value={get('period')} onChange={(e) => set({ period: e.target.value })}>
                <option value="">Any</option><option value="hour">Per hour</option><option value="month">Per month</option><option value="year">Per year</option>
              </select>
            </div>
            <div className="seg">
              <span className="label" style={{ fontSize: 11, color: 'rgba(255,255,255,.6)' }}>{t('find.salary')}</span>
              <SalaryRange value={salary} max={SALARY_MAX} currency="USD" onChange={([a, b]) => set({ smin: a || '', smax: b >= SALARY_MAX ? '' : b })} />
            </div>
          </>
        ) : (
          <>
            <div className="seg">
              <label htmlFor="deg">{t('find.degree')}</label>
              <select id="deg" value={list(get('degree'))[0] ?? ''} onChange={(e) => set({ degree: e.target.value })}>
                <option value="">Any level</option>
                {['bachelors', 'masters', 'phd', 'postdoc'].map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
              </select>
            </div>
            <div className="seg">
              <label htmlFor="ctry">{t('find.hostCountry')}</label>
              <input id="ctry" maxLength={2} placeholder="e.g. GB" defaultValue={get('country')} onBlur={(e) => set({ country: e.target.value.toUpperCase() })} />
            </div>
            <div className="seg">
              <label htmlFor="fund">{t('find.funding')}</label>
              <select id="fund" value={get('funding')} onChange={(e) => set({ funding: e.target.value })}>
                <option value="">Any</option><option value="full">Fully funded</option><option value="partial">Partially funded</option>
              </select>
            </div>
            <div className="seg">
              <label htmlFor="before">{t('find.deadline')}</label>
              <input id="before" type="date" value={get('before')} onChange={(e) => set({ before: e.target.value })} />
            </div>
          </>
        )}
      </form>

      <div className="find-layout">
        <aside className="filters" aria-label="Filters">
          {isJob ? (
            <>
              <CheckGroup title="Employment type" name="emp" options={Object.entries(EMPLOYMENT_LABEL)} selected={list(get('emp'))} onChange={(v) => set({ emp: v })} />
              <CheckGroup title="Remote type" name="remote" options={Object.entries(REMOTE_LABEL).filter(([k]) => k !== 'onsite')} selected={list(get('remote'))} onChange={(v) => set({ remote: v })} />
              <CheckGroup title="Category" name="cat" open={false} options={Object.entries(CATEGORY_LABEL).filter(([k]) => k !== 'scholarships')} selected={list(get('cat'))} onChange={(v) => set({ cat: v })} />
              <details open>
                <summary>Posted within</summary>
                <div className="stack-sm">
                  {[['', 'Any time'], ['1', '24 hours'], ['7', '7 days'], ['30', '30 days']].map(([v, l]) => (
                    <label key={v} className="checkbox"><input type="radio" name="posted" checked={get('posted') === v} onChange={() => set({ posted: v })} /> {l}</label>
                  ))}
                </div>
              </details>
            </>
          ) : (
            <CheckGroup title="Degree level" name="degree" options={['bachelors', 'masters', 'phd', 'postdoc'].map((l) => [l, LEVEL_LABEL[l]])} selected={list(get('degree'))} onChange={(v) => set({ degree: v })} />
          )}
          <details open>
            <summary>Match score</summary>
            <div className="stack-sm">
              {[['', 'Any'], ['50', '50+ (possible)'], ['70', '70+ (matches)'], ['85', '85+']].map(([v, l]) => (
                <label key={v} className="checkbox"><input type="radio" name="minscore" checked={get('min_score') === v} onChange={() => set({ min_score: v })} /> {l}</label>
              ))}
            </div>
          </details>
          <div className="promo">
            <strong>{t('find.completeProfile')}</strong>
            <span className="small" style={{ opacity: 0.8 }}>Skills, experience and preferences drive your scores.</span>
            <Link className="btn btn-sm" to="/app/profile">Update profile</Link>
          </div>
        </aside>

        <section aria-labelledby="results-h">
          <div className="spread" style={{ marginBottom: 16 }}>
            <div className="row">
              <h1 id="results-h" className="card-title">{isJob ? t('find.recommendedJobs') : t('find.recommendedScholarships')}</h1>
              <span className="badge-count" aria-label={`${total} results`}>{total}</span>
            </div>
            <div className="row">
              <label className="sr-only" htmlFor="sort">{t('find.sort')}</label>
              <select id="sort" className="select" style={{ width: 'auto', borderRadius: 999 }} value={get('sort') || 'score'} onChange={(e) => set({ sort: e.target.value })}>
                <option value="score">Best match</option><option value="deadline">Deadline soonest</option><option value="newest">Newest</option>{isJob && <option value="salary">Highest pay</option>}
              </select>
              <button className="btn icon-btn" aria-pressed={view === 'grid'} aria-label={t('find.grid')} onClick={() => set({ view: '' })}><LayoutGrid size={18} /></button>
              <button className="btn icon-btn" aria-pressed={view === 'list'} aria-label={t('find.list')} onClick={() => set({ view: 'list' })}><List size={18} /></button>
              <button className="btn btn-sm" onClick={() => saveSearch.mutate({ name: get('q') || (isJob ? 'Job search' : 'Scholarship search'), type, query, alert: 'daily' })}><BellPlus size={16} aria-hidden="true" /> Save search</button>
            </div>
          </div>

          {search.isError && <ErrorState error={search.error} onRetry={search.refetch} />}
          {search.isLoading && <div className="grid-3"><CardSkeleton count={6} /></div>}
          {!search.isLoading && !rows.length && !search.isError && (
            <EmptyState icon={SearchX} title="No results" action={<button className="btn" onClick={() => set({ q: '', emp: '', remote: '', level: '', cat: '', period: '', tz: '', smin: '', smax: '', posted: '', degree: '', country: '', funding: '', before: '', min_score: '' })}>Clear all filters</button>}>
              {t('find.noResults')}
            </EmptyState>
          )}

          {view === 'grid' ? (
            <div className="grid-3">{rows.map(card)}</div>
          ) : (
            <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((v) => (
                <div key={v.key} data-index={v.index} ref={virtualizer.measureElement} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)`, paddingBottom: 8 }}>
                  {card(rows[v.index])}
                </div>
              ))}
            </div>
          )}
          {search.hasNextPage && (
            <div className="row" style={{ justifyContent: 'center', marginTop: 24 }}>
              <button className="btn" onClick={() => search.fetchNextPage()} disabled={search.isFetchingNextPage}>{search.isFetchingNextPage ? 'Loading…' : t('find.loadMore')}</button>
            </div>
          )}
        </section>
      </div>
      <DismissDialog target={dismissing} onClose={() => setDismissing(null)} onConfirm={(reason) => {
        setState.mutate({ matchId: dismissing.match_id, opportunity: dismissing, state: 'dismissed', reason });
        setDismissing(null);
      }} />
    </div>
  );
}
