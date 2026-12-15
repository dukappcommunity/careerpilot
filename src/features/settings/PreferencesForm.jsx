import { useEffect } from 'react';
import { Bell, BookOpen, Briefcase, Check, Globe, GraduationCap, Heart, IdCard, ShieldOff, Target, Wallet } from 'lucide-react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CATEGORIES, DEGREE_LEVELS, EMPLOYMENT_TYPES, SENIORITY, preferencesSchema } from '@core/schemas.js';
import { usePreferences, useSavePreferences } from '@/hooks/useProfile';
import { Field, LineSkeleton, TagInput } from '@/components/ui';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL } from '@/lib/format';

const upper2 = (s) => s.toUpperCase().slice(0, 2);
// Empty number inputs mean "not given". Stored values arrive as null, and Number(null) would be 0.
const num = (v) => (v === '' || v == null ? null : Number(v));
const MUST = [['remote_only', 'Remote only'], ['min_salary', 'Minimum pay'], ['employment_type', 'Employment type'], ['excluded_companies', 'Excluded companies'], ['timezone', 'Time zones']];

function Checks({ control, name, options }) {
  return (
    <Controller control={control} name={name} render={({ field }) => (
      <div className="choice-chips">
        {options.map(([v, l]) => {
          const on = (field.value ?? []).includes(v);
          return (
            <button type="button" key={v} className="choice-chip" aria-pressed={on} onClick={() => field.onChange(on ? field.value.filter((x) => x !== v) : [...(field.value ?? []), v])}>
              {on && <Check size={14} strokeWidth={3} aria-hidden="true" />}{l}
            </button>
          );
        })}
      </div>
    )} />
  );
}

function Tags({ control, name, ...rest }) {
  return <Controller control={control} name={name} render={({ field }) => <TagInput value={field.value ?? []} onChange={field.onChange} {...rest} />} />;
}

/** A titled group of preferences with an icon. */
function Group({ icon: Icon, tone = 'sky', title, hint, children }) {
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
function Toggle({ label, hint, ...input }) {
  return (
    <label className="pf-toggle">
      <span><span className="pf-toggle__label">{label}</span>{hint && <span className="hint" style={{ display: 'block' }}>{hint}</span>}</span>
      <input type="checkbox" role="switch" {...input} />
    </label>
  );
}

export default function PreferencesForm({ onSaved, submitLabel = 'Save preferences' }) {
  const { data, isLoading } = usePreferences();
  const save = useSavePreferences();
  const { register, control, handleSubmit, reset, watch, formState: { errors, isDirty } } = useForm({ resolver: zodResolver(preferencesSchema) });
  useEffect(() => {
    if (data) reset(preferencesSchema.parse({ wants_jobs: data.wants_jobs, wants_scholarships: data.wants_scholarships, job: data.job, scholarship: data.scholarship, work_authorization: data.work_authorization, interests: data.interests, match_threshold: data.match_threshold }));
  }, [data, reset]);
  if (isLoading || !data) return <LineSkeleton lines={8} />;
  const onSubmit = async (v) => {
    await save.mutateAsync(v);
    onSaved?.();
  };
  const wantsJobs = watch('wants_jobs');
  const wantsScholarships = watch('wants_scholarships');
  const threshold = watch('match_threshold') ?? 70;
  const scoreErrors = errors.scholarship?.test_scores ?? {};
  return (
    <form className="stack pf" onSubmit={handleSubmit(onSubmit)} noValidate>
      <fieldset className="pf-kinds">
        <legend className="pf-legend">I'm looking for</legend>
        <label className="pf-kind">
          <input type="checkbox" {...register('wants_jobs')} />
          <span className="pf-kind__icon" style={{ background: 'var(--peach)' }} aria-hidden="true"><Briefcase size={20} /></span>
          <span><strong>Remote jobs</strong><span className="hint" style={{ display: 'block' }}>Full-time, part-time and contract roles</span></span>
        </label>
        <label className="pf-kind">
          <input type="checkbox" {...register('wants_scholarships')} />
          <span className="pf-kind__icon" style={{ background: 'var(--pink)' }} aria-hidden="true"><GraduationCap size={20} /></span>
          <span><strong>Scholarships</strong><span className="hint" style={{ display: 'block' }}>Funded bachelor's, master's and PhD places</span></span>
        </label>
      </fieldset>

      {wantsJobs && (
        <div className="pf-card stack">
          <h2 className="pf-card__title">Jobs</h2>
          <Group icon={Target} title="The roles you want" hint="Leave anything empty to keep it open.">
            <Field label="Job titles"><Tags control={control} name="job.target_titles" placeholder="e.g. Data analyst, press Enter" /></Field>
            <Field label="Seniority"><Checks control={control} name="job.seniority" options={SENIORITY.map((s) => [s, s[0].toUpperCase() + s.slice(1)])} /></Field>
            <Field label="Employment type"><Checks control={control} name="job.employment_types" options={EMPLOYMENT_TYPES.map((e) => [e, EMPLOYMENT_LABEL[e]])} /></Field>
            <Field label="Fields"><Checks control={control} name="job.categories" options={CATEGORIES.filter((c) => c !== 'scholarships').map((c) => [c, CATEGORY_LABEL[c]])} /></Field>
          </Group>
          <Group icon={Wallet} tone="mint" title="Pay and working hours">
            <Toggle label="Remote only" hint="Hide hybrid and on-site roles." {...register('job.remote_only')} />
            <div className="pf-pay">
              <Field label="Minimum pay" error={errors.job?.min_salary?.message}><input className="input" type="number" min="0" inputMode="numeric" placeholder="Any" {...register('job.min_salary', { setValueAs: num })} /></Field>
              <Field label="Currency"><input className="input" maxLength={3} {...register('job.salary_currency', { setValueAs: (v) => (v ?? '').toUpperCase() })} /></Field>
              <Field label="Per"><select className="select" {...register('job.salary_period')}><option value="hour">hour</option><option value="month">month</option><option value="year">year</option></select></Field>
            </div>
            <Field label="Time zones you can work in" hint="e.g. UTC+1, UTC+2, UTC+3"><Tags control={control} name="job.acceptable_timezones" placeholder="UTC+2" transform={(s) => s.toUpperCase().replace(/^(\+|-)/, 'UTC$1')} /></Field>
          </Group>
          <Group icon={ShieldOff} tone="lavender" title="Deal-breakers" hint="Listings that fail a must-have are never shown to you.">
            <Field label="Companies to exclude"><Tags control={control} name="job.excluded_companies" placeholder="Company name, press Enter" /></Field>
            <Field label="Must-haves"><Checks control={control} name="job.must_have" options={MUST} /></Field>
          </Group>
        </div>
      )}

      {wantsScholarships && (
        <div className="pf-card stack">
          <h2 className="pf-card__title">Scholarships</h2>
          <Group icon={BookOpen} tone="pink" title="What you want to study">
            <Field label="Degree level"><Checks control={control} name="scholarship.degree_levels" options={DEGREE_LEVELS.filter((l) => !['secondary', 'other'].includes(l)).map((l) => [l, LEVEL_LABEL[l]])} /></Field>
            <Field label="Fields of study"><Tags control={control} name="scholarship.fields" placeholder="e.g. public health" /></Field>
            <div className="form-grid">
              <Field label="Preferred host countries (ISO codes)"><Tags control={control} name="scholarship.countries" placeholder="GB, DE, CA" transform={upper2} /></Field>
              <Field label="Start term"><input className="input" placeholder="e.g. Sept 2027" {...register('scholarship.start_term', { setValueAs: (v) => v || null })} /></Field>
            </div>
            <Toggle label="Fully funded only" hint="Hide partially funded places." {...register('scholarship.fully_funded_only')} />
          </Group>
          <Group icon={IdCard} tone="slate" title="Eligibility" hint="Used only to check scholarship rules, never shared.">
            <div className="form-grid">
              <Field label="Your citizenship(s) (ISO codes)"><Tags control={control} name="scholarship.citizenships" placeholder="RW" transform={upper2} /></Field>
              <Field label="Country of residence"><input className="input" maxLength={2} placeholder="RW" {...register('scholarship.residence_country', { setValueAs: (v) => (v ? v.toUpperCase() : null) })} /></Field>
              <Field label="Birth year (for age limits)"><input className="input" type="number" inputMode="numeric" {...register('scholarship.birth_year', { setValueAs: num })} /></Field>
              <Field label="GPA / grade (0–5)"><input className="input" type="number" step="0.01" {...register('scholarship.gpa', { setValueAs: num })} /></Field>
            </div>
            <details className="pf-more" open={Object.keys(scoreErrors).length > 0 || undefined}>
              <summary>Test scores (optional)</summary>
              <div className="pf-scores">
                {['ielts', 'toefl', 'gre', 'gmat'].map((t) => (
                  <Field key={t} label={t.toUpperCase()} error={scoreErrors[t]?.message}><input className="input" type="number" step="0.5" {...register(`scholarship.test_scores.${t}`, { setValueAs: num })} /></Field>
                ))}
              </div>
            </details>
          </Group>
        </div>
      )}

      <div className="pf-card stack">
        <h2 className="pf-card__title">For every match</h2>
        <Group icon={Globe} tone="sky" title="Where you can legally work" hint="Used only to filter listings.">
          <Field label="Countries (ISO codes)"><Tags control={control} name="work_authorization.authorized_countries" placeholder="RW" transform={upper2} /></Field>
          <Toggle label="I need visa sponsorship for on-site roles" {...register('work_authorization.needs_sponsorship')} />
        </Group>
        <Group icon={Heart} tone="peach" title="Interests" hint="Topics you care about; they nudge matches up.">
          <Tags control={control} name="interests" placeholder="e.g. climate, fintech" />
        </Group>
        <Group icon={Bell} tone="mint" title="How picky should we be?">
          <div className="pf-range">
            <div className="spread"><label htmlFor="pf-threshold" className="pf-toggle__label">Tell me about matches scoring at least</label><output htmlFor="pf-threshold" className="pf-range__value">{threshold}</output></div>
            <input id="pf-threshold" type="range" min="50" max="95" step="5" {...register('match_threshold', { valueAsNumber: true })} aria-valuetext={`${threshold} points`} />
            <div className="spread hint"><span>More matches</span><span>Only the best</span></div>
          </div>
        </Group>
      </div>

      <div className="pe-bar">
        <div className="pe-bar__progress">
          {Object.keys(errors).length > 0
            ? <p role="alert" className="error-text" style={{ margin: 0 }}>Some answers need fixing. Check the fields marked above.</p>
            : <span className="small">{!wantsJobs && !wantsScholarships ? 'Choose jobs, scholarships or both.' : isDirty ? 'You have unsaved changes.' : 'You can change these at any time.'}</span>}
        </div>
        <button className="btn btn-primary" disabled={save.isPending || (!wantsJobs && !wantsScholarships)}>{save.isPending ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );
}
