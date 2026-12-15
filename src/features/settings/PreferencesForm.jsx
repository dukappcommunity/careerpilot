import { useEffect } from 'react';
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
      <div className="row">
        {options.map(([v, l]) => (
          <button type="button" key={v} className="pill" aria-pressed={(field.value ?? []).includes(v)} onClick={() => field.onChange((field.value ?? []).includes(v) ? field.value.filter((x) => x !== v) : [...(field.value ?? []), v])}>{l}</button>
        ))}
      </div>
    )} />
  );
}

function Tags({ control, name, ...rest }) {
  return <Controller control={control} name={name} render={({ field }) => <TagInput value={field.value ?? []} onChange={field.onChange} {...rest} />} />;
}

export default function PreferencesForm({ onSaved }) {
  const { data, isLoading } = usePreferences();
  const save = useSavePreferences();
  const { register, control, handleSubmit, reset, watch, formState: { errors } } = useForm({ resolver: zodResolver(preferencesSchema) });
  useEffect(() => {
    if (data) reset(preferencesSchema.parse({ wants_jobs: data.wants_jobs, wants_scholarships: data.wants_scholarships, job: data.job, scholarship: data.scholarship, work_authorization: data.work_authorization, interests: data.interests, match_threshold: data.match_threshold }));
  }, [data, reset]);
  if (isLoading || !data) return <LineSkeleton lines={8} />;
  const onSubmit = async (v) => {
    await save.mutateAsync(v);
    onSaved?.();
  };
  return (
    <form className="stack" onSubmit={handleSubmit(onSubmit)} noValidate>
      <div className="row">
        <label className="checkbox"><input type="checkbox" {...register('wants_jobs')} /> Remote jobs</label>
        <label className="checkbox"><input type="checkbox" {...register('wants_scholarships')} /> Scholarships</label>
      </div>

      {watch('wants_jobs') && (
        <fieldset className="card stack">
          <legend>Jobs</legend>
          <Field label="Target job titles"><Tags control={control} name="job.target_titles" placeholder="e.g. Data analyst" /></Field>
          <Field label="Seniority"><Checks control={control} name="job.seniority" options={SENIORITY.map((s) => [s, s[0].toUpperCase() + s.slice(1)])} /></Field>
          <Field label="Employment type"><Checks control={control} name="job.employment_types" options={EMPLOYMENT_TYPES.map((e) => [e, EMPLOYMENT_LABEL[e]])} /></Field>
          <Field label="Fields"><Checks control={control} name="job.categories" options={CATEGORIES.filter((c) => c !== 'scholarships').map((c) => [c, CATEGORY_LABEL[c]])} /></Field>
          <label className="checkbox"><input type="checkbox" {...register('job.remote_only')} /> Remote only</label>
          <div className="form-grid">
            <Field label="Minimum pay" error={errors.job?.min_salary?.message}><input className="input" type="number" min="0" {...register('job.min_salary', { setValueAs: num })} /></Field>
            <div className="row">
              <Field label="Currency"><input className="input" maxLength={3} style={{ width: 90 }} {...register('job.salary_currency', { setValueAs: (v) => (v ?? '').toUpperCase() })} /></Field>
              <Field label="Per"><select className="select" {...register('job.salary_period')}><option value="hour">hour</option><option value="month">month</option><option value="year">year</option></select></Field>
            </div>
          </div>
          <Field label="Time zones you can work in" hint="e.g. UTC+1, UTC+2, UTC+3"><Tags control={control} name="job.acceptable_timezones" placeholder="UTC+2" transform={(s) => s.toUpperCase().replace(/^(\+|-)/, 'UTC$1')} /></Field>
          <Field label="Companies to exclude"><Tags control={control} name="job.excluded_companies" /></Field>
          <Field label="Must-haves (listings that fail these are never shown)"><Checks control={control} name="job.must_have" options={MUST} /></Field>
        </fieldset>
      )}

      {watch('wants_scholarships') && (
        <fieldset className="card stack">
          <legend>Scholarships</legend>
          <Field label="Degree level"><Checks control={control} name="scholarship.degree_levels" options={DEGREE_LEVELS.filter((l) => !['secondary', 'other'].includes(l)).map((l) => [l, LEVEL_LABEL[l]])} /></Field>
          <Field label="Fields of study"><Tags control={control} name="scholarship.fields" placeholder="e.g. public health" /></Field>
          <Field label="Preferred host countries (ISO codes)"><Tags control={control} name="scholarship.countries" placeholder="GB, DE, CA" transform={upper2} /></Field>
          <Field label="Your citizenship(s) (ISO codes)"><Tags control={control} name="scholarship.citizenships" placeholder="RW" transform={upper2} /></Field>
          <div className="form-grid">
            <Field label="Country of residence"><input className="input" maxLength={2} {...register('scholarship.residence_country', { setValueAs: (v) => (v ? v.toUpperCase() : null) })} /></Field>
            <Field label="Birth year (for age limits)"><input className="input" type="number" {...register('scholarship.birth_year', { setValueAs: num })} /></Field>
            <Field label="Start term"><input className="input" placeholder="e.g. Sept 2027" {...register('scholarship.start_term', { setValueAs: (v) => v || null })} /></Field>
            <Field label="GPA / grade (0–5)"><input className="input" type="number" step="0.01" {...register('scholarship.gpa', { setValueAs: num })} /></Field>
            {['ielts', 'toefl', 'gre', 'gmat'].map((t) => (
              <Field key={t} label={t.toUpperCase()} error={errors.scholarship?.test_scores?.[t]?.message}><input className="input" type="number" step="0.5" {...register(`scholarship.test_scores.${t}`, { setValueAs: num })} /></Field>
            ))}
          </div>
          <label className="checkbox"><input type="checkbox" {...register('scholarship.fully_funded_only')} /> Fully funded only</label>
        </fieldset>
      )}

      <fieldset className="card stack">
        <legend>Work authorisation (used only to filter listings)</legend>
        <Field label="Countries where you can legally work (ISO codes)"><Tags control={control} name="work_authorization.authorized_countries" placeholder="RW" transform={upper2} /></Field>
        <label className="checkbox"><input type="checkbox" {...register('work_authorization.needs_sponsorship')} /> I need visa sponsorship for on-site roles</label>
      </fieldset>

      <Field label="Interests"><Tags control={control} name="interests" placeholder="e.g. climate, fintech" /></Field>
      <Field label={`Notify me about matches scoring at least ${watch('match_threshold') ?? 70}`}><input type="range" min="50" max="95" step="5" {...register('match_threshold', { valueAsNumber: true })} aria-valuetext={`${watch('match_threshold')} points`} /></Field>
      {Object.keys(errors).length > 0 && <p role="alert" className="error-text">Some answers need fixing. Check the fields marked above.</p>}
      <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save preferences'}</button>
    </form>
  );
}
