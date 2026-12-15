import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { Check, CircleAlert, CircleCheck, CircleHelp, Dribbble, ExternalLink, Fingerprint, Github, Globe, GraduationCap, Link2, Linkedin, Lock, Palette, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ANSWER_KEYS, SENSITIVE_KEYS, portfolioLinkSchema } from '@core/schemas.js';
import { canonicalSkills } from '@core/skills.js';
import { useAddLink, useAnswers, useDeleteAnswer, useDeleteLink, useLinks, useProfile, useSaveAnswer, useSaveProfile } from '@/hooks/useProfile';
import { ago } from '@/lib/format';

// Platforms: [type, label, icon, tone, example address, hosts that identify it].
const PLATFORMS = [
  ['github', 'GitHub', Github, 'slate', 'https://github.com/your-name', ['github.com']],
  ['linkedin', 'LinkedIn', Linkedin, 'sky', 'https://www.linkedin.com/in/your-name', ['linkedin.com']],
  ['behance', 'Behance', Palette, 'lavender', 'https://www.behance.net/your-name', ['behance.net']],
  ['dribbble', 'Dribbble', Dribbble, 'pink', 'https://dribbble.com/your-name', ['dribbble.com']],
  ['google_scholar', 'Google Scholar', GraduationCap, 'mint', 'https://scholar.google.com/citations?user=…', ['scholar.google.com']],
  ['orcid', 'ORCID', Fingerprint, 'peach', 'https://orcid.org/0000-0000-0000-0000', ['orcid.org']],
  ['website', 'Website', Globe, 'sky', 'https://your-site.com', []],
  ['other', 'Other', Link2, 'slate', 'https://', []],
];
const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p[0], p]));

/** Guess the platform from a pasted address (github.com/… -> GitHub). Unknown hosts stay as chosen. */
export function platformFor(url) {
  try {
    const host = new URL(url.trim()).hostname.replace(/^www\./, '');
    return PLATFORMS.find(([, , , , , hosts]) => hosts.some((h) => host === h || host.endsWith(`.${h}`)))?.[0] ?? null;
  } catch {
    return null;
  }
}

/** Short display form: github.com/aline instead of https://www.github.com/aline/ */
const shortUrl = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

const STATUS = {
  ok: [CircleCheck, 'Works', 'ok'],
  broken: [CircleAlert, 'Broken link', 'bad'],
};

export function PortfolioLinks() {
  const { data: links } = useLinks();
  const { data: profile } = useProfile();
  const add = useAddLink();
  const del = useDeleteLink();
  const saveProfile = useSaveProfile();
  const urlRef = useRef(null);
  const { register, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm({ resolver: zodResolver(portfolioLinkSchema), defaultValues: { type: 'github', url: '' } });
  const type = watch('type');
  const [, label, Icon, , example] = PLATFORM[type] ?? PLATFORM.other;
  const linked = new Set((links ?? []).map((l) => l.type));
  const onSubmit = async (v) => {
    const { enriched } = await add.mutateAsync(v);
    reset({ type: v.type, url: '' });
    if (enriched?.status === 'broken') toast.warning('That link does not open. Check the address.');
  };
  const acceptSkills = (skills) => {
    const current = profile?.data?.skills ?? [];
    const merged = canonicalSkills([...current.map((s) => s.name), ...skills]).map((n) => current.find((s) => s.name.toLowerCase() === n) ?? { name: n, level: null });
    saveProfile.mutate({ data: { ...profile.data, skills: merged } });
    toast.success('Skills added to your profile.');
  };
  const urlField = register('url', { onChange: (e) => { const t = platformFor(e.target.value); if (t && t !== type) setValue('type', t); } });
  const pick = (t) => {
    setValue('type', t);
    urlRef.current?.focus();
  };
  return (
    <div className="stack">
      <div className="pf-card stack">
        <div className="link-tiles" role="group" aria-label="Choose a platform">
          {PLATFORMS.map(([t, l, TIcon, tone]) => (
            <button key={t} type="button" className="link-tile" aria-pressed={type === t} onClick={() => pick(t)}>
              <span className="link-tile__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><TIcon size={18} /></span>
              <span className="link-tile__name">{l}</span>
              {linked.has(t) && <CircleCheck size={14} className="link-tile__done" aria-label="added" />}
            </button>
          ))}
        </div>
        <form className="link-add" onSubmit={handleSubmit(onSubmit)} noValidate>
          <input type="hidden" {...register('type')} />
          <label className="sr-only" htmlFor="link-url">{label} address</label>
          <div className="link-add__field" data-invalid={!!errors.url}>
            <Icon size={18} aria-hidden="true" />
            <input
              id="link-url" className="link-add__input" type="url" inputMode="url" autoComplete="url" placeholder={example}
              aria-label="Link" aria-invalid={!!errors.url} aria-describedby="link-help"
              {...urlField} ref={(el) => { urlField.ref(el); urlRef.current = el; }}
            />
          </div>
          <button className="btn btn-primary" disabled={add.isPending}><Plus size={16} aria-hidden="true" /> {add.isPending ? 'Checking…' : `Add ${label}`}</button>
        </form>
        {errors.url
          ? <span id="link-help" className="error-text" role="alert">Enter a full link starting with https://</span>
          : <span id="link-help" className="hint">Paste any link: we recognise the platform automatically, check that it opens, and read public data only from official APIs.</span>}
      </div>

      {(links ?? []).length > 0 ? (
        <ul className="list-plain stack-sm" aria-label="Your links">
          {links.map((l) => {
            const [, pLabel, PIcon, tone] = PLATFORM[l.type] ?? PLATFORM.other;
            const [SIcon, sText, sTone] = STATUS[l.status] ?? [CircleHelp, 'Could not check', 'unknown'];
            const skills = l.enrichment?.suggested_skills ?? [];
            return (
              <li key={l.id} className="link-card">
                <div className="link-card__main">
                  <span className="link-tile__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><PIcon size={18} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="link-card__label">{pLabel}</div>
                    <a className="link link-card__url" href={l.url} target="_blank" rel="noopener noreferrer">{shortUrl(l.url)} <ExternalLink size={13} aria-hidden="true" /></a>
                  </div>
                  <span className={`link-status link-status--${sTone}`}><SIcon size={14} aria-hidden="true" /> {sText}</span>
                  <button type="button" className="btn btn-ghost icon-btn" aria-label={`Remove ${l.url}`} onClick={() => del.mutate(l.id)}><Trash2 size={16} /></button>
                </div>
                {(l.enrichment?.top_repositories?.length > 0 || skills.length > 0 || l.enrichment?.publications?.length > 0) && (
                  <div className="link-card__extra">
                    {l.enrichment?.top_repositories?.length > 0 && <p className="small muted">Top projects on {l.enrichment.source}: {l.enrichment.top_repositories.map((r) => r.name).join(', ')}</p>}
                    {l.enrichment?.publications?.length > 0 && <p className="small muted">{l.enrichment.publications.length} publications found on ORCID.</p>}
                    {skills.length > 0 && (
                      <div className="link-skills">
                        <span className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Sparkles size={14} aria-hidden="true" /> Skills we spotted:</span>
                        {skills.map((sk) => <span key={sk} className="chip" style={{ background: 'var(--mint)' }}>{sk}</span>)}
                        <button type="button" className="btn btn-sm" onClick={() => acceptSkills(skills)}>Add to my skills</button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="link-empty">No links yet. They're optional, but a GitHub, Behance or Scholar profile helps us spot skills your resume doesn't mention.</p>
      )}
    </div>
  );
}

const ANSWER_LABEL = {
  phone: 'Phone', address: 'Address', notice_period: 'Notice period', salary_expectation: 'Salary expectation', start_date: 'Earliest start date', relocate: 'Willing to relocate?',
  references: 'References', cover_letter_template: 'Cover letter template', motivation_statement: 'Motivation statement', research_proposal: 'Research proposal summary',
  why_remote: 'Why remote work?', linkedin_url: 'LinkedIn URL', portfolio_url: 'Portfolio URL', github_url: 'GitHub URL',
};

const ANSWER_GROUPS = [
  ['Contact and logistics', 'Short facts application forms ask for again and again.', ['phone', 'address', 'start_date', 'notice_period', 'relocate', 'salary_expectation']],
  ['Links', 'Pasted into "LinkedIn" or "Portfolio" fields.', ['linkedin_url', 'portfolio_url', 'github_url']],
  ['Longer answers', 'Reusable starting points. You still review them on every application.', ['cover_letter_template', 'motivation_statement', 'why_remote', 'research_proposal', 'references']],
];
const LONG = /template|statement|proposal|references|why/;
const PLACEHOLDER = { phone: '+250788123456', address: 'Street, city, country', start_date: 'e.g. 1 March 2027 or "2 weeks after an offer"', notice_period: 'e.g. 1 month', relocate: 'e.g. No, remote only', salary_expectation: 'e.g. 60,000 USD a year', linkedin_url: 'https://www.linkedin.com/in/…', portfolio_url: 'https://…', github_url: 'https://github.com/…' };
const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** One saved answer: edits locally, shows Save only when changed, and says when it was last saved. */
function AnswerField({ k, label, saved, onSave, onDelete, custom }) {
  const [value, setValue] = useState(saved?.answer ?? '');
  const [prev, setPrev] = useState(saved?.answer ?? '');
  if ((saved?.answer ?? '') !== prev) { setPrev(saved?.answer ?? ''); setValue(saved?.answer ?? ''); } // refreshed from the server
  const ref = useRef(null);
  const long = LONG.test(k) || custom;
  const dirty = value !== (saved?.answer ?? '');
  const insert = (token) => {
    const el = ref.current;
    const at = el?.selectionStart ?? value.length;
    setValue(value.slice(0, at) + token + value.slice(el?.selectionEnd ?? at));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); });
  };
  const status = dirty ? ['warn', 'Unsaved changes'] : saved?.answer ? ['ok', `Saved ${ago(saved.updated_at)}`] : ['muted', 'Not answered'];
  return (
    <form className="ab-item" data-long={long} onSubmit={(e) => { e.preventDefault(); onSave(value); }}>
      <div className="ab-item__head">
        <label htmlFor={`ans-${k}`} className="ab-item__label">{label}</label>
        <span className={`ab-status ab-status--${status[0]}`}>{status[0] === 'ok' && <Check size={12} strokeWidth={3} aria-hidden="true" />}{status[1]}</span>
      </div>
      {long
        ? <textarea id={`ans-${k}`} ref={ref} name="answer" className="textarea" rows={value ? 5 : 2} value={value} onChange={(e) => setValue(e.target.value)} />
        : <input id={`ans-${k}`} ref={ref} name="answer" className="input" placeholder={PLACEHOLDER[k]} value={value} onChange={(e) => setValue(e.target.value)} />}
      {(long || dirty || custom) && (
        <div className="ab-item__foot">
          <div className="row" style={{ gap: 6 }}>
            {k === 'cover_letter_template' && <><span className="hint">Insert:</span>{['{role}', '{organization}'].map((t) => <button key={t} type="button" className="ab-token" onClick={() => insert(t)}>{t}</button>)}</>}
            {long && <span className="hint">{words(value)} words</span>}
          </div>
          <div className="row" style={{ gap: 6 }}>
            {custom && <button type="button" className="btn btn-ghost btn-sm" onClick={onDelete}><Trash2 size={14} aria-hidden="true" /> Remove question</button>}
            {dirty && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setValue(saved?.answer ?? '')}>Undo</button>}
            {dirty && <button className="btn btn-primary btn-sm">Save</button>}
          </div>
        </div>
      )}
    </form>
  );
}

export function AnswerBank() {
  const { data: answers } = useAnswers();
  const save = useSaveAnswer();
  const del = useDeleteAnswer();
  const [custom, setCustom] = useState('');
  const byKey = Object.fromEntries((answers ?? []).map((a) => [a.question_key, a]));
  const builtIn = ANSWER_KEYS.filter((k) => !SENSITIVE_KEYS.includes(k));
  const customKeys = (answers ?? []).map((a) => a.question_key).filter((k) => !ANSWER_KEYS.includes(k) && !SENSITIVE_KEYS.includes(k));
  const all = [...builtIn, ...customKeys];
  const done = all.filter((k) => byKey[k]?.answer?.trim()).length;
  const grouped = new Set(ANSWER_GROUPS.flatMap(([, , keys]) => keys));
  const groups = [
    ...ANSWER_GROUPS.map(([t, h, keys]) => [t, h, keys.filter((k) => builtIn.includes(k))]),
    ...(builtIn.some((k) => !grouped.has(k)) ? [['More', null, builtIn.filter((k) => !grouped.has(k))]] : []),
  ];
  const saveOne = (k, label) => (answer) => save.mutate({ question_key: k, label, answer }, { onSuccess: () => toast.success('Saved') });
  const addCustom = (e) => {
    e.preventDefault();
    const key = custom.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 64);
    if (!key) return;
    if (SENSITIVE_KEYS.includes(key)) return toast.error('Sensitive answers are not stored. You answer those on each application.');
    if (byKey[key] || ANSWER_KEYS.includes(key)) return toast.info('That question is already in your answer bank.');
    save.mutate({ question_key: key, label: custom.trim(), answer: '' });
    setCustom('');
  };
  return (
    <div className="stack">
      <div className="pf-card ab-summary">
        <div className="pe-bar__progress">
          <span className="small"><strong>{done} of {all.length}</strong> answers ready to reuse</span>
          <span className="pe-meter" role="progressbar" aria-label="Answers saved" aria-valuemin={0} aria-valuemax={all.length} aria-valuenow={done}><span style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }} /></span>
        </div>
        <p className="hint ab-private"><Lock size={14} aria-hidden="true" /> Never stored here: demographics, disability, criminal record or visa status. You answer those yourself on each application.</p>
      </div>

      {groups.map(([title, hint, keys]) => keys.length > 0 && (
        <section key={title} className="stack-sm" aria-label={title}>
          <div><h3 className="pf-card__title">{title}</h3>{hint && <p className="hint">{hint}</p>}</div>
          <div className="ab-grid">
            {keys.map((k) => <AnswerField key={k} k={k} label={ANSWER_LABEL[k] ?? k.replace(/_/g, ' ')} saved={byKey[k]} onSave={saveOne(k, ANSWER_LABEL[k] ?? k)} />)}
          </div>
        </section>
      ))}

      <section className="stack-sm" aria-label="Your own questions">
        <div><h3 className="pf-card__title">Your own questions</h3><p className="hint">Add questions you keep seeing, like "Why do you want to work here?"</p></div>
        {customKeys.length > 0 && (
          <div className="ab-grid">
            {customKeys.map((k) => <AnswerField key={k} k={k} custom label={byKey[k]?.label ?? k.replace(/_/g, ' ')} saved={byKey[k]} onSave={saveOne(k, byKey[k]?.label ?? k)} onDelete={() => del.mutate(byKey[k].id)} />)}
          </div>
        )}
        <form className="link-add" onSubmit={addCustom}>
          <label className="sr-only" htmlFor="ab-new">New question</label>
          <div className="link-add__field"><Plus size={18} aria-hidden="true" /><input id="ab-new" className="link-add__input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Type a question, e.g. What's your biggest achievement?" /></div>
          <button className="btn" disabled={!custom.trim()}>Add question</button>
        </form>
      </section>
    </div>
  );
}
