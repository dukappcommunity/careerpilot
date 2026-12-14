// Two-handle salary slider: two native range inputs (keyboard operable, labelled values).
export default function SalaryRange({ min = 0, max = 300000, step = 5000, value, onChange, currency = 'USD' }) {
  const [lo, hi] = value;
  const pct = (v) => ((v - min) / (max - min)) * 100;
  const fmt = (v) => `${new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 0 }).format(v)}${v >= max ? '+' : ''}`;
  return (
    <div>
      <div className="range">
        <div className="range__track" />
        <div className="range__fill" style={{ left: `${pct(lo)}%`, right: `${100 - pct(hi)}%` }} />
        <input type="range" min={min} max={max} step={step} value={lo} aria-label="Minimum salary" aria-valuetext={`${fmt(lo)} ${currency}`}
          onChange={(e) => onChange([Math.min(Number(e.target.value), hi - step), hi])} />
        <input type="range" min={min} max={max} step={step} value={hi} aria-label="Maximum salary" aria-valuetext={`${fmt(hi)} ${currency}`}
          onChange={(e) => onChange([lo, Math.max(Number(e.target.value), lo + step)])} />
      </div>
      <div className="small" style={{ color: 'rgba(255,255,255,0.8)' }} aria-hidden="true">{fmt(lo)} – {fmt(hi)} {currency}</div>
    </div>
  );
}
