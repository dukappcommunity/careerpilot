// Shared building blocks for the settings / onboarding forms (preferences, notifications).

/** A titled group of preferences with an icon. */
export function Group({ icon: Icon, tone = 'sky', title, hint, children }) {
  return (
    <section className="pf-group">
      <header className="pf-group__head">
        <span className="pf-group__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><Icon size={18} /></span>
        <div><h3 className="pf-group__title">{title}</h3>{hint && <p className="hint">{hint}</p>}</div>
      </header>
      <div className="stack">{children}</div>
    </section>
  );
}

/** On/off row styled as a switch (a real checkbox underneath). */
export function Toggle({ label, hint, ...input }) {
  return (
    <label className="pf-toggle">
      <span><span className="pf-toggle__label">{label}</span>{hint && <span className="hint" style={{ display: 'block' }}>{hint}</span>}</span>
      <input type="checkbox" role="switch" {...input} />
    </label>
  );
}
