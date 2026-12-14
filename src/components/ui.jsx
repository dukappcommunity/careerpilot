// Small shared UI pieces: score badge/ring, skeletons, empty state, dialog, deadline chip, tag input, fields.
import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

export function ScoreBadge({ score, title }) {
  if (score == null) return null;
  return (
    <span className={`score-badge ${score < 70 ? 'possible' : ''}`} title={title ?? `Match score ${score} out of 100`}>
      <span aria-hidden="true">★</span> {score}%<span className="sr-only"> match</span>
    </span>
  );
}

export function ScoreRing({ value = 0, size = 84, label }) {
  const r = 36;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 84 84" width={size} height={size} role="img" aria-label={label ?? `${value} out of 100`}>
      <circle className="track" cx="42" cy="42" r={r} />
      <circle className="value" cx="42" cy="42" r={r} strokeDasharray={c} strokeDashoffset={c - (c * Math.max(0, Math.min(100, value))) / 100} />
      <text x="42" y="47" textAnchor="middle" fontSize="18">{value}%</text>
    </svg>
  );
}

export { DeadlineChip } from './DeadlineChip';

export function CardSkeleton({ count = 6 }) {
  return Array.from({ length: count }, (_, i) => (
    <div key={i} className="opp-card" aria-hidden="true">
      <div className="opp-card__top skeleton" style={{ background: undefined }} />
      <div className="opp-card__bottom"><div className="skeleton" style={{ width: '50%', height: 18 }} /><div className="skeleton" style={{ width: 80, height: 36, borderRadius: 999 }} /></div>
    </div>
  ));
}

export function LineSkeleton({ lines = 3 }) {
  return (
    <div className="stack-sm" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => <div key={i} className="skeleton" style={{ height: 16, width: `${90 - i * 15}%` }} />)}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return <div role="status" aria-live="polite"><span className="sr-only">{label}</span><LineSkeleton /></div>;
}

/** Every empty state says what to do next. */
export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="empty card">
      {Icon && <Icon size={28} aria-hidden="true" />}
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="notice notice-danger" role="alert">
      <div className="stack-sm">
        <strong>Something went wrong</strong>
        <span>{error?.message ?? 'Please try again.'}</span>
        {onRetry && <button className="btn btn-sm" onClick={onRetry}>Try again</button>}
      </div>
    </div>
  );
}

/** Modal dialog using <dialog> semantics with focus return and Escape to close. */
export function Dialog({ open, onClose, title, children, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    ref.current?.querySelector('input, button, textarea, select, a[href]')?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} style={wide ? { width: 'min(900px, 100%)' } : undefined}>
        <div className="spread" style={{ marginBottom: 16 }}>
          <h2 id={titleId} style={{ fontSize: 20 }}>{title}</h2>
          <button className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Chips input for string arrays (skills, titles, countries...). Enter or comma adds. */
export function TagInput({ value = [], onChange, placeholder, id, transform = (s) => s, max = 50 }) {
  const [draft, setDraft] = useState('');
  const add = (raw) => {
    const v = transform(raw.trim());
    if (v && !value.includes(v) && value.length < max) onChange([...value, v]);
    setDraft('');
  };
  return (
    <div className="input" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {value.map((v) => (
        <span key={v} className="chip" style={{ background: 'var(--rail)' }}>
          {v}
          <button type="button" className="btn-ghost" style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0 }} aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>
            <X size={14} />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value.slice(0, -1)) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
        style={{ border: 0, outline: 0, flex: 1, minWidth: 120, background: 'transparent', minHeight: 28 }}
      />
    </div>
  );
}

export function Field({ label, error, hint, children, htmlFor }) {
  return (
    <div className="field">
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error-text" role="alert">{error}</span>}
    </div>
  );
}

/** Copy-to-clipboard button with feedback, used on guided pages. */
export function CopyButton({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-sm" onClick={async () => {
      await navigator.clipboard.writeText(text ?? '');
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }}>
      {done ? 'Copied' : label}
    </button>
  );
}
