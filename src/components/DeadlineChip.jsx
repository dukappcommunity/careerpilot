import { deadlineLabel } from '@/lib/format';

export function DeadlineChip({ deadline }) {
  const d = deadlineLabel(deadline);
  return <span className="chip" data-tone={d.tone} style={d.tone === 'danger' ? { color: 'var(--danger)' } : undefined}>{d.text}</span>;
}
