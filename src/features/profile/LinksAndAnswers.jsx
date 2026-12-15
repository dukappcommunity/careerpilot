import { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { CircleAlert, CircleCheck, CircleHelp, Dribbble, ExternalLink, Fingerprint, Github, Globe, GraduationCap, Link2, Linkedin, Lock, Palette, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ANSWER_KEYS, SENSITIVE_KEYS, portfolioLinkSchema } from '@core/schemas.js';
import { canonicalSkills } from '@core/skills.js';
import { useAddLink, useAnswers, useDeleteAnswer, useDeleteLink, useLinks, useProfile, useSaveAnswer, useSaveProfile } from '@/hooks/useProfile';
import { Field } from '@/components/ui';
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
  references: 'References', cover_letter_template: 'Cover letter template (use {role} and {organization})', motivation_statement: 'Motivation statement', research_proposal: 'Research proposal summary',
  why_remote: 'Why remote work?', linkedin_url: 'LinkedIn URL', portfolio_url: 'Portfolio URL', github_url: 'GitHub URL',
};

export function AnswerBank() {
  const { data: answers } = useAnswers();
  const save = useSaveAnswer();
  const del = useDeleteAnswer();
  const [custom, setCustom] = useState('');
  const byKey = Object.fromEntries((answers ?? []).map((a) => [a.question_key, a]));
  const keys = [...new Set([...ANSWER_KEYS, ...(answers ?? []).map((a) => a.question_key)])].filter((k) => !SENSITIVE_KEYS.includes(k));
  return (
    <div className="stack">
      <p className="small muted row"><Lock size={14} /> Sensitive questions (demographics, disability, criminal record, visa status) are never saved here or filled in automatically. You answer them on each application.</p>
      {keys.map((k) => {
        const a = byKey[k];
        const long = /template|statement|proposal|references|why/.test(k);
        return (
          <form key={k} className="field" onSubmit={(e) => { e.preventDefault(); save.mutate({ question_key: k, label: ANSWER_LABEL[k] ?? k, answer: new FormData(e.currentTarget).get('answer') }, { onSuccess: () => toast.success('Saved') }); }}>
            <label htmlFor={`ans-${k}`}>{ANSWER_LABEL[k] ?? a?.label ?? k.replace(/_/g, ' ')}</label>
            <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              {long ? <textarea id={`ans-${k}`} name="answer" className="textarea" defaultValue={a?.answer ?? ''} /> : <input id={`ans-${k}`} name="answer" className="input" defaultValue={a?.answer ?? ''} />}
              <button className="btn btn-sm">Save</button>
              {a && !ANSWER_KEYS.includes(k) && <button type="button" className="btn btn-ghost icon-btn" aria-label="Delete answer" onClick={() => del.mutate(a.id)}><Trash2 size={16} /></button>}
            </div>
            {a && <span className="hint">Last updated {ago(a.updated_at)}</span>}
          </form>
        );
      })}
      <form className="row" onSubmit={(e) => { e.preventDefault(); const key = custom.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'); if (!key) return; if (SENSITIVE_KEYS.includes(key)) return toast.error('Sensitive answers are not stored.'); save.mutate({ question_key: key, label: custom.trim(), answer: '' }); setCustom(''); }}>
        <Field label="Add your own question"><input className="input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Why do you want to work here?" /></Field>
        <button className="btn btn-sm" style={{ alignSelf: 'flex-end' }}><Plus size={16} /> Add</button>
      </form>
    </div>
  );
}
