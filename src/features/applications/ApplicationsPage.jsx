import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AlertCircle, CalendarClock, Download, KanbanSquare, Rows3, Search, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useApplications, useSetApplicationStatus } from '@/hooks/useApplications';
import { EmptyState, ErrorState, LineSkeleton } from '@/components/ui';
import { STATUS_LABEL, fmtDate } from '@/lib/format';

// Board columns: [title, statuses, tone].
const COLUMNS = [
  ['Saved', ['discovered', 'saved'], 'slate'],
  ['Needs information', ['needs_information'], 'peach'],
  ['Ready for review', ['ready_for_review', 'approved'], 'sky'],
  ['Action needed', ['send_manually', 'needs_check'], 'pink'],
  ['Submitted', ['submitted', 'acknowledged'], 'mint'],
  ['Interview / Shortlisted', ['interview'], 'lavender'],
  ['Offer / Awarded', ['offer'], 'mint'],
  ['Closed', ['rejected', 'withdrawn', 'expired'], 'slate'],
];
const TONE = Object.fromEntries(COLUMNS.flatMap(([, st, tone]) => st.map((x) => [x, tone])));
// Stage filters shown as chips: [key, label, statuses].
const STAGES = [
  ['', 'All', null],
  ['needs_you', 'Needs you', ['needs_information', 'ready_for_review', 'approved', 'send_manually', 'needs_check']],
  ['submitted', 'Submitted', ['submitted', 'acknowledged']],
  ['interview', 'Interviews', ['interview']],
  ['offer', 'Offers', ['offer']],
  ['closed', 'Closed', ['rejected', 'withdrawn', 'expired']],
];
const DAY = 86400000;
// Statuses a user may set by hand (the database refuses the ones reserved for the approval gate).
const MANUAL_TARGETS = ['saved', 'acknowledged', 'interview', 'offer', 'rejected', 'withdrawn'];

function toCsv(rows, tz) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Title', 'Organisation', 'Type', 'Status', 'Route', 'Deadline', 'Submitted', 'Confirmation'];
  const body = rows.map((a) => [a.opportunity?.title, a.opportunity?.organization, a.opportunity?.type, STATUS_LABEL[a.status], a.route, fmtDate(a.opportunity?.deadline, tz), fmtDate(a.submitted_at, tz), a.confirmation].map(esc).join(','));
  return [head.map(esc).join(','), ...body].join('\n');
}

function Table({ rows, tz }) {
  const parent = useRef(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 56, overscan: 10 });
  return (
    <div ref={parent} className="app-table" role="table" aria-rowcount={rows.length + 1}>
      <div role="row" className="spread" style={{ position: 'sticky', top: 0, background: 'var(--surface)', padding: '10px 16px', borderBottom: '1px solid var(--line)', zIndex: 1, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr' }}>
        {['Listing', 'Status', 'Route', 'Deadline', 'Submitted'].map((h) => <span role="columnheader" key={h} className="small muted">{h}</span>)}
      </div>
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => {
          const a = rows[item.index];
          return (
            <div role="row" key={a.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: item.size, transform: `translateY(${item.start}px)`, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', alignItems: 'center', padding: '0 16px', borderBottom: '1px solid var(--line)' }}>
              <span role="cell" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Link className="link" to={`/app/applications/${a.id}`}>{a.opportunity?.title}</Link> <span className="muted small">· {a.opportunity?.organization}</span></span>
              <span role="cell"><span className="app-status" style={{ background: `var(--${TONE[a.status] ?? 'slate'})` }}>{STATUS_LABEL[a.status]}</span></span>
              <span role="cell" className="small" style={{ textTransform: 'capitalize' }}>{a.route ?? '–'}</span>
              <span role="cell" className="small">{fmtDate(a.opportunity?.deadline, tz) ?? '–'}</span>
              <span role="cell" className="small">{fmtDate(a.submitted_at, tz) ?? '–'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Deadline({ date, tz }) {
  if (!date) return <span className="app-chip">No deadline</span>;
  const days = Math.ceil((new Date(date) - Date.now()) / DAY);
  const tone = days < 0 ? 'past' : days <= 3 ? 'urgent' : days <= 7 ? 'soon' : '';
  return <span className={`app-chip app-chip--${tone}`}><CalendarClock size={12} aria-hidden="true" /> {days < 0 ? 'Closed' : days === 0 ? 'Due today' : days <= 7 ? `${days} day${days === 1 ? '' : 's'} left` : `Due ${fmtDate(date, tz, 'd MMM')}`}</span>;
}

function AppCard({ a, tz, onMove }) {
  return (
    <article className={`app-card cat-${a.opportunity?.category}`}>
      <Link to={`/app/applications/${a.id}`} className="app-card__title">{a.opportunity?.title ?? 'Listing removed'}</Link>
      <span className="app-card__org">{a.opportunity?.organization}{a.opportunity?.deleted ? ' · no longer listed' : ''}</span>
      <div className="app-card__meta">
        <Deadline date={a.opportunity?.deadline} tz={tz} />
        {a.route && <span className="app-chip" style={{ textTransform: 'capitalize' }}>{a.route}</span>}
      </div>
      {a.status === 'needs_information' && a.missing_items?.length > 0 && (
        <p className="app-card__missing"><AlertCircle size={13} aria-hidden="true" /> Missing: {a.missing_items.map((m) => m.label).join(', ')}</p>
      )}
      <label className="sr-only" htmlFor={`st-${a.id}`}>Move {a.opportunity?.title} to</label>
      <select id={`st-${a.id}`} className="app-move" value="" onChange={(e) => e.target.value && onMove(e.target.value)}>
        <option value="">Move to…</option>
        {MANUAL_TARGETS.filter((st) => st !== a.status).map((st) => <option key={st} value={st}>{STATUS_LABEL[st]}</option>)}
      </select>
    </article>
  );
}

export default function ApplicationsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') ?? 'board';
  const statusFilter = params.get('status');
  const stage = params.get('stage') ?? '';
  const [q, setQ] = useState('');
  const { data, isLoading, error, refetch } = useApplications();
  const setStatus = useSetApplicationStatus();
  const stageStatuses = STAGES.find(([k]) => k === stage)?.[2];
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data ?? [])
      .filter((a) => !statusFilter || a.status === statusFilter)
      .filter((a) => !stageStatuses || stageStatuses.includes(a.status))
      .filter((a) => !needle || `${a.opportunity?.title} ${a.opportunity?.organization}`.toLowerCase().includes(needle));
  }, [data, statusFilter, stageStatuses, q]);
  const counts = useMemo(() => Object.fromEntries(STAGES.map(([k, , st]) => [k, (data ?? []).filter((a) => !st || st.includes(a.status)).length])), [data]);
  const setParam = (patch) => {
    const next = Object.fromEntries([...params.entries(), ...Object.entries(patch)].filter(([, v]) => v));
    setParams(next, { replace: true });
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, user?.time_zone)], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'careerpilot-applications.csv' });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const columns = COLUMNS.filter(([, st]) => !stageStatuses || st.some((x) => stageStatuses.includes(x)));

  return (
    <div className="stack">
      <header className="spread" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1 className="page-title">Applications</h1>
          <p className="muted">{data ? `${data.length} in total · ${counts.needs_you ?? 0} need you` : 'Everything you have saved, prepared and sent.'}</p>
        </div>
        <div className="row">
          <div className="segmented" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'board'} onClick={() => setParam({ view: '' })}><KanbanSquare size={16} aria-hidden="true" /> Board</button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setParam({ view: 'table' })}><Rows3 size={16} aria-hidden="true" /> List</button>
          </div>
          <button className="btn btn-sm" onClick={exportCsv} disabled={!rows.length}><Download size={16} aria-hidden="true" /> Export CSV</button>
        </div>
      </header>

      {!!data?.length && (
        <div className="app-toolbar">
          <div className="pill-row" role="toolbar" aria-label="Filter by stage">
            {STAGES.map(([k, label]) => (
              <button key={k || 'all'} type="button" className="choice-chip" aria-pressed={stage === k && !statusFilter} onClick={() => setParam({ stage: k, status: '' })}>
                {label} <span className="app-count">{counts[k]}</span>
              </button>
            ))}
            {statusFilter && <button type="button" className="choice-chip" aria-pressed="true" onClick={() => setParam({ status: '' })}>{STATUS_LABEL[statusFilter]} <X size={14} aria-label="Clear status filter" /></button>}
          </div>
          <label className="app-search">
            <Search size={16} aria-hidden="true" />
            <span className="sr-only">Search applications</span>
            <input type="search" placeholder="Search title or organisation" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
      )}

      {error && <ErrorState error={error} onRetry={refetch} />}
      {isLoading && <LineSkeleton lines={6} />}
      {data && !data.length && (
        <EmptyState icon={KanbanSquare} title="No applications yet" action={<Link className="btn btn-primary" to="/app/jobs">Find opportunities</Link>}>
          Open a match and start an application. We prepare it; you approve anything before it is sent.
        </EmptyState>
      )}
      {!!data?.length && !rows.length && <p className="link-empty">Nothing matches these filters.</p>}
      {!!rows.length && view === 'table' && <Table rows={rows} tz={user?.time_zone} />}
      {!!rows.length && view === 'board' && (
        <div className="board">
          {columns.map(([title, statuses, tone]) => {
            const items = rows.filter((a) => statuses.includes(a.status));
            return (
              <section key={title} className="board__col" aria-label={title} data-empty={!items.length}>
                <h2><span className="row" style={{ gap: 8 }}><span className="board__dot" style={{ background: `var(--${tone})` }} aria-hidden="true" />{title}</span><span className="app-count">{items.length}</span></h2>
                {items.map((a) => <AppCard key={a.id} a={a} tz={user?.time_zone} onMove={(st) => setStatus.mutate({ id: a.id, status: st })} />)}
                {!items.length && <p className="board__empty">Nothing here</p>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
