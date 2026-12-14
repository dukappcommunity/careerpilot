// Ctrl/⌘ K: search matches, applications, documents and pages from anywhere.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog } from './ui';

const PAGES = [
  ['Home', '/app'], ['Find jobs', '/app/jobs'], ['Find scholarships', '/app/scholarships'], ['Applications', '/app/applications'], ['Calendar', '/app/calendar'],
  ['Profile', '/app/profile'], ['Answer bank', '/app/profile#answers'], ['Documents', '/app/profile#documents'], ['Preferences', '/app/settings/preferences'],
  ['Notifications', '/app/settings/notifications'], ['Email accounts', '/app/settings/email'], ['Automation rules', '/app/settings/automation'],
  ['Privacy & data', '/app/settings/privacy'], ['Security', '/app/settings/security'], ['Activity log', '/app/activity'],
];

export default function CommandPalette({ open, onClose }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const navigate = useNavigate();
  const qc = useQueryClient();

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
    }
  }, [open]);

  const items = useMemo(() => {
    const out = PAGES.map(([label, to]) => ({ label, to, kind: 'Page' }));
    for (const [, data] of qc.getQueriesData({ queryKey: ['matches'] })) for (const m of data ?? []) out.push({ label: `${m.opportunity.title} · ${m.opportunity.organization}`, to: `/app/opportunities/${m.opportunity.id}`, kind: `${m.score}%` });
    for (const [, data] of qc.getQueriesData({ queryKey: ['applications'] })) for (const a of data ?? []) a.opportunity && out.push({ label: `${a.opportunity.title} · ${a.opportunity.organization}`, to: `/app/applications/${a.id}`, kind: 'Application' });
    for (const [, data] of qc.getQueriesData({ queryKey: ['documents'] })) for (const d of data ?? []) out.push({ label: d.file_name, to: '/app/profile#documents', kind: 'Document' });
    const seen = new Set();
    const term = q.trim().toLowerCase();
    return out.filter((i) => (!term || i.label.toLowerCase().includes(term)) && !seen.has(i.label + i.to) && seen.add(i.label + i.to)).slice(0, 12);
  }, [q, qc, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i) => {
    onClose();
    navigate(i.to);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Go to…">
      <div className="palette stack-sm">
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <Search size={18} aria-hidden="true" />
          <input
            className="input"
            aria-label="Search pages, matches, applications and documents"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[sel] ? `pal-${sel}` : undefined}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, items.length - 1));
              if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, 0));
              if (e.key === 'Enter' && items[sel]) go(items[sel]);
            }}
          />
        </div>
        <ul id="palette-list" role="listbox" className="list-plain">
          {items.map((i, idx) => (
            <li key={i.label + i.to}>
              <button id={`pal-${idx}`} role="option" aria-selected={idx === sel} onClick={() => go(i)} onMouseEnter={() => setSel(idx)}>
                <span style={{ flex: 1 }}>{i.label}</span>
                <span className="muted small">{i.kind}</span>
              </button>
            </li>
          ))}
          {!items.length && <li className="muted" style={{ padding: 12 }}>No results. Try another word.</li>}
        </ul>
      </div>
    </Dialog>
  );
}
