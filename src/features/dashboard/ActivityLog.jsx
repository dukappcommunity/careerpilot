// Every automated action with its approval record: who, when, what was sent, to where. Exportable.
import { useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Download, History } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useAuditLog } from '@/hooks/useDashboard';
import { EmptyState, LineSkeleton } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';

const LABEL = {
  'application.submitted.email': 'Application email sent', 'application.submitted.api': 'Application submitted via API', 'application.approved': 'You approved an application',
  'application.failed.email': 'Sending failed', 'application.failed.api': 'Submission failed', 'application.started': 'Application started', 'application.rejected_by_user': 'You chose not to send',
  'application.confirmed_manual_send': 'You confirmed you sent it', 'email.connected': 'Mailbox connected', 'email.disconnected': 'Mailbox disconnected', 'resume.parsed': 'Resume read by AI',
  'draft.created': 'Draft created', 'account.exported': 'Data exported', 'auth.two_step_verified': 'Signed in (email code)', 'automation.paused': 'Automation paused', 'automation.resumed': 'Automation resumed',
  'support.access_granted': 'You gave support access to your documents', 'support.access_revoked': 'You revoked support access', 'support.documents_viewed': 'Support viewed your documents (with your access)',
};

function detail(e) {
  const d = e.details ?? {};
  const parts = [];
  if (d.approved_by) parts.push(`approved by ${d.approved_by === 'user' ? 'you' : 'standing rule'}${d.approved_at ? ` at ${new Date(d.approved_at).toLocaleString()}` : ''}`);
  if (d.destination) parts.push(`to ${d.destination}`);
  if (d.fields) parts.push(`fields: ${d.fields.join(', ')}`);
  if (d.files?.length) parts.push(`${d.files.length} file(s)`);
  if (d.confirmation) parts.push(String(d.confirmation));
  if (d.payload_hash) parts.push(`content hash ${d.payload_hash.slice(0, 12)}…`);
  if (d.error) parts.push(`error: ${d.error}`);
  if (d.kind && !d.error) parts.push(d.kind);
  return parts.join(' · ');
}

export default function ActivityLog() {
  const { user } = useAuth();
  const q = useAuditLog();
  const rows = useMemo(() => q.data?.pages.flat() ?? [], [q.data]);
  const parent = useRef(null);
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 64, overscan: 12 });

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'careerpilot-activity-log.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <div className="spread"><h1 className="page-title">Activity log</h1><button className="btn btn-sm" onClick={exportJson} disabled={!rows.length}><Download size={16} /> Export</button></div>
      <p className="muted small">Append-only record of what CareerPilot did for you and every approval.</p>
      {q.isLoading && <LineSkeleton lines={8} />}
      {!q.isLoading && !rows.length && <EmptyState icon={History} title="Nothing yet">Actions such as approvals, sent applications and mailbox connections appear here.</EmptyState>}
      <div ref={parent} style={{ height: '70vh', overflow: 'auto' }}>
        <ol className="list-plain" style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((item) => {
            const e = rows[item.index];
            return (
              <li key={e.id} data-index={item.index} ref={v.measureElement} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${item.start}px)`, padding: '10px 4px', borderBottom: '1px solid var(--line)' }}>
                <div className="spread"><strong>{LABEL[e.action] ?? e.action}</strong><span className="small muted">{fmtDateTime(e.created_at, user?.time_zone)} · {e.actor}</span></div>
                {detail(e) && <div className="small muted" style={{ overflowWrap: 'anywhere' }}>{detail(e)}</div>}
              </li>
            );
          })}
        </ol>
        {q.hasNextPage && <button className="btn btn-sm" onClick={() => q.fetchNextPage()}>Load older</button>}
      </div>
    </div>
  );
}
