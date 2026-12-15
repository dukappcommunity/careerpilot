// Guided application page: everything prepared, a checklist the user finishes in minutes. Progress saves automatically.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { ArrowLeft, Check, CircleAlert, Clock, Download, ExternalLink, FileText, Upload, UserRound, Sparkles } from 'lucide-react';
import { buildGuidedSteps, documentChecklist } from '@core/guided.js';
import { wordCount } from '@core/text.js';
import { supabase, signedUrl, unwrap } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useApplication, useDraft, useSaveOverrides, useSetApplicationStatus } from '@/hooks/useApplications';
import { useDocuments, useReferees, useUploadDocument } from '@/hooks/useProfile';
import { CopyButton, DeadlineChip, ErrorState, LineSkeleton, ScoreBadge } from '@/components/ui';
import { fmtDate, initials } from '@/lib/format';
import TailoredResume from './TailoredResume';

function Referees({ app }) {
  const { user } = useAuth();
  const { data: referees, refetch } = useReferees();
  const { data: requests, refetch: refetchReq } = useQuery({
    queryKey: ['rec-requests', app.id],
    queryFn: async () => unwrap(await supabase.from('recommendation_requests').select('*').eq('application_id', app.id)),
  });
  const [form, setForm] = useState({ name: '', email: '', relationship: '' });
  const o = app.opportunity;
  const request = async (r) => {
    const existing = requests?.find((x) => x.referee_id === r.id);
    if (existing) unwrap(await supabase.from('recommendation_requests').update({ status: 'requested', requested_at: new Date().toISOString().slice(0, 10) }).eq('id', existing.id));
    else unwrap(await supabase.from('recommendation_requests').insert({ application_id: app.id, user_id: user.id, referee_id: r.id, status: 'requested', requested_at: new Date().toISOString().slice(0, 10) }));
    refetchReq();
  };
  // Drafted request the user sends from their own email app (nothing is sent by CareerPilot).
  const mailto = (r) => `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(`Recommendation letter request: ${o.title}`)}&body=${encodeURIComponent(`Dear ${r.name},\n\nI am applying for ${o.title} (${o.organization})${o.deadline ? `, which closes on ${fmtDate(o.deadline, user?.time_zone)}` : ''}. Would you be willing to write a recommendation letter for me?\n\nI can send you my CV and any details you need.\n\nThank you,\n${user?.full_name ?? ''}`)}`;
  return (
    <section className="dash-card" aria-labelledby="ref-h">
      <h2 id="ref-h" className="row" style={{ fontSize: 16, gap: 8 }}><UserRound size={18} aria-hidden="true" /> Recommendation letters</h2>
      <table className="table">
        <thead><tr><th>Referee</th><th>Requested</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {(referees ?? []).map((r) => {
            const req = requests?.find((x) => x.referee_id === r.id);
            return (
              <tr key={r.id}>
                <td>{r.name}<div className="small muted">{r.email}{r.relationship ? ` · ${r.relationship}` : ''}</div></td>
                <td className="small">{req?.requested_at ?? '–'}</td>
                <td>
                  <select className="select" style={{ minHeight: 36 }} aria-label={`Status for ${r.name}`} value={req?.status ?? 'not_requested'} disabled={!req}
                    onChange={async (e) => { unwrap(await supabase.from('recommendation_requests').update({ status: e.target.value }).eq('id', req.id)); refetchReq(); }}>
                    <option value="not_requested">Not requested</option><option value="requested">Requested</option><option value="received">Received</option><option value="submitted">Submitted</option>
                  </select>
                </td>
                <td><a className="btn btn-sm" href={mailto(r)} onClick={() => request(r)}>Draft request email</a></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <form className="form-grid" onSubmit={async (e) => {
        e.preventDefault();
        if (!form.name || !/\S+@\S+\.\S+/.test(form.email)) return toast.error('Add a name and a valid email.');
        unwrap(await supabase.from('referees').insert({ ...form, user_id: user.id }));
        setForm({ name: '', email: '', relationship: '' });
        refetch();
      }}>
        <input className="input" placeholder="Referee name" aria-label="Referee name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input" placeholder="Referee email" aria-label="Referee email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className="input" placeholder="Relationship (e.g. thesis supervisor)" aria-label="Relationship" value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} />
        <button className="btn btn-sm" style={{ justifySelf: 'start' }}>Add referee</button>
      </form>
    </section>
  );
}

function EssayHelper({ app }) {
  const draft = useDraft();
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const o = app.opportunity;
  return (
    <section className="dash-card" aria-labelledby="essay-h">
      <h2 id="essay-h" className="row" style={{ fontSize: 16, gap: 8 }}><Sparkles size={18} aria-hidden="true" /> Motivation letter / personal statement</h2>
      <p className="small">{o.ai_essay_policy ? <>Programme rule: <strong>{o.ai_essay_policy}</strong></> : 'Many programmes forbid AI-written essays. We give you an outline and feedback from your real background, not a finished essay.'}</p>
      <textarea className="textarea" aria-label="Your draft (optional)" placeholder="Paste your own draft for feedback (optional)" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row"><button className="btn btn-sm" disabled={draft.isPending} onClick={async () => setResult((await draft.mutateAsync({ application_id: app.id, kind: 'essay_feedback', field_key: 'essay_outline', user_draft: text || undefined })).draft)}>{draft.isPending ? 'Working…' : 'Get outline and feedback'}</button><span className="hint">{wordCount(text)} words</span></div>
      {result && <pre className="gd-answer">{result.body}</pre>}
    </section>
  );
}

export default function GuidedApplication() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: app, isLoading, error, refetch } = useApplication(id);
  const { data: documents } = useDocuments();
  const { data: notes } = useQuery({ queryKey: ['platform-notes'], staleTime: 3600_000, queryFn: async () => unwrap(await supabase.from('platform_notes').select('*')) });
  const { data: match } = useQuery({ queryKey: ['match-score', app?.opportunity_id], enabled: !!app, queryFn: async () => unwrap(await supabase.from('matches').select('score').eq('opportunity_id', app.opportunity_id).maybeSingle()) });
  const save = useSaveOverrides();
  const setStatus = useSetApplicationStatus();
  const upload = useUploadDocument();
  const [done, setDone] = useState({});
  const [confirmation, setConfirmation] = useState('');
  const timer = useRef(null);

  useEffect(() => {
    if (app) setDone(app.guided_progress?.steps ?? {});
  }, [app?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const checklist = useMemo(() => (app ? documentChecklist(app.opportunity, documents ?? [], app.resume_document_id) : []), [app, documents]);
  const guide = useMemo(() => (app ? buildGuidedSteps({ opportunity: app.opportunity, platformNotes: notes ?? [], fields: app.payload?.fields ?? [], checklist }) : null), [app, notes, checklist]);

  if (isLoading) return <LineSkeleton lines={10} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const o = app.opportunity;
  const fields = Object.fromEntries((app.payload?.fields ?? []).map((f) => [f.key, f]));

  const toggle = (stepId) => {
    const next = { ...done, [stepId]: !done[stepId] };
    setDone(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save.mutate({ application: app, progress: { ...(app.guided_progress ?? {}), steps: Object.fromEntries(guide.steps.map((s) => [s.id, !!next[s.id]])) } }), 600);
  };
  const download = async (doc) => window.open(await signedUrl(doc.storage_key), '_blank', 'noopener');
  const markSubmitted = async (e) => {
    e.preventDefault();
    await setStatus.mutateAsync({ id: app.id, status: 'submitted', confirmation: confirmation || 'Submitted on the organisation site' });
    toast.success('Marked as submitted. Good luck!');
  };

  const total = guide.steps.length;
  const completed = guide.steps.filter((st) => done[st.id]).length;
  const siteUrl = o.application_url ?? o.source_url;
  const submitted = app.status === 'submitted';

  return (
    <div className="opp">
      <Link to={`/app/applications/${app.id}`} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> Application</Link>
      <header className={`opp-hero cat-${o.category}`}>
        <div className="opp-hero__top">
          <span className="opp-hero__logo" aria-hidden="true">{initials(o.organization)}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <span className="chip">Guided application</span>
            <h1 className="opp-hero__title">{o.title}</h1>
            <p className="opp-hero__org">{o.organization}</p>
          </div>
        </div>
        <ul className="opp-hero__meta">
          <li><DeadlineChip deadline={o.deadline} /></li>
          {o.deadline && <li><Clock size={14} aria-hidden="true" /> {fmtDate(o.deadline, user?.time_zone, 'EEE d MMM yyyy, HH:mm')} your time</li>}
          {match?.score != null && <li><ScoreBadge score={match.score} /></li>}
          {guide.platform && <li>{guide.platform.platform} · about {guide.platform.minutes_to_complete} min</li>}
        </ul>
        <a className="btn btn-primary gd-hero-open" href={siteUrl} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true">Open application site <ExternalLink size={16} aria-hidden="true" /></a>
        <div className="gd-progress">
          <div className="spread"><span className="small"><strong>{completed} of {total}</strong> steps done</span>{save.isPending && <span className="small" role="status">Saving progress…</span>}</div>
          <span className="pe-meter" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed} style={{ maxWidth: 'none', background: 'color-mix(in srgb, var(--pastel-ink) 15%, transparent)' }}><span style={{ width: `${total ? (completed / total) * 100 : 0}%`, background: 'var(--pastel-ink)' }} /></span>
        </div>
      </header>

      <div className="detail">
        <div className="stack">
          <section className="dash-card" aria-labelledby="before-h">
            <h2 id="before-h" className="gd-h">Before you start</h2>
            <p className="hint">Have these ready. Download what you have; upload anything missing.</p>
            <ul className="list-plain stack-sm">
              {checklist.map((c) => (
                <li key={c.type} className="gd-doc" data-status={c.status}>
                  <span className="gd-doc__icon" aria-hidden="true">{c.status === 'ready' ? <Check size={16} strokeWidth={3} /> : c.status === 'missing' ? <CircleAlert size={16} /> : <FileText size={16} />}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <strong>{c.label}</strong>
                    <div className="hint">{c.status === 'ready' ? (c.document?.file_name ?? 'Ready') : c.status === 'missing' ? 'Missing' : `Needs update${c.reason ? `: ${c.reason}` : ''}`}</div>
                  </div>
                  {c.status === 'ready' ? <button className="btn btn-sm" onClick={() => download(c.document)}><Download size={16} aria-hidden="true" /> Download</button> : (
                    <label className="btn btn-sm btn-primary"><Upload size={16} aria-hidden="true" /> Upload<input type="file" className="sr-only" accept=".pdf,.docx,.png,.jpg" onChange={(e) => e.target.files?.[0] && upload.mutate({ file: e.target.files[0], type: c.type, parse: false })} /></label>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="dash-card" aria-labelledby="steps-h">
            <h2 id="steps-h" className="gd-h">Step by step</h2>
            {guide.platform && <p className="hint">{guide.platform.gotchas} {guide.platform.last_verified ? `Notes verified ${fmtDate(guide.platform.last_verified)}.` : 'Notes not yet verified.'}</p>}
            <ol className="gd-steps">
              {guide.steps.map((st, i) => {
                const f = st.prepared?.kind === 'answer' ? fields[st.prepared.key] : null;
                const doc = st.prepared?.kind === 'document' ? checklist.find((c) => c.type === st.prepared.key)?.document : null;
                return (
                  <li key={st.id} className="gd-step" data-done={!!done[st.id]}>
                    <label className="gd-step__check">
                      <input type="checkbox" checked={!!done[st.id]} onChange={() => toggle(st.id)} />
                      <span className="gd-step__circle" aria-hidden="true">{done[st.id] ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
                      <span className="sr-only">Step {i + 1} done</span>
                    </label>
                    <div className="gd-step__body">
                      <div className="gd-step__text">
                        <span>{st.text}</span>
                        <span className={`gd-who gd-who--${st.who === 'prepared' ? 'prep' : 'you'}`}>{st.who === 'prepared' ? 'Prepared for you' : 'You do this'}</span>
                      </div>
                      {doc && <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => download(doc)}><Download size={14} aria-hidden="true" /> {doc.file_name}</button>}
                      {f && (
                        <div className="stack-sm">
                          <pre className="gd-answer">{String(f.value)}</pre>
                          <div className="row"><CopyButton text={String(f.value)} /><span className="hint">{wordCount(String(f.value))} words · {String(f.value).length} characters{f.max_words ? ` (limit ${f.max_words} words)` : ''}</span></div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            {guide.unsure.map((u) => <p key={u} className="hint gd-unsure"><CircleAlert size={14} aria-hidden="true" /> {u}</p>)}
          </section>

          <TailoredResume listing={o} />
          {o.type === 'scholarship' && <Referees app={app} />}
          {o.type === 'scholarship' && <EssayHelper app={app} />}
        </div>

        <aside className="action-card opp-side" aria-label="Submit">
          <div className="dash-card">
            <a className="btn btn-primary opp-cta" href={siteUrl} target="_blank" rel="noopener noreferrer">Open application site <ExternalLink size={16} aria-hidden="true" /></a>
            <p className="hint">Keep this page open beside it and copy each prepared answer across.</p>
          </div>
          <section className="dash-card" aria-labelledby="sub-h">
            <h2 id="sub-h" className="gd-h">Done on the site?</h2>
            {submitted ? (
              <p className="gd-submitted"><Check size={18} aria-hidden="true" /> Submitted {fmtDate(app.submitted_at, user?.time_zone)}{app.confirmation ? ` · ${app.confirmation}` : ''}</p>
            ) : (
              <form className="stack-sm" onSubmit={markSubmitted}>
                <input className="input" placeholder="Confirmation number (optional)" aria-label="Confirmation number" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
                <button className="btn btn-primary">Mark as submitted</button>
              </form>
            )}
            <label className="gd-shot">
              <Upload size={14} aria-hidden="true" /> Add a screenshot of the confirmation (optional)
              <input type="file" className="sr-only" accept="image/*,.pdf" onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const { doc } = await upload.mutateAsync({ file, type: 'other', version_label: `Confirmation: ${o.title}`.slice(0, 80), parse: false });
                unwrap(await supabase.from('applications').update({ confirmation_document_id: doc.id }).eq('id', app.id));
                toast.success('Screenshot saved.');
              }} />
            </label>
          </section>
        </aside>
      </div>
    </div>
  );
}
