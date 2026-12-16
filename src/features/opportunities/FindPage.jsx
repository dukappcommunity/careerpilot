import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { BellPlus, Check, LayoutGrid, List, Search, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { PAGE_SIZE, useOpportunityPage, usePrefetchOpportunity, useRates } from '@/hooks/useOpportunities';
import { lastPage, pageNumbers } from '@/lib/pagination';
import { useSetMatchState } from '@/hooks/useMatches';
import { useSaveSearch } from '@/hooks/useDashboard';
import { OpportunityCard } from '@/components/OpportunityCard';
import { CardSkeleton, EmptyState, ErrorState } from '@/components/ui';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, REMOTE_LABEL, WORK_LABEL } from '@/lib/format';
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
    // Any change other than the page itself starts again at page 1.
    if (!('page' in patch)) next.delete('page');
    for (const [k, v] of Object.entries(patch)) {
      const val = Array.isArray(v) ? v.join(',') : v;
      if (val === '' || val == null) next.delete(k);
      else next.set(k, String(val));
    }
    setParams(next, { replace: true });
  };
  return { params, get, set };
}

/** Multi-select chips for one filter. */
function Chips({ options, selected, onChange, single = false }) {
  return (
    <div className="choice-chips">
      {options.map(([value, label]) => {
        const on = single ? selected === value : selected.includes(value);
        return (
          <button key={value || 'any'} type="button" className="choice-chip" aria-pressed={on}
            onClick={() => onChange(single ? value : on ? selected.filter((x) => x !== value) : [...selected, value])}>
            {on && value !== '' && <Check size={14} strokeWidth={3} aria-hidden="true" />}{label}
          </button>
        );
      })}
    </div>
  );
}

function FilterRow({ label, children }) {
  return <div className="find-filter"><span className="find-filter__label">{label}</span><div style={{ minWidth: 0 }}>{children}</div></div>;
}

const LEVELS = ['intern', 'junior', 'mid', 'senior', 'lead', 'executive'];
const POSTED = [['', 'Any time'], ['1', '24 hours'], ['7', '7 days'], ['30', '30 days']];
const SCORES = [['', 'Any'], ['50', '50+'], ['70', '70+'], ['85', '85+']];
const DEGREES = ['bachelors', 'masters', 'phd', 'postdoc'];
const FILTER_KEYS = ['work', 'emp', 'remote', 'level', 'cat', 'period', 'tz', 'smin', 'smax', 'posted', 'degree', 'country', 'funding', 'before', 'min_score'];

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
      if (list(get('work')).length) q.work = list(get('work'));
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

  const page = Math.max(1, Number.parseInt(get('page') || '1', 10) || 1);
  const search = useOpportunityPage(query, page);
  const rows = useMemo(() => search.data ?? [], [search.data]);
  const total = Number(rows[0]?.total ?? 0);
  const last = lastPage(total, PAGE_SIZE);
  const goTo = (n) => {
    set({ page: n > 1 ? n : '' });
    document.getElementById('results-h')?.scrollIntoView({ block: 'start' });
  };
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

  const [showFilters, setShowFilters] = useState(false);
  const fmtK = (v) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 0 }).format(v);
  // Active filters as removable chips: [key(s) to clear, label].
  const active = [
    ...list(get('work')).map((v) => [{ work: list(get('work')).filter((x) => x !== v) }, WORK_LABEL[v]]),
    ...list(get('level')).map((v) => [{ level: list(get('level')).filter((x) => x !== v) }, v[0].toUpperCase() + v.slice(1)]),
    ...list(get('emp')).map((v) => [{ emp: list(get('emp')).filter((x) => x !== v) }, EMPLOYMENT_LABEL[v]]),
    ...list(get('remote')).map((v) => [{ remote: list(get('remote')).filter((x) => x !== v) }, REMOTE_LABEL[v]]),
    ...list(get('cat')).map((v) => [{ cat: list(get('cat')).filter((x) => x !== v) }, CATEGORY_LABEL[v]]),
    ...list(get('degree')).map((v) => [{ degree: list(get('degree')).filter((x) => x !== v) }, LEVEL_LABEL[v]]),
    ...(get('tz') ? [[{ tz: '' }, get('tz')]] : []),
    ...(get('period') ? [[{ period: '' }, `Paid per ${get('period')}`]] : []),
    ...(get('smin') || get('smax') ? [[{ smin: '', smax: '' }, `${fmtK(salary[0])}–${fmtK(salary[1])}${salary[1] >= SALARY_MAX ? '+' : ''} USD`]] : []),
    ...(get('posted') ? [[{ posted: '' }, `Posted in ${POSTED.find(([v]) => v === get('posted'))?.[1] ?? get('posted')}`]] : []),
    ...(get('country') ? [[{ country: '' }, `In ${get('country')}`]] : []),
    ...(get('funding') ? [[{ funding: '' }, get('funding') === 'full' ? 'Fully funded' : 'Partially funded']] : []),
    ...(get('before') ? [[{ before: '' }, `Deadline before ${get('before')}`]] : []),
    ...(get('min_score') ? [[{ min_score: '' }, `Score ${get('min_score')}+`]] : []),
  ];
  const clearAll = () => set(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));

  return (
    <div className="find">
      <header className="find-head">
        <div>
          <h1 id="results-h" className="page-title">{isJob ? t('find.recommendedJobs') : t('find.recommendedScholarships')}</h1>
          <p className="muted">{search.isLoading ? 'Finding the best fits…' : `${total} ${total === 1 ? 'result' : 'results'}, ranked by how well each one fits your profile.`}</p>
        </div>
      </header>

      <form className="find-search" role="search" aria-label={isJob ? 'Search jobs' : 'Search scholarships'} onSubmit={(e) => { e.preventDefault(); set({ q: new FormData(e.currentTarget).get('q') }); }}>
        <label className="find-search__field">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">{t('find.keyword')}</span>
          <input id="kw" name="q" type="search" data-search defaultValue={get('q')} placeholder={isJob ? 'Search by title, skill or company' : 'Search by programme, field or university'} onBlur={(e) => e.currentTarget.value !== get('q') && set({ q: e.currentTarget.value })} />
        </label>
        <button type="button" className="btn find-search__filters" aria-expanded={showFilters} aria-controls="find-filters" onClick={() => setShowFilters((v) => !v)}>
          <SlidersHorizontal size={16} aria-hidden="true" /> Filters{active.length > 0 && <span className="app-count">{active.length}</span>}
        </button>
        <button className="btn btn-primary">Search</button>
      </form>

      {isJob && (
        <div className="choice-chips find-work" role="group" aria-label="Work arrangement">
          <button type="button" className="choice-chip" aria-pressed={!list(get('work')).length} onClick={() => set({ work: '' })}>All jobs</button>
          {Object.entries(WORK_LABEL).map(([k, label]) => (
            <button key={k} type="button" className="choice-chip" aria-pressed={list(get('work')).includes(k)} onClick={() => set({ work: list(get('work')).length === 1 && list(get('work'))[0] === k ? '' : [k] })}>{label}</button>
          ))}
        </div>
      )}

      <div id="find-filters" className="pf-card find-panel" hidden={!showFilters}>
        {isJob ? (
          <>
            <FilterRow label="Work arrangement"><Chips options={Object.entries(WORK_LABEL)} selected={list(get('work'))} onChange={(v) => set({ work: v })} /></FilterRow>
            <FilterRow label="Experience"><Chips options={LEVELS.map((l) => [l, l[0].toUpperCase() + l.slice(1)])} selected={list(get('level'))} onChange={(v) => set({ level: v })} /></FilterRow>
            <FilterRow label="Employment"><Chips options={Object.entries(EMPLOYMENT_LABEL)} selected={list(get('emp'))} onChange={(v) => set({ emp: v })} /></FilterRow>
            <FilterRow label="Remote"><Chips options={Object.entries(REMOTE_LABEL).filter(([k]) => k !== 'onsite')} selected={list(get('remote'))} onChange={(v) => set({ remote: v })} /></FilterRow>
            <FilterRow label="Field"><Chips options={Object.entries(CATEGORY_LABEL).filter(([k]) => k !== 'scholarships')} selected={list(get('cat'))} onChange={(v) => set({ cat: v })} /></FilterRow>
            <FilterRow label="Pay">
              <div className="find-pay">
                <label className="sr-only" htmlFor="per">{t('find.payPeriod')}</label>
                <select id="per" className="select" value={get('period')} onChange={(e) => set({ period: e.target.value })}>
                  <option value="">Any period</option><option value="hour">Per hour</option><option value="month">Per month</option><option value="year">Per year</option>
                </select>
                <div style={{ flex: 1, minWidth: 200 }}><SalaryRange value={salary} max={SALARY_MAX} currency="USD" onChange={([a, b]) => set({ smin: a || '', smax: b >= SALARY_MAX ? '' : b })} /></div>
              </div>
            </FilterRow>
            <FilterRow label={t('find.timezone')}>
              <select id="tz" className="select" style={{ maxWidth: 220 }} value={get('tz')} onChange={(e) => set({ tz: e.target.value })}>
                <option value="">Any time zone</option>
                {Array.from({ length: 27 }, (_, i) => i - 12).map((h) => <option key={h} value={`UTC${h >= 0 ? '+' : '-'}${Math.abs(h)}`}>UTC{h >= 0 ? '+' : '−'}{Math.abs(h)}</option>)}
              </select>
            </FilterRow>
            <FilterRow label="Posted"><Chips single options={POSTED} selected={get('posted')} onChange={(v) => set({ posted: v })} /></FilterRow>
          </>
        ) : (
          <>
            <FilterRow label={t('find.degree')}><Chips options={DEGREES.map((l) => [l, LEVEL_LABEL[l]])} selected={list(get('degree'))} onChange={(v) => set({ degree: v })} /></FilterRow>
            <FilterRow label={t('find.funding')}><Chips single options={[['', 'Any'], ['full', 'Fully funded'], ['partial', 'Partially funded']]} selected={get('funding')} onChange={(v) => set({ funding: v })} /></FilterRow>
            <FilterRow label={t('find.hostCountry')}><input id="ctry" className="input" style={{ maxWidth: 120 }} maxLength={2} placeholder="e.g. GB" defaultValue={get('country')} onBlur={(e) => set({ country: e.target.value.toUpperCase() })} /></FilterRow>
            <FilterRow label={t('find.deadline')}><input id="before" className="input" style={{ maxWidth: 200 }} type="date" value={get('before')} onChange={(e) => set({ before: e.target.value })} /></FilterRow>
          </>
        )}
        <FilterRow label="Match score"><Chips single options={SCORES} selected={get('min_score')} onChange={(v) => set({ min_score: v })} /></FilterRow>
        <div className="find-panel__foot">
          <button type="button" className="btn btn-ghost btn-sm" onClick={clearAll} disabled={!active.length}>Clear all</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowFilters(false)}>Show {total} results</button>
        </div>
      </div>

      {active.length > 0 && (
        <div className="find-active" aria-label="Active filters">
          {active.map(([patch, label]) => (
            <button key={label} type="button" className="find-active__chip" onClick={() => set(patch)}>{label} <X size={13} aria-hidden="true" /><span className="sr-only"> (remove filter)</span></button>
          ))}
          <button type="button" className="link small" onClick={clearAll}>Clear all</button>
        </div>
      )}

      <div>
        <section aria-label="Results" className="stack">
          <div className="find-tools">
            <label className="sr-only" htmlFor="sort">{t('find.sort')}</label>
            <select id="sort" className="select find-sort" value={get('sort') || 'score'} onChange={(e) => set({ sort: e.target.value })}>
              <option value="score">Sort: best match</option><option value="deadline">Sort: deadline soonest</option><option value="newest">Sort: newest</option>{isJob && <option value="salary">Sort: highest pay</option>}
            </select>
            <div className="segmented" role="group" aria-label="Layout">
              <button type="button" aria-pressed={view === 'grid'} aria-label={t('find.grid')} onClick={() => set({ view: '' })}><LayoutGrid size={16} aria-hidden="true" /> <span className="hide-sm">{t('find.grid')}</span></button>
              <button type="button" aria-pressed={view === 'list'} aria-label={t('find.list')} onClick={() => set({ view: 'list' })}><List size={16} aria-hidden="true" /> <span className="hide-sm">{t('find.list')}</span></button>
            </div>
            <button type="button" className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={() => saveSearch.mutate({ name: get('q') || (isJob ? 'Job search' : 'Scholarship search'), type, query, alert: 'daily' })}><BellPlus size={16} aria-hidden="true" /> Save search &amp; get alerts</button>
          </div>

          {search.isError && <ErrorState error={search.error} onRetry={search.refetch} />}
          {search.isLoading && <div className="grid-2"><CardSkeleton count={4} /></div>}
          {!search.isLoading && !rows.length && !search.isError && (
            <EmptyState icon={SearchX} title="No results" action={<button className="btn" onClick={() => { const f = document.getElementById('kw'); if (f) f.value = ''; set({ q: '', ...Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])) }); }}>Clear search and filters</button>}>
              {t('find.noResults')}
            </EmptyState>
          )}

          {view === 'grid' ? (
            <div className="grid-2">{rows.map(card)}</div>
          ) : (
            <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
              {virtualizer.getVirtualItems().map((v) => (
                <div key={v.key} data-index={v.index} ref={virtualizer.measureElement} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)`, paddingBottom: 8 }}>
                  {card(rows[v.index])}
                </div>
              ))}
            </div>
          )}
          {last > 1 && (
            <nav aria-label="Pages" className="pager">
              <button type="button" className="pager__step" disabled={page <= 1} onClick={() => goTo(page - 1)}>← Previous</button>
              <ol className="pager__nums">
                {pageNumbers(page, last).map((n, i) => (n === '…'
                  ? <li key={`gap-${i}`} className="pager__gap" aria-hidden="true">…</li>
                  : <li key={n}><button type="button" className="pager__num" aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`} onClick={() => n !== page && goTo(n)}>{n}</button></li>))}
              </ol>
              <button type="button" className="pager__step" disabled={page >= last} onClick={() => goTo(page + 1)}>Next →</button>
            </nav>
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
