import { useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, KanbanSquare, Table2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useApplications, useSetApplicationStatus } from '@/hooks/useApplications';
import { EmptyState, ErrorState, LineSkeleton } from '@/components/ui';
import { STATUS_LABEL, fmtDate } from '@/lib/format';

const COLUMNS = [
  ['Saved', ['discovered', 'saved']],
  ['Needs information', ['needs_information']],
  ['Ready for review', ['ready_for_review', 'approved']],
  ['Action needed', ['send_manually', 'needs_check']],
  ['Submitted', ['submitted', 'acknowledged']],
  ['Interview / Shortlisted', ['interview']],
  ['Offer / Awarded', ['offer']],
  ['Closed', ['rejected', 'withdrawn', 'expired']],
];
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
    <div ref={parent} style={{ height: '70vh', overflow: 'auto', border: '1px solid var(--line)', borderRadius: 'var(--r-card)', background: 'var(--surface)' }} role="table" aria-rowcount={rows.length + 1}>
      <div role="row" className="spread" style={{ position: 'sticky', top: 0, background: 'var(--surface)', padding: '10px 16px', borderBottom: '1px solid var(--line)', zIndex: 1, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr' }}>
        {['Listing', 'Status', 'Route', 'Deadline', 'Submitted'].map((h) => <span role="columnheader" key={h} className="small muted">{h}</span>)}
      </div>
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => {
          const a = rows[item.index];
          return (
            <div role="row" key={a.id} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: item.size, transform: `translateY(${item.start}px)`, display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', alignItems: 'center', padding: '0 16px', borderBottom: '1px solid var(--line)' }}>
              <span role="cell" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Link className="link" to={`/app/applications/${a.id}`}>{a.opportunity?.title}</Link> <span className="muted small">· {a.opportunity?.organization}</span></span>
              <span role="cell">{STATUS_LABEL[a.status]}</span>
              <span role="cell" className="small">{a.route}</span>
              <span role="cell" className="small">{fmtDate(a.opportunity?.deadline, tz) ?? '–'}</span>
              <span role="cell" className="small">{fmtDate(a.submitted_at, tz) ?? '–'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ApplicationsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') ?? 'board';
  const statusFilter = params.get('status');
  const { data, isLoading, error, refetch } = useApplications();
  const setStatus = useSetApplicationStatus();
  const rows = useMemo(() => (data ?? []).filter((a) => !statusFilter || a.status === statusFilter), [data, statusFilter]);

  const exportCsv = () => {
    const blob = new Blob([toCsv(rows, user?.time_zone)], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'careerpilot-applications.csv' });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <div className="spread">
        <h1 className="page-title">Applications</h1>
        <div className="row">
          {statusFilter && <button className="btn btn-sm" onClick={() => setParams(view === 'board' ? {} : { view })}>Status: {STATUS_LABEL[statusFilter]} ×</button>}
          <button className="btn icon-btn" aria-pressed={view === 'board'} aria-label="Board view" onClick={() => setParams({ ...(statusFilter ? { status: statusFilter } : {}) })}><KanbanSquare size={18} /></button>
          <button className="btn icon-btn" aria-pressed={view === 'table'} aria-label="Table view" onClick={() => setParams({ view: 'table', ...(statusFilter ? { status: statusFilter } : {}) })}><Table2 size={18} /></button>
          <button className="btn btn-sm" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> Export CSV</button>
        </div>
      </div>
      {error && <ErrorState error={error} onRetry={refetch} />}
      {isLoading && <LineSkeleton lines={6} />}
      {data && !data.length && (
        <EmptyState icon={KanbanSquare} title="No applications yet" action={<Link className="btn btn-primary" to="/app/jobs">Find opportunities</Link>}>
          Open a match and start an application. We prepare it; you approve anything before it is sent.
        </EmptyState>
      )}
      {!!rows.length && view === 'table' && <Table rows={rows} tz={user?.time_zone} />}
      {!!data?.length && view === 'board' && (
        <div className="board">
          {COLUMNS.map(([title, statuses]) => {
            const items = rows.filter((a) => statuses.includes(a.status));
            return (
              <section key={title} className="board__col" aria-label={title}>
                <h2>{title} <span className="muted">{items.length}</span></h2>
                {items.map((a) => (
                  <div key={a.id} className={`mini-card cat-${a.opportunity?.category}`}>
                    <Link to={`/app/applications/${a.id}`} style={{ fontWeight: 600, textDecoration: 'none' }}>{a.opportunity?.title}</Link>
                    <span className="small">{a.opportunity?.organization}</span>
                    <span className="small">{a.opportunity?.deadline ? `Due ${fmtDate(a.opportunity.deadline, user?.time_zone, 'd MMM')}` : 'No deadline'} · {STATUS_LABEL[a.status]}</span>
                    {a.status === 'needs_information' && a.missing_items?.length > 0 && <span className="small">Missing: {a.missing_items.map((m) => m.label).join(', ')}</span>}
                    <label className="sr-only" htmlFor={`st-${a.id}`}>Move to</label>
                    <select id={`st-${a.id}`} className="select" style={{ minHeight: 36, padding: '4px 10px', background: 'var(--surface)' }} value="" onChange={(e) => e.target.value && setStatus.mutate({ id: a.id, status: e.target.value })}>
                      <option value="">Move to…</option>
                      {MANUAL_TARGETS.filter((s) => s !== a.status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                    </select>
                  </div>
                ))}
                {!items.length && <p className="small muted" style={{ padding: 6 }}>Nothing here.</p>}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
