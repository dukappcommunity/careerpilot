// Profile editor: the single source of truth for matching and applications. Parsed fields the AI was unsure about are
// outlined; each section is confirmed by the user. Optionally shown side by side with the original resume.
import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from '@/lib/toast';
import { Award, BadgeCheck, Briefcase, Check, ChevronDown, GraduationCap, Languages, Plus, Sparkles, Trash2, UserRound } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { CEFR, DEGREE_LEVELS, emptyProfileData, profileDataSchema } from '@core/schemas.js';
import { useDocuments, useProfile, useSaveProfile } from '@/hooks/useProfile';
import { signedUrl } from '@/lib/supabase';
import { Field, LineSkeleton, TagInput } from '@/components/ui';
import { LEVEL_LABEL } from '@/lib/format';

const SECTIONS = ['contact', 'experience', 'education', 'skills', 'languages', 'certifications', 'publications', 'awards', 'volunteer'];
const META = {
  contact: ['Contact and headline', UserRound],
  experience: ['Work history', Briefcase],
  education: ['Education', GraduationCap],
  skills: ['Skills and interests', Sparkles],
  languages: ['Languages', Languages],
  certifications: ['Certifications', BadgeCheck],
  awards: ['Awards', Award],
};
const plural = (n, one, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : null);

/** Collapsible section card: icon, one-line summary, status, and a "Looks right" confirmation toggle. */
function Section({ id, summary, confirmed, onConfirm, open, onToggle, children }) {
  const [title, Icon] = META[id];
  return (
    <section id={id} className="pe-section" data-confirmed={confirmed} aria-labelledby={`${id}-h`}>
      <div className="pe-section__head">
        <button type="button" className="pe-section__toggle" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
          <span className="pe-section__icon" aria-hidden="true"><Icon size={18} /></span>
          <span className="pe-section__titles">
            <h2 id={`${id}-h`} className="pe-section__title">{title}</h2>
            <span className="pe-section__summary">{summary || 'Nothing added yet'}</span>
          </span>
          <ChevronDown size={18} className="pe-section__chev" aria-hidden="true" />
        </button>
        <button type="button" className="pe-confirm" aria-pressed={confirmed} onClick={onConfirm}>
          <Check size={14} strokeWidth={3} aria-hidden="true" /> {confirmed ? 'Confirmed' : 'Looks right'}<span className="sr-only">: {title}</span>
        </button>
      </div>
      <div id={`${id}-body`} className="pe-section__body stack" hidden={!open}>{children}</div>
    </section>
  );
}

/** Dashed call-to-action shown when a list is empty, or a plain add button after the first entry. */
function AddButton({ empty, children, onClick }) {
  return <button type="button" className={empty ? 'pe-empty' : 'btn btn-sm'} style={empty ? undefined : { alignSelf: 'flex-start' }} onClick={onClick}><Plus size={16} aria-hidden="true" /> {children}</button>;
}

export default function ProfileEditor({ compact = false, onDone, submitLabel = 'Save profile' }) {
  const { user, session } = useAuth();
  const { data: profile, isLoading } = useProfile();
  const [closed, setClosed] = useState([]);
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
      const data = { ...emptyProfileData(), ...(profile.data ?? {}) };
      // Start from what the account already knows (never overwrites anything the user or the resume gave).
      data.contact = { ...data.contact, name: data.contact?.name || user?.full_name || '', email: data.contact?.email || session?.user?.email || '' };
      reset(data);
      setConfirmed(profile.confirmed_sections ?? []);
    }
  }, [profile, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  const resume = (docs ?? []).find((d) => d.type === 'resume' && d.is_default) ?? (docs ?? []).find((d) => d.type === 'resume');
  useEffect(() => {
    if (!compact && resume?.mime === 'application/pdf' && resume.scan_status === 'clean') signedUrl(resume.storage_key, 900).then(setPreview).catch(() => setPreview(null));
  }, [resume?.id, compact]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <LineSkeleton lines={10} />;
  const uncertain = new Set(profile?.uncertain ?? []);
  const unsure = (path) => (uncertain.has(path) ? 'uncertain' : undefined);
  const toggle = (s) => {
    const now = !confirmed.includes(s);
    setConfirmed((c) => (now ? [...c, s] : c.filter((x) => x !== s)));
    if (now) setClosed((c) => [...new Set([...c, s])]); // confirmed sections fold away to keep the page short
  };
  const sectionProps = (id) => ({ id, confirmed: confirmed.includes(id), onConfirm: () => toggle(id), open: !closed.includes(id), onToggle: () => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id])) });
  const v = watch();
  const shown = SECTIONS.filter((x) => META[x] && (!compact || !['certifications', 'awards'].includes(x)));
  const done = shown.filter((x) => confirmed.includes(x)).length;
  const summaries = {
    contact: [v.contact?.name, v.headline].filter(Boolean).join(' · '),
    experience: v.experience?.length ? [plural(v.experience.length, 'job'), v.experience[0]?.title].filter(Boolean).join(' · latest: ') : null,
    education: v.education?.length ? [plural(v.education.length, 'entry', 'entries'), v.education[0]?.institution].filter(Boolean).join(' · ') : null,
    skills: [plural(v.skills?.length, 'skill'), plural(v.interests?.length, 'interest')].filter(Boolean).join(' · '),
    languages: (v.languages ?? []).map((l) => [l.name, l.cefr].filter(Boolean).join(' ')).filter(Boolean).join(', '),
    certifications: plural(v.certifications?.length, 'certification'),
    awards: plural(v.awards?.length, 'award'),
  };

  const onSubmit = async (data) => {
    await save.mutateAsync({ data, headline: data.headline, summary: data.summary, confirmed_sections: confirmed, uncertain: [...uncertain].filter((p) => !confirmed.includes(p.split('.')[0])) });
    toast.success('Profile saved. Matches will update.');
    onDone?.();
  };
  const ym = { placeholder: 'YYYY-MM', pattern: '\\d{4}(-\\d{2})?', inputMode: 'numeric' };

  const editor = (
    <form className="stack pe" onSubmit={handleSubmit(onSubmit, () => toast.error('Some fields need a fix.'))} noValidate>
      <nav className="pe-map" aria-label="Profile sections">
        {shown.map((id) => (
          <a key={id} href={`#${id}`} className="pe-map__chip" data-confirmed={confirmed.includes(id)} onClick={() => setClosed((c) => c.filter((x) => x !== id))}>
            {confirmed.includes(id) && <Check size={12} strokeWidth={3} aria-hidden="true" />}{META[id][0].split(' and ')[0]}<span className="sr-only">{confirmed.includes(id) ? ' (confirmed)' : ''}</span>
          </a>
        ))}
      </nav>
      {uncertain.size > 0 && <div className="notice notice-warn small">Fields outlined in orange were hard to read from your resume. Check them, then confirm each section.</div>}

      <Section {...sectionProps('contact')} summary={summaries.contact}>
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

      <Section {...sectionProps('experience')} summary={summaries.experience}>
        {exp.fields.map((f, i) => (
          <fieldset key={f.id} className="pe-entry stack-sm">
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
        <AddButton empty={!exp.fields.length} onClick={() => exp.append({ employer: '', title: '', start_date: null, end_date: null, current: false, location: null, achievements: [] })}>{exp.fields.length ? 'Add another job' : 'Add your first job'}</AddButton>
      </Section>

      <Section {...sectionProps('education')} summary={summaries.education}>
        {edu.fields.map((f, i) => (
          <fieldset key={f.id} className="pe-entry form-grid">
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
        <AddButton empty={!edu.fields.length} onClick={() => edu.append({ institution: '', degree: null, level: null, field: null, start_date: null, end_date: null, grade: null, honours: null })}>{edu.fields.length ? 'Add more education' : 'Add your education'}</AddButton>
      </Section>

      <Section {...sectionProps('skills')} summary={summaries.skills}>
        <TagInput id="skills-input" placeholder="Type a skill and press Enter" value={(watch('skills') ?? []).map((s) => s.name)} onChange={(names) => setValue('skills', names.map((n) => (watch('skills') ?? []).find((s) => s.name === n) ?? { name: n, level: null }), { shouldDirty: true })} />
        <Field label="Interests (used for matching)"><TagInput value={watch('interests') ?? []} onChange={(v) => setValue('interests', v, { shouldDirty: true })} placeholder="e.g. climate, fintech, public health" /></Field>
      </Section>

      <Section {...sectionProps('languages')} summary={summaries.languages}>
        {langs.fields.map((f, i) => (
          <div key={f.id} className="row">
            <input className="input" style={{ maxWidth: 220 }} aria-label="Language" {...register(`languages.${i}.name`)} />
            <select className="select" style={{ maxWidth: 160 }} aria-label="Level (CEFR)" {...register(`languages.${i}.cefr`, { setValueAs: (v) => v || null })}><option value="">Level</option>{CEFR.map((c) => <option key={c}>{c}</option>)}</select>
            <button type="button" className="btn btn-ghost icon-btn" aria-label="Remove language" onClick={() => langs.remove(i)}><Trash2 size={16} /></button>
          </div>
        ))}
        <AddButton empty={!langs.fields.length} onClick={() => langs.append({ name: '', cefr: null })}>{langs.fields.length ? 'Add another language' : 'Add a language you speak'}</AddButton>
      </Section>

      {!compact && (
        <>
          <Section {...sectionProps('certifications')} summary={summaries.certifications}>
            {certs.fields.map((f, i) => (
              <fieldset key={f.id} className="pe-item">
                <legend className="sr-only">Certification {i + 1}</legend>
                <div className="pe-item__fields">
                  <div className="pe-item__wide"><Field label="Certification" htmlFor={`cert-${i}-name`} error={errors.certifications?.[i]?.name?.message}><input id={`cert-${i}-name`} className="input" placeholder="e.g. Fundamentals of Digital Marketing" {...register(`certifications.${i}.name`)} /></Field></div>
                  <Field label="Issued by" htmlFor={`cert-${i}-issuer`}><input id={`cert-${i}-issuer`} className="input" placeholder="e.g. Google" {...register(`certifications.${i}.issuer`)} /></Field>
                  <Field label="Issued" htmlFor={`cert-${i}-date`} error={errors.certifications?.[i]?.date?.message}><input id={`cert-${i}-date`} className="input" {...ym} {...register(`certifications.${i}.date`, { setValueAs: (v) => v || null })} /></Field>
                  <Field label="Expires" htmlFor={`cert-${i}-exp`} error={errors.certifications?.[i]?.expires?.message}><input id={`cert-${i}-exp`} className="input" {...ym} placeholder="Never" {...register(`certifications.${i}.expires`, { setValueAs: (v) => v || null })} /></Field>
                </div>
                <button type="button" className="btn btn-ghost icon-btn pe-item__remove" aria-label={`Remove certification ${i + 1}`} onClick={() => certs.remove(i)}><Trash2 size={16} /></button>
              </fieldset>
            ))}
            <AddButton empty={!certs.fields.length} onClick={() => certs.append({ name: '', issuer: null, date: null, expires: null })}>Add a certification</AddButton>
          </Section>
          <Section {...sectionProps('awards')} summary={summaries.awards}>
            {awards.fields.map((f, i) => (
              <fieldset key={f.id} className="pe-item">
                <legend className="sr-only">Award {i + 1}</legend>
                <div className="pe-item__fields pe-item__fields--two">
                  <div className="pe-item__wide"><Field label="Award" htmlFor={`award-${i}-title`} error={errors.awards?.[i]?.title?.message}><input id={`award-${i}-title`} className="input" placeholder="e.g. Employee of the Year" {...register(`awards.${i}.title`)} /></Field></div>
                  <Field label="Given by" htmlFor={`award-${i}-issuer`}><input id={`award-${i}-issuer`} className="input" placeholder="Organization" {...register(`awards.${i}.issuer`, { setValueAs: (v) => v || null })} /></Field>
                  <Field label="Year" htmlFor={`award-${i}-year`}><input id={`award-${i}-year`} className="input" placeholder="YYYY" inputMode="numeric" maxLength={4} {...register(`awards.${i}.year`, { setValueAs: (v) => v || null })} /></Field>
                </div>
                <button type="button" className="btn btn-ghost icon-btn pe-item__remove" aria-label={`Remove award ${i + 1}`} onClick={() => awards.remove(i)}><Trash2 size={16} /></button>
              </fieldset>
            ))}
            <AddButton empty={!awards.fields.length} onClick={() => awards.append({ title: '', issuer: null, year: null })}>Add an award</AddButton>
          </Section>
        </>
      )}

      <div className="pe-bar">
        <div className="pe-bar__progress">
          <span className="small"><strong>{done} of {shown.length}</strong> sections confirmed{isDirty ? ' · unsaved changes' : ''}</span>
          <span className="pe-meter" role="progressbar" aria-label="Sections confirmed" aria-valuemin={0} aria-valuemax={shown.length} aria-valuenow={done}><span style={{ width: `${(done / shown.length) * 100}%` }} /></span>
        </div>
        <button className="btn btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : submitLabel}</button>
      </div>
    </form>
  );

  if (!preview) return editor;
  return (
    <div className="side-by-side">
      <div className="stack-sm" style={{ position: 'sticky', top: 16 }}>
        <div className="spread">
          <h2 style={{ fontSize: 16 }}>Your original resume</h2>
          <a className="link small" href={preview} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
        </div>
        {/* No sandbox: browsers refuse to show PDFs in sandboxed frames. The file is served from the storage domain
            (a different origin), so it cannot reach this page or the session either way. */}
        <iframe title="Original resume" src={preview} referrerPolicy="no-referrer" />
      </div>
      {editor}
    </div>
  );
}
