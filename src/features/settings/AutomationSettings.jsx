// Standing rules: narrow, visible, revocable, capped. One switch pauses all automation.
import { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { PauseCircle, PlayCircle, Plus, Trash2 } from 'lucide-react';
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
      <div className="row">{options.map(([v, l]) => <button type="button" key={v} className="pill" aria-pressed={field.value?.includes(v)} onClick={() => field.onChange(field.value?.includes(v) ? field.value.filter((x) => x !== v) : [...(field.value ?? []), v])}>{l}</button>)}</div>
    )} />
  );
  if (!resumes.length) return <p className="notice notice-warn">Upload a resume first: every rule names the exact resume version it may use.</p>;
  return (
    <form className="card stack" onSubmit={handleSubmit(async (v) => { await save.mutateAsync(v); toast.success('Rule saved and active.'); onDone(); })} noValidate>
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

  return (
    <div className="stack">
      <section className={`notice ${paused ? 'notice-warn' : 'notice-info'}`} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div><strong>{paused ? 'All automation is paused' : level === 'rules' ? 'Standing rules are on' : 'You approve every action'}</strong><div className="small">{paused ? 'Rules are kept but nothing is sent without your approval.' : level === 'rules' ? 'Only actions inside an active rule are sent without asking.' : 'Default: every application and email waits for your approval.'}</div></div>
        <button className="btn" onClick={togglePause}>{paused ? <><PlayCircle size={16} /> Resume</> : <><PauseCircle size={16} /> Pause all automation</>}</button>
      </section>
      <label className="checkbox"><input type="checkbox" checked={level === 'rules'} onChange={(e) => updateUser.mutate({ automation_level: e.target.checked ? 'rules' : 'approve_each' })} /> Allow standing rules (off = approve every action)</label>

      {level === 'rules' && (
        <>
          <div className="spread"><h2 className="card-title">Your rules</h2>{!adding && <button className="btn btn-sm" onClick={() => setAdding(true)}><Plus size={16} /> New rule</button>}</div>
          {adding && <RuleForm onDone={() => setAdding(false)} />}
          {!rules?.length && !adding && <EmptyState title="No rules yet">Create a narrow rule, for example jobs scoring 85+ from Greenhouse boards using one resume, max 5 a day.</EmptyState>}
          <ul className="list-plain stack-sm">
            {(rules ?? []).map((r) => (
              <li key={r.id} className="card spread">
                <div style={{ minWidth: 0 }}><strong>{r.name}</strong> {r.active ? <span className="state state-filled">Active</span> : <span className="state state-missing">Off</span>}<div className="small muted">{describe(r, docs)}</div></div>
                <div className="row">
                  <button className="btn btn-sm" onClick={() => save.mutate({ ...r, active: !r.active })}>{r.active ? 'Turn off' : 'Turn on'}</button>
                  <button className="btn btn-sm icon-btn" aria-label={`Delete rule ${r.name}`} onClick={() => del.mutate(r.id)}><Trash2 size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
