// Optional tailored resume: your existing content reordered for this listing (nothing added or changed),
// with a diff against your base resume and a print / save-as-PDF view.
import { useMemo, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { tailoredResume } from '@core/tailor.js';
import { useProfile } from '@/hooks/useProfile';

export default function TailoredResume({ listing }) {
  const { data: profile } = useProfile();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('diff');
  const r = useMemo(() => (profile?.data ? tailoredResume(profile.data, listing ?? {}) : null), [profile, listing]);
  if (!r || !r.base.length) return null;
  return (
    <section className="dash-card" aria-labelledby="tailor-h">
      <div className="spread">
        <h2 id="tailor-h" className="row" style={{ fontSize: 16, gap: 8 }}><FileText size={18} aria-hidden="true" /> Tailored resume (optional)</h2>
        <button className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Hide' : 'Show'}</button>
      </div>
      <p className="small muted">Your own profile, reordered so what this listing asks for comes first. Nothing is added or reworded.</p>
      {open && (
        <>
          {!r.changed && <p className="small">Your resume already leads with what this listing asks for.</p>}
          <div className="row" role="tablist">
            <button className="choice-chip" role="tab" aria-selected={view === 'diff'} onClick={() => setView('diff')}>Changes</button>
            <button className="choice-chip" role="tab" aria-selected={view === 'tailored'} onClick={() => setView('tailored')}>Tailored version</button>
            <button className="btn btn-sm" onClick={() => { setView('tailored'); setTimeout(() => window.print(), 50); }}><Printer size={16} aria-hidden="true" /> Print / save as PDF</button>
          </div>
          {view === 'diff' ? (
            <pre className="card small" style={{ whiteSpace: 'pre-wrap', margin: 0, font: 'inherit' }} aria-label="Changes against your base resume">
              {r.diff.filter((d) => d.text !== '').map((d, i) => (
                <div key={i} className={d.type === 'add' ? 'diff-add' : d.type === 'del' ? 'diff-del' : undefined}>
                  <span aria-hidden="true">{d.type === 'add' ? '+ ' : d.type === 'del' ? '− ' : '  '}</span>
                  <span className="sr-only">{d.type === 'add' ? 'moved here: ' : d.type === 'del' ? 'moved from here: ' : ''}</span>{d.text}
                </div>
              ))}
            </pre>
          ) : (
            <article className="printable card" style={{ background: '#fff', color: '#111' }}>
              {r.tailored.map((line, i) => (/^[A-Z ]{4,}$/.test(line) ? <h3 key={i} style={{ fontSize: 14, marginTop: 12 }}>{line}</h3> : line === '' ? null : <p key={i} style={{ margin: '2px 0' }}>{line}</p>))}
            </article>
          )}
        </>
      )}
    </section>
  );
}
