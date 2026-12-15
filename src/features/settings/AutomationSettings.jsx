// Standing rules: narrow, visible, revocable, capped. One switch pauses all automation.
import { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { Eye, Gauge, KeyRound, PauseCircle, PlayCircle, Plus, ShieldCheck, Trash2, Workflow } from 'lucide-react';
import { Toggle } from './FormParts';
import { CATEGORIES, automationRuleSchema } from '@core/schemas.js';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { useAutomationRules, useDeleteRule, useSaveRule } from '@/hooks/useDashboard';
import { useDocuments, useUpdateUser } from '@/hooks/useProfile';
import { EmptyState, Field } from '@/components/ui';
import { CATEGORY_LABEL } from '@/lib/format';

function describe(r, docs) {
  const s = r.scope;
  const resume = docs?.find((d) => d.id === s.resume_document_id);
  return `${s.types.join(' & ')} scoring ${s.min_score}+${s.connectors?.length ? ` from ${s.connectors.join(', ')} boards` : ''}${s.categories?.length ? ` in ${s.categories.map((c) => CATEGORY_LABEL[c]).join(', ')}` : ''}, via ${s.routes.join(' or ')}, using ${resume ? `"${resume.version_label}" (${resume.file_name})` : 'a deleted resume'}, max ${r.daily_cap} per day`;
}

function RuleForm({ onDone }) {
  const { data: docs } = useDocuments();
  const save = useSaveRule();
  const resumes = (docs ?? []).filter((d) => d.type === 'resume' && d.scan_status === 'clean');
  const { register, handleSubmit, control, formState: { errors } } = useForm({
    resolver: zodResolver(automationRuleSchema),
    defaultValues: { name: '', scope: { types: ['job'], routes: ['api'], min_score: 85, connectors: [], categories: [], resume_document_id: resumes[0]?.id }, daily_cap: 5, active: true },
  });
  const multi = (name, options) => (
    <Controller control={control} name={name} render={({ field }) => (
      <div className="choice-chips">{options.map(([v, l]) => <button type="button" key={v} className="choice-chip" aria-pressed={field.value?.includes(v)} onClick={() => field.onChange(field.value?.includes(v) ? field.value.filter((x) => x !== v) : [...(field.value ?? []), v])}>{l}</button>)}</div>
    )} />
  );
  if (!resumes.length) return <p className="notice notice-warn">Upload a resume first: every rule names the exact resume version it may use.</p>;
  return (
    <form className="auto-ruleform stack" onSubmit={handleSubmit(async (v) => { await save.mutateAsync(v); toast.success('Rule saved and active.'); onDone(); })} noValidate>
      <Field label="Rule name" error={errors.name?.message}><input className="input" {...register('name')} placeholder="e.g. Strong data jobs" /></Field>
      <Field label="Listing types">{multi('scope.types', [['job', 'Jobs'], ['scholarship', 'Scholarships']])}</Field>
      <Field label="How it may be sent" hint="Only routes we can automate: an employer-authorized apply API, or email from your connected mailbox.">{multi('scope.routes', [['api', 'Apply API'], ['email', 'Email']])}</Field>
      <Field label="Only sources (leave empty for any)">{multi('scope.connectors', [['greenhouse', 'Greenhouse'], ['lever', 'Lever']])}</Field>
      <Field label="Only fields (leave empty for any)">{multi('scope.categories', CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]]))}</Field>
      <div className="form-grid">
        <Field label="Minimum match score (70–100)" error={errors.scope?.min_score?.message}><input type="number" className="input" min="70" max="100" {...register('scope.min_score', { valueAsNumber: true })} /></Field>
        <Field label="Maximum per day (1–20)" error={errors.daily_cap?.message}><input type="number" className="input" min="1" max="20" {...register('daily_cap', { valueAsNumber: true })} /></Field>
      </div>
      <Field label="Resume version this rule may use" error={errors.scope?.resume_document_id?.message}>
        <select className="select" {...register('scope.resume_document_id')}>{resumes.map((d) => <option key={d.id} value={d.id}>{d.version_label} · {d.file_name}</option>)}</select>
      </Field>
      <p className="small muted">Anything outside this rule still waits for your approval. AI-written text is never sent by a rule unless you have reviewed it. Caps: 20 per day overall, 1 per listing, 3 per employer per week.</p>
      <div className="row"><button className="btn btn-primary">Save rule</button><button type="button" className="btn" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

export default function AutomationSettings() {
  const { user } = useAuth();
  const { data: rules } = useAutomationRules();
  const { data: docs } = useDocuments();
  const updateUser = useUpdateUser();
  const save = useSaveRule();
  const del = useDeleteRule();
  const [adding, setAdding] = useState(false);
  const paused = user?.automation_paused;
  const level = user?.automation_level;

  const togglePause = () => {
    updateUser.mutate({ automation_paused: !paused });
    supabase.rpc('log_action', { p_action: paused ? 'automation.resumed' : 'automation.paused', p_target: null, p_details: {} });
    toast[paused ? 'success' : 'warning'](paused ? 'Automation resumed.' : 'All automation paused. Nothing will be sent automatically.');
  };

  const state = paused ? ['peach', PauseCircle, 'All automation is paused', 'Rules are kept, but nothing is sent without your approval.']
    : level === 'rules' ? ['lavender', Workflow, 'Standing rules are on', 'Only actions inside an active rule are sent without asking. Everything else waits for you.']
    : ['mint', ShieldCheck, 'You approve every action', 'Every application and email waits for your approval. This is the default.'];
  const [tone, StateIcon, title, body] = state;
  return (
    <div className="stack">
      <section className="auto-status" style={{ background: `var(--${tone})` }} aria-live="polite">
        <span className="auto-status__icon" aria-hidden="true"><StateIcon size={22} /></span>
        <div style={{ minWidth: 0, flex: 1 }}><strong className="auto-status__title">{title}</strong><p className="small">{body}</p></div>
        <button className="btn" onClick={togglePause}>{paused ? <><PlayCircle size={16} /> Resume</> : <><PauseCircle size={16} /> Pause all automation</>}</button>
      </section>

      <div className="auto-options" role="radiogroup" aria-label="How applications get sent">
        {[['approve_each', ShieldCheck, 'mint', 'Ask me before every action', 'Nothing is sent until you approve that exact content.'], ['rules', Workflow, 'lavender', 'Allow narrow standing rules', 'Only what a rule covers is sent automatically, within its daily cap.']].map(([v, Icon, t, label, hint]) => (
          <label key={v} className="auto-option">
            <input type="radio" name="automation_level" checked={(level ?? 'approve_each') === v} onChange={() => updateUser.mutate({ automation_level: v })} />
            <span className="auto-option__top"><span className="pf-kind__icon" style={{ background: `var(--${t})` }} aria-hidden="true"><Icon size={20} /></span></span>
            <span className="auto-option__title">{label}</span>
            <span className="hint">{hint}</span>
          </label>
        ))}
      </div>

      {level === 'rules' && (
        <section className="pf-card stack" aria-labelledby="rules-h">
          <div className="spread"><h2 id="rules-h" className="pf-card__title">Your rules <span className="doc-count">{rules?.length ?? 0}</span></h2>{!adding && <button className="btn btn-sm btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> New rule</button>}</div>
          {adding && <RuleForm onDone={() => setAdding(false)} />}
          {!rules?.length && !adding && <p className="link-empty">No rules yet. Create a narrow one, for example jobs scoring 85+ from Greenhouse boards using one resume, max 5 a day.</p>}
          <ul className="list-plain stack-sm">
            {(rules ?? []).map((r) => (
              <li key={r.id} className="auto-rule" data-active={r.active}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{r.name}</strong>
                  <p className="hint">{describe(r, docs)}</p>
                </div>
                <Toggle label={r.active ? 'On' : 'Off'} checked={!!r.active} onChange={() => save.mutate({ ...r, active: !r.active })} aria-label={`Rule ${r.name} active`} />
                <button className="btn btn-sm icon-btn btn-ghost" aria-label={`Delete rule ${r.name}`} onClick={() => del.mutate(r.id)}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="pf-card stack" aria-labelledby="safe-h">
        <h2 id="safe-h" className="pf-card__title">Always on</h2>
        <ul className="auto-safety">
          {[[Eye, 'See before send', 'The exact fields, files and text, every time.'], [KeyRound, 'One-time approvals', 'An approval covers that exact content only.'], [PauseCircle, 'One pause switch', 'Stops all automation instantly.'], [Gauge, 'Daily limits', 'At most 20 a day, 1 per listing, 3 per employer a week.']].map(([Icon, t, d]) => (
            <li key={t}><span className="pf-group__icon" style={{ background: 'var(--slate)' }} aria-hidden="true"><Icon size={16} /></span><span><strong>{t}</strong><span className="hint" style={{ display: 'block' }}>{d}</span></span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
