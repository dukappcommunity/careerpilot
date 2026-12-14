// Profile editor: the single source of truth for matching and applications. Parsed fields the AI was unsure about are
// outlined; each section is confirmed by the user. Optionally shown side by side with the original resume.
import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { Check, Plus, Trash2 } from 'lucide-react';
import { CEFR, DEGREE_LEVELS, emptyProfileData, profileDataSchema } from '@core/schemas.js';
import { useDocuments, useProfile, useSaveProfile } from '@/hooks/useProfile';
import { signedUrl } from '@/lib/supabase';
import { Field, LineSkeleton, TagInput } from '@/components/ui';
import { LEVEL_LABEL } from '@/lib/format';

const SECTIONS = ['contact', 'experience', 'education', 'skills', 'languages', 'certifications', 'publications', 'awards', 'volunteer'];

function Section({ id, title, confirmed, onConfirm, children }) {
  return (
    <section id={id} className="card stack" aria-labelledby={`${id}-h`}>
      <div className="spread">
        <h2 id={`${id}-h`} style={{ fontSize: 18 }}>{title}</h2>
        <button type="button" className="btn btn-sm" aria-pressed={confirmed} onClick={onConfirm}>{confirmed ? <><Check size={16} /> Confirmed</> : 'Confirm section'}</button>
      </div>
      {children}
    </section>
  );
}

export default function ProfileEditor({ compact = false, onDone }) {
  const { data: profile, isLoading } = useProfile();
  const { data: docs } = useDocuments();
  const save = useSaveProfile();
  const [preview, setPreview] = useState(null);
  const [confirmed, setConfirmed] = useState([]);
  const form = useForm({ resolver: zodResolver(profileDataSchema), defaultValues: emptyProfileData(), mode: 'onBlur' });
  const { register, control, handleSubmit, reset, watch, setValue, formState: { errors, isDirty } } = form;
  const exp = useFieldArray({ control, name: 'experience' });
  const edu = useFieldArray({ control, name: 'education' });
  const langs = useFieldArray({ control, name: 'languages' });
  const certs = useFieldArray({ control, name: 'certifications' });
  const awards = useFieldArray({ control, name: 'awards' });

  useEffect(() => {
    if (profile) {
      reset({ ...emptyProfileData(), ...(profile.data ?? {}) });
      setConfirmed(profile.confirmed_sections ?? []);
    }
  }, [profile, reset]);

  const resume = (docs ?? []).find((d) => d.type === 'resume' && d.is_default) ?? (docs ?? []).find((d) => d.type === 'resume');
  useEffect(() => {
    if (!compact && resume?.mime === 'application/pdf' && resume.scan_status === 'clean') signedUrl(resume.storage_key, 900).then(setPreview).catch(() => setPreview(null));
  }, [resume?.id, compact]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <LineSkeleton lines={10} />;
  const uncertain = new Set(profile?.uncertain ?? []);
  const unsure = (path) => (uncertain.has(path) ? 'uncertain' : undefined);
  const toggle = (s) => setConfirmed((c) => (c.includes(s) ? c.filter((x) => x !== s) : [...c, s]));

  const onSubmit = async (data) => {
    await save.mutateAsync({ data, headline: data.headline, summary: data.summary, confirmed_sections: confirmed, uncertain: [...uncertain].filter((p) => !confirmed.includes(p.split('.')[0])) });
    toast.success('Profile saved. Matches will update.');
    onDone?.();
  };
  const ym = { placeholder: 'YYYY-MM', pattern: '\\d{4}(-\\d{2})?', inputMode: 'numeric' };

  const editor = (
    <form className="stack" onSubmit={handleSubmit(onSubmit, () => toast.error('Some fields need a fix.'))} noValidate>
      {uncertain.size > 0 && <div className="notice notice-warn small">Fields outlined in orange were hard to read from your resume. Check them, then confirm each section.</div>}

      <Section id="contact" title="Contact and headline" confirmed={confirmed.includes('contact')} onConfirm={() => toggle('contact')}>
        <div className="form-grid">
          <Field label="Full name" htmlFor="c-name"><input id="c-name" className={`input ${unsure('contact.name') ?? ''}`} {...register('contact.name')} /></Field>
          <Field label="Email" htmlFor="c-email"><input id="c-email" type="email" className={`input ${unsure('contact.email') ?? ''}`} {...register('contact.email')} /></Field>
          <Field label="Phone (with country code)" htmlFor="c-phone" hint="e.g. +250788123456"><input id="c-phone" type="tel" className={`input ${unsure('contact.phone') ?? ''}`} {...register('contact.phone')} /></Field>
          <Field label="Location" htmlFor="c-loc"><input id="c-loc" className="input" {...register('contact.location')} /></Field>
          <Field label="Country (ISO code)" htmlFor="c-ctry" error={errors.contact?.country?.message}><input id="c-ctry" className="input" maxLength={2} {...register('contact.country', { setValueAs: (v) => (v ? v.toUpperCase() : null) })} /></Field>
          <Field label="Headline" htmlFor="c-head"><input id="c-head" className="input" placeholder="e.g. Data analyst, SQL and Python" {...register('headline')} /></Field>
        </div>
        <Field label="Summary" htmlFor="c-sum"><textarea id="c-sum" className="textarea" {...register('summary')} /></Field>
      </Section>

      <Section id="experience" title="Work history" confirmed={confirmed.includes('experience')} onConfirm={() => toggle('experience')}>
        {exp.fields.map((f, i) => (
          <fieldset key={f.id} className="card stack-sm" style={{ background: 'var(--bg)' }}>
            <legend className="sr-only">Job {i + 1}</legend>
            <div className="form-grid">
              <Field label="Title" error={errors.experience?.[i]?.title?.message}><input className={`input ${unsure(`experience.${i}.title`) ?? ''}`} {...register(`experience.${i}.title`)} /></Field>
              <Field label="Employer" error={errors.experience?.[i]?.employer?.message}><input className={`input ${unsure(`experience.${i}.employer`) ?? ''}`} {...register(`experience.${i}.employer`)} /></Field>
              <Field label="Start" error={errors.experience?.[i]?.start_date?.message}><input className={`input ${unsure(`experience.${i}.start_date`) ?? ''}`} {...ym} {...register(`experience.${i}.start_date`, { setValueAs: (v) => v || null })} /></Field>
              <Field label="End" error={errors.experience?.[i]?.end_date?.message}><input className={`input ${unsure(`experience.${i}.end_date`) ?? ''}`} {...ym} disabled={watch(`experience.${i}.current`)} {...register(`experience.${i}.end_date`, { setValueAs: (v) => v || null })} /></Field>
              <label className="checkbox"><input type="checkbox" {...register(`experience.${i}.current`)} /> I work here now</label>
              <Field label="Location"><input className="input" {...register(`experience.${i}.location`)} /></Field>
            </div>
            <Field label="Achievements (one per line)">
              <textarea className="textarea" value={(watch(`experience.${i}.achievements`) ?? []).join('\n')} onChange={(e) => setValue(`experience.${i}.achievements`, e.target.value.split('\n').map((x) => x.trim()).filter(Boolean), { shouldDirty: true })} />
            </Field>
            <button type="button" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => exp.remove(i)}><Trash2 size={16} /> Remove</button>
          </fieldset>
        ))}
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => exp.append({ employer: '', title: '', start_date: null, end_date: null, current: false, location: null, achievements: [] })}><Plus size={16} /> Add a job</button>
      </Section>

      <Section id="education" title="Education" confirmed={confirmed.includes('education')} onConfirm={() => toggle('education')}>
        {edu.fields.map((f, i) => (
          <fieldset key={f.id} className="card form-grid" style={{ background: 'var(--bg)' }}>
            <legend className="sr-only">Education {i + 1}</legend>
            <Field label="Institution" error={errors.education?.[i]?.institution?.message}><input className={`input ${unsure(`education.${i}.institution`) ?? ''}`} {...register(`education.${i}.institution`)} /></Field>
            <Field label="Level"><select className={`select ${unsure(`education.${i}.level`) ?? ''}`} {...register(`education.${i}.level`, { setValueAs: (v) => v || null })}><option value="">Choose</option>{DEGREE_LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}</select></Field>
            <Field label="Degree"><input className="input" {...register(`education.${i}.degree`)} /></Field>
            <Field label="Field of study"><input className="input" {...register(`education.${i}.field`)} /></Field>
            <Field label="Start"><input className="input" {...ym} {...register(`education.${i}.start_date`, { setValueAs: (v) => v || null })} /></Field>
            <Field label="End"><input className="input" {...ym} {...register(`education.${i}.end_date`, { setValueAs: (v) => v || null })} /></Field>
            <Field label="Grade / GPA"><input className={`input ${unsure(`education.${i}.grade`) ?? ''}`} {...register(`education.${i}.grade`)} /></Field>
            <Field label="Honours"><input className="input" {...register(`education.${i}.honours`)} /></Field>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => edu.remove(i)}><Trash2 size={16} /> Remove</button>
          </fieldset>
        ))}
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => edu.append({ institution: '', degree: null, level: null, field: null, start_date: null, end_date: null, grade: null, honours: null })}><Plus size={16} /> Add education</button>
      </Section>

      <Section id="skills" title="Skills" confirmed={confirmed.includes('skills')} onConfirm={() => toggle('skills')}>
        <TagInput id="skills-input" placeholder="Type a skill and press Enter" value={(watch('skills') ?? []).map((s) => s.name)} onChange={(names) => setValue('skills', names.map((n) => (watch('skills') ?? []).find((s) => s.name === n) ?? { name: n, level: null }), { shouldDirty: true })} />
        <Field label="Interests (used for matching)"><TagInput value={watch('interests') ?? []} onChange={(v) => setValue('interests', v, { shouldDirty: true })} placeholder="e.g. climate, fintech, public health" /></Field>
      </Section>

      <Section id="languages" title="Languages" confirmed={confirmed.includes('languages')} onConfirm={() => toggle('languages')}>
        {langs.fields.map((f, i) => (
          <div key={f.id} className="row">
            <input className="input" style={{ maxWidth: 220 }} aria-label="Language" {...register(`languages.${i}.name`)} />
            <select className="select" style={{ maxWidth: 160 }} aria-label="Level (CEFR)" {...register(`languages.${i}.cefr`, { setValueAs: (v) => v || null })}><option value="">Level</option>{CEFR.map((c) => <option key={c}>{c}</option>)}</select>
            <button type="button" className="btn btn-ghost icon-btn" aria-label="Remove language" onClick={() => langs.remove(i)}><Trash2 size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => langs.append({ name: '', cefr: null })}><Plus size={16} /> Add language</button>
      </Section>

      {!compact && (
        <>
          <Section id="certifications" title="Certifications" confirmed={confirmed.includes('certifications')} onConfirm={() => toggle('certifications')}>
            {certs.fields.map((f, i) => (
              <div key={f.id} className="form-grid">
                <input className="input" aria-label="Certification" placeholder="Name" {...register(`certifications.${i}.name`)} />
                <input className="input" aria-label="Issuer" placeholder="Issuer" {...register(`certifications.${i}.issuer`)} />
                <input className="input" aria-label="Date" {...ym} {...register(`certifications.${i}.date`, { setValueAs: (v) => v || null })} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => certs.remove(i)}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => certs.append({ name: '', issuer: null, date: null, expires: null })}><Plus size={16} /> Add certification</button>
          </Section>
          <Section id="awards" title="Awards" confirmed={confirmed.includes('awards')} onConfirm={() => toggle('awards')}>
            {awards.fields.map((f, i) => (
              <div key={f.id} className="form-grid">
                <input className="input" aria-label="Award" placeholder="Award" {...register(`awards.${i}.title`)} />
                <input className="input" aria-label="Year" placeholder="Year" {...register(`awards.${i}.year`)} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => awards.remove(i)}>Remove</button>
              </div>
            ))}
            <button type="button" className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => awards.append({ title: '', issuer: null, year: null })}><Plus size={16} /> Add award</button>
          </Section>
        </>
      )}

      <div className="row" style={{ position: 'sticky', bottom: 12, background: 'var(--bg)', padding: 8, borderRadius: 999 }}>
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save profile'}</button>
        <span className="small muted">{confirmed.length} of {SECTIONS.length} sections confirmed{isDirty ? ' · unsaved changes' : ''}</span>
      </div>
    </form>
  );

  if (!preview) return editor;
  return (
    <div className="side-by-side">
      <div className="stack-sm" style={{ position: 'sticky', top: 16 }}>
        <h2 style={{ fontSize: 16 }}>Your original resume</h2>
        <iframe title="Original resume" src={preview} sandbox="allow-same-origin" />
      </div>
      {editor}
    </div>
  );
}
