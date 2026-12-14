// Show before send: the exact fields, files and text that will be sent. Approve records the hash of THIS preview;
// the server re-computes it and refuses if anything changed since.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { ArrowLeft, FileText, Mail, Send, Sparkles } from 'lucide-react';
import { payloadHash } from '@core/approval.js';
import { wordCount } from '@core/text.js';
import { useApplication, useDraft, useReview, useSaveOverrides } from '@/hooks/useApplications';
import { useEmailAccounts } from '@/hooks/useDashboard';
import { ErrorState, LineSkeleton } from '@/components/ui';
import { STATUS_LABEL } from '@/lib/format';
import MissingItems from './MissingItems';
import TailoredResume from './TailoredResume';

function EditableField({ field, onSave }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(field.value ?? '');
  useEffect(() => setValue(field.value ?? ''), [field.value]);
  const long = field.type === 'textarea' || String(field.value ?? '').length > 120;
  const count = field.max_words ? `${wordCount(value)} / ${field.max_words} words` : field.max_chars ? `${String(value).length} / ${field.max_chars} characters` : null;
  return (
    <div>
      <dt className="spread">
        <span>{field.label}{field.required ? '' : ' (optional)'} {field.state === 'generated' && <span className="state state-generated"><Sparkles size={13} /> AI draft: check it</span>}{field.state === 'missing' && <span className="state state-missing">Missing</span>}{field.state === 'invalid' && <span className="state state-invalid">Needs a fix</span>}</span>
        {field.type !== 'file' && !editing && <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Edit</button>}
      </dt>
      {editing ? (
        <dd className="stack-sm">
          {long ? <textarea className="textarea" rows={8} value={value} onChange={(e) => setValue(e.target.value)} aria-label={field.label} /> : <input className="input" value={value} onChange={(e) => setValue(e.target.value)} aria-label={field.label} />}
          {count && <span className="hint">{count}</span>}
          <div className="row"><button className="btn btn-sm btn-primary" onClick={() => { onSave(field.key, value); setEditing(false); }}>Save</button><button className="btn btn-sm" onClick={() => setEditing(false)}>Cancel</button></div>
        </dd>
      ) : (
        <dd>{field.type === 'file' ? (field.value ? <span className="row"><FileText size={16} /> {field.value.name} <span className="muted small">{field.value.version_label} · {Math.round(field.value.size_bytes / 1024)} KB</span></span> : <span className="muted">No file</span>) : field.value ? String(field.value) : <span className="muted">Empty</span>}{count && !editing && <div className="hint">{count}</div>}</dd>
      )}
    </div>
  );
}

export default function ReviewPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: app, isLoading, error, refetch } = useApplication(id);
  const { data: accounts } = useEmailAccounts();
  const review = useReview();
  const draft = useDraft();
  const saveOverrides = useSaveOverrides();
  const [hash, setHash] = useState(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (app) payloadHash(app).then(setHash);
  }, [app]);

  if (isLoading) return <LineSkeleton lines={10} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const o = app.opportunity;
  const p = app.payload ?? {};
  const fields = (p.fields ?? []).filter((f) => !['email_subject', 'email_body'].includes(f.key));
  const meta = p.draft_meta ?? {};
  const connected = (accounts ?? []).find((a) => a.status === 'connected');
  // Without a connected mailbox, approving produces a ready-to-send copy ("Send manually") instead of sending.
  const canApprove = app.status === 'ready_for_review' && !!hash;

  const save = (key, value) => saveOverrides.mutate({ application: app, overrides: { [key]: value } });
  const act = async (action) => {
    try {
      const res = await review.mutateAsync({ application_id: app.id, action, payload_hash: action === 'approve' ? hash : undefined });
      if (res.sent) toast.success(app.route === 'email' ? 'Sent from your mailbox.' : 'Application submitted.');
      else if (action === 'approve') toast.warning(res.reason ?? 'Not sent.');
      navigate(`/app/applications/${app.id}`);
    } catch (e) {
      if (e.code === 'stale_preview') {
        toast.warning(t('review.stale'));
        refetch();
      } else toast.error(e.message);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <Link to={`/app/applications/${app.id}`} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> Application</Link>
      <header className="stack-sm">
        <h1 className="page-title">{t('review.title')}</h1>
        <p className="muted">{o.title} · {o.organization} · <strong>{STATUS_LABEL[app.status]}</strong></p>
        <p>{t('review.intro')}</p>
      </header>

      <MissingItems application={app} />

      <div className="row">
        {app.route === 'email' && <button className="btn btn-sm" onClick={() => draft.mutate({ application_id: app.id, kind: 'email' })} disabled={draft.isPending}><Sparkles size={16} /> {p.email?.body ? 'Redraft email' : 'Draft the email'}</button>}
        <button className="btn btn-sm" onClick={() => draft.mutate({ application_id: app.id, kind: 'cover_letter', field_key: 'cover_letter_text' })} disabled={draft.isPending}><Sparkles size={16} /> Draft a cover letter</button>
        {draft.isPending && <span className="small muted" role="status">Drafting from your profile…</span>}
      </div>

      <section className="preview" aria-labelledby="pv-h">
        <h2 id="pv-h" className="row" style={{ fontSize: 18 }}>{app.route === 'email' ? <Mail size={18} /> : <Send size={18} />} {app.route === 'email' ? 'Email that will be sent' : app.route === 'api' ? 'Application that will be submitted' : 'Your prepared answers'}</h2>
        <p className="small muted">Destination: <strong>{p.destination ?? '–'}</strong>{app.route === 'email' && connected ? ` · From: ${connected.address}` : ''}</p>
        <dl>
          {app.route === 'email' && (
            <>
              <EditableField field={{ ...(p.fields ?? []).find((f) => f.key === 'email_subject'), label: 'Subject', key: 'email_subject', max_chars: 250 }} onSave={save} />
              <EditableField field={{ ...(p.fields ?? []).find((f) => f.key === 'email_body'), label: 'Message', key: 'email_body', type: 'textarea', max_words: 400 }} onSave={save} />
              {(p.email?.instructions ?? []).map((i) => <p key={i.kind} className="hint">Listing instruction: {i.kind === 'pdf_only' ? 'PDF files only' : i.kind === 'subject_reference' ? `put ${i.value} in the subject` : i.value}</p>)}
            </>
          )}
          {fields.map((f) => <EditableField key={f.key} field={f} onSave={save} />)}
        </dl>
        {Object.entries(meta).map(([k, m]) => (m.warnings?.length || m.facts_used?.length) ? (
          <details key={k} className="small" style={{ marginTop: 12 }}>
            <summary>About the AI draft ({k.replace(/_/g, ' ')})</summary>
            {m.warnings?.length > 0 && <ul>{m.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {m.facts_used?.length > 0 && <p className="muted">Uses only these facts from your profile: {m.facts_used.map((f) => f.claim).join('; ')}</p>}
          </details>
        ) : null)}
      </section>

      <TailoredResume listing={o} />

      {app.route === 'email' && !connected && (
        <div className="notice notice-info">Connect your Gmail or Outlook to send from your own address, or approve to get a ready-to-send copy. <Link className="link" to="/app/settings/email">Connect a mailbox</Link></div>
      )}

      {confirming ? (
        <div className="notice notice-info" role="alertdialog" aria-labelledby="cf-h" style={{ flexDirection: 'column' }}>
          <strong id="cf-h">Send this now to {p.destination}?</strong>
          <span className="small">The approval is recorded with the time and this exact content. Any later edit needs a new approval.</span>
          <div className="row"><button className="btn btn-primary" onClick={() => act('approve')} disabled={review.isPending}>{review.isPending ? 'Sending…' : 'Yes, send it'}</button><button className="btn" onClick={() => setConfirming(false)}>Not yet</button></div>
        </div>
      ) : (
        <div className="row">
          <button className="btn btn-primary" disabled={!canApprove} onClick={() => setConfirming(true)}>{t('review.approve')}</button>
          <button className="btn" onClick={() => act('save')}>{t('review.save')}</button>
          <button className="btn btn-ghost" onClick={() => act('reject')}>{t('review.reject')}</button>
          {!canApprove && app.status !== 'ready_for_review' && <span className="small muted">Fix the missing items first.</span>}
        </div>
      )}
    </div>
  );
}
