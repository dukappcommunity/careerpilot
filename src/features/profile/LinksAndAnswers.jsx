import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { ExternalLink, Lock, Plus, Trash2 } from 'lucide-react';
import { ANSWER_KEYS, SENSITIVE_KEYS, portfolioLinkSchema } from '@core/schemas.js';
import { canonicalSkills } from '@core/skills.js';
import { useAddLink, useAnswers, useDeleteAnswer, useDeleteLink, useLinks, useProfile, useSaveAnswer, useSaveProfile } from '@/hooks/useProfile';
import { Field } from '@/components/ui';
import { ago } from '@/lib/format';

export function PortfolioLinks() {
  const { data: links } = useLinks();
  const { data: profile } = useProfile();
  const add = useAddLink();
  const del = useDeleteLink();
  const saveProfile = useSaveProfile();
  const { register, handleSubmit, reset, formState: { errors } } = useForm({ resolver: zodResolver(portfolioLinkSchema), defaultValues: { type: 'github', url: '' } });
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
  return (
    <div className="stack">
      <form className="row" onSubmit={handleSubmit(onSubmit)} noValidate>
        <select className="select" style={{ maxWidth: 170 }} aria-label="Link type" {...register('type')}>
          {['github', 'linkedin', 'behance', 'dribbble', 'website', 'google_scholar', 'orcid', 'other'].map((t) => <option key={t} value={t}>{t.replace('_', ' ')}</option>)}
        </select>
        <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="https://" aria-label="Link" aria-invalid={!!errors.url} {...register('url')} />
        <button className="btn btn-primary" disabled={add.isPending}><Plus size={16} /> {add.isPending ? 'Checking…' : 'Add'}</button>
      </form>
      {errors.url && <span className="error-text">Enter a full link starting with https://</span>}
      <ul className="list-plain stack-sm">
        {(links ?? []).map((l) => (
          <li key={l.id} className="card stack-sm">
            <div className="spread">
              <a className="link row" href={l.url} target="_blank" rel="noopener noreferrer">{l.type}: {l.url} <ExternalLink size={14} /></a>
              <div className="row">
                <span className={`state state-${l.status === 'ok' ? 'filled' : l.status === 'broken' ? 'missing' : 'generated'}`}>{l.status === 'ok' ? 'Works' : l.status === 'broken' ? 'Broken link' : 'Could not check'}</span>
                <button className="btn btn-ghost icon-btn" aria-label={`Remove ${l.url}`} onClick={() => del.mutate(l.id)}><Trash2 size={16} /></button>
              </div>
            </div>
            {l.enrichment?.top_repositories?.length > 0 && (
              <div className="small stack-sm">
                <span className="muted">From the {l.enrichment.source}: {l.enrichment.top_repositories.map((r) => r.name).join(', ')}</span>
                {l.enrichment.suggested_skills?.length > 0 && (
                  <div className="row">Suggested skills: {l.enrichment.suggested_skills.map((s) => <span key={s} className="chip" style={{ background: 'var(--mint)' }}>{s}</span>)}
                    <button className="btn btn-sm" onClick={() => acceptSkills(l.enrichment.suggested_skills)}>Add to my skills</button></div>
                )}
              </div>
            )}
            {l.enrichment?.publications?.length > 0 && <span className="small muted">{l.enrichment.publications.length} publications found on ORCID.</span>}
          </li>
        ))}
      </ul>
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
