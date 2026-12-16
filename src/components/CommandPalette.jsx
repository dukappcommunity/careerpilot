// Ctrl/⌘ K: search matches, applications, documents and pages from anywhere.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Bookmark, FileText, KanbanSquare, LayoutGrid, LogOut, Search } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog } from './ui';
import { useAuth } from '@/hooks/useAuth';

const PAGES = [
  ['Home', '/app'], ['Find jobs', '/app/jobs'], ['Find scholarships', '/app/scholarships'], ['Applications', '/app/applications'], ['Calendar', '/app/calendar'], ['Saved', '/app/saved'], ['Settings', '/app/settings'],
  ['Profile', '/app/profile'], ['Answer bank', '/app/profile#answers'], ['Documents', '/app/profile#documents'], ['Preferences', '/app/settings/preferences'],
  ['Notifications', '/app/settings/notifications'], ['Email accounts', '/app/settings/email'], ['Automation rules', '/app/settings/automation'],
  ['Privacy & data', '/app/settings/privacy'], ['Security', '/app/settings/security'], ['Activity log', '/app/activity'],
];

const ADMIN_PAGES = [['Admin console', '/app/admin'], ['Admin: Sources', '/app/admin/sources'], ['Admin: Review queue', '/app/admin/review'], ['Admin: Add a listing', '/app/admin/curation']];

const GROUPS = ['Pages', 'Matches', 'Applications', 'Documents'];
const GROUP_ICON = { Pages: LayoutGrid, Matches: Bookmark, Applications: KanbanSquare, Documents: FileText };

export default function CommandPalette({ open, onClose }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const inputRef = useRef(null);
  const { isAdmin, logout } = useAuth();

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      // The dialog focuses its first control; typing should go straight into the search box instead.
      const id = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(id);
    }
  }, [open]);

  const items = useMemo(() => {
    const out = [...PAGES, ...(isAdmin ? ADMIN_PAGES : [])].map(([label, to]) => ({ label, to, group: 'Pages' }));
    out.push({ label: 'Sign out', to: '#sign-out', group: 'Pages', run: () => logout(), icon: LogOut });
    for (const [, data] of qc.getQueriesData({ queryKey: ['matches'] })) for (const m of data ?? []) m.opportunity && out.push({ label: `${m.opportunity.title} · ${m.opportunity.organization}`, to: `/app/opportunities/${m.opportunity.id}`, group: 'Matches', meta: `${m.score}%` });
    for (const [, data] of qc.getQueriesData({ queryKey: ['applications'] })) for (const a of data ?? []) a.opportunity && out.push({ label: `${a.opportunity.title} · ${a.opportunity.organization}`, to: `/app/applications/${a.id}`, group: 'Applications' });
    for (const [, data] of qc.getQueriesData({ queryKey: ['documents'] })) for (const d of data ?? []) out.push({ label: d.file_name, to: '/app/profile#documents', group: 'Documents' });
    const seen = new Set();
    const term = q.trim().toLowerCase();
    const found = out.filter((i) => (!term || i.label.toLowerCase().includes(term)) && !seen.has(i.label + i.to) && seen.add(i.label + i.to));
    // Without a search term, keep the list short: a few pages plus recent items of each kind.
    const per = term ? 6 : 4;
    return GROUPS.flatMap((g) => found.filter((i) => i.group === g).slice(0, per));
  }, [q, qc, open, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (i) => {
    onClose();
    if (i.run) i.run();
    else navigate(i.to);
  };

  return (
    <Dialog open={open} onClose={onClose} title="Go to…">
      <div className="palette">
        <div className="palette__search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            aria-label="Search pages, matches, applications and documents"
            placeholder="Type to search…"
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
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              if (e.key === 'Enter' && items[sel]) go(items[sel]);
            }}
          />
        </div>
        <ul id="palette-list" role="listbox" aria-label="Results" className="list-plain palette__list">
          {items.map((i, idx) => {
            const Icon = i.icon ?? GROUP_ICON[i.group];
            return (
              <li key={i.label + i.to} role="presentation">
                {(idx === 0 || items[idx - 1].group !== i.group) && <div className="palette__group" role="presentation">{i.group}</div>}
                <button id={`pal-${idx}`} role="option" aria-selected={idx === sel} onClick={() => go(i)} onMouseEnter={() => setSel(idx)}>
                  <span className="palette__icon" aria-hidden="true"><Icon size={15} /></span>
                  <span className="palette__label">{i.label}</span>
                  {i.meta && <span className="palette__meta">{i.meta}</span>}
                </button>
              </li>
            );
          })}
          {!items.length && <li className="palette__empty">No results for “{q}”. Try a page name like “calendar”, or a company you saved.</li>}
        </ul>
        <div className="palette__foot" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </Dialog>
  );
}
