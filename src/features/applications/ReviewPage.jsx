// Show before send: the exact fields, files and text that will be sent. Approve records the hash of THIS preview;
// the server re-computes it and refuses if anything changed since.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from '@/lib/toast';
import { AlertCircle, ArrowLeft, Check, FileText, Mail, Paperclip, Pencil, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { payloadHash } from '@core/approval.js';
import { wordCount } from '@core/text.js';
import { useApplication, useDraft, useReview, useSaveOverrides } from '@/hooks/useApplications';
import { useEmailAccounts } from '@/hooks/useDashboard';
import { ErrorState, LineSkeleton } from '@/components/ui';
import { STATUS_LABEL } from '@/lib/format';
import MissingItems from './MissingItems';
import TailoredResume from './TailoredResume';

function FieldState({ state }) {
  if (state === 'generated') return <span className="rv-badge rv-badge--ai"><Sparkles size={12} aria-hidden="true" /> AI draft: check it</span>;
  if (state === 'missing') return <span className="rv-badge rv-badge--bad">Missing</span>;
  if (state === 'invalid') return <span className="rv-badge rv-badge--bad">Needs a fix</span>;
  return null;
}

/** One field of the preview. Shows exactly what will be sent; Edit opens it in place. */
function EditableField({ field, onSave, inline = false }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(field.value ?? '');
  useEffect(() => setValue(field.value ?? ''), [field.value]);
  const long = field.type === 'textarea' || String(field.value ?? '').length > 120;
  const count = field.max_words ? `${wordCount(value)} / ${field.max_words} words` : field.max_chars ? `${String(value).length} / ${field.max_chars} characters` : null;
  const over = (field.max_words && wordCount(value) > field.max_words) || (field.max_chars && String(value).length > field.max_chars);
  return (
    <div className={`rv-field${inline ? ' rv-field--inline' : ''}`} data-state={field.state}>
      <dt className="rv-field__head">
        <span className="rv-field__label">{field.label}{field.required ? '' : ' (optional)'}</span>
        <FieldState state={field.state} />
        {field.type !== 'file' && !editing && <button className="btn btn-ghost btn-sm rv-edit" onClick={() => setEditing(true)} aria-label={`Edit ${field.label}`}><Pencil size={14} aria-hidden="true" /> Edit</button>}
      </dt>
      {editing ? (
        <dd className="stack-sm">
          {long ? <textarea className="textarea" rows={10} value={value} onChange={(e) => setValue(e.target.value)} aria-label={field.label} /> : <input className="input" value={value} onChange={(e) => setValue(e.target.value)} aria-label={field.label} />}
          <div className="row" style={{ justifyContent: 'space-between' }}>
            {count ? <span className={over ? 'error-text' : 'hint'}>{count}</span> : <span />}
            <div className="row"><button className="btn btn-sm" onClick={() => { setValue(field.value ?? ''); setEditing(false); }}>Cancel</button><button className="btn btn-sm btn-primary" onClick={() => { onSave(field.key, value); setEditing(false); }}>Save</button></div>
          </div>
        </dd>
      ) : (
        <dd className={long ? 'rv-field__value rv-field__value--long' : 'rv-field__value'}>
          {field.type === 'file'
            ? (field.value ? <span className="rv-file"><Paperclip size={14} aria-hidden="true" /> {field.value.name} <span className="hint">{field.value.version_label} · {Math.round(field.value.size_bytes / 1024)} KB</span></span> : <span className="muted">No file</span>)
            : field.value ? String(field.value) : <span className="muted">Empty</span>}
          {count && <div className="hint" style={{ marginTop: 6 }}>{count}</div>}
        </dd>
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

  const emailFields = app.route === 'email' ? [
    { ...(p.fields ?? []).find((f) => f.key === 'email_subject'), label: 'Subject', key: 'email_subject', max_chars: 250 },
    { ...(p.fields ?? []).find((f) => f.key === 'email_body'), label: 'Message', key: 'email_body', type: 'textarea', max_words: 400 },
  ] : [];
  const files = fields.filter((f) => f.type === 'file');
  const others = fields.filter((f) => f.type !== 'file');
  const all = [...emailFields, ...fields];
  const aiCount = all.filter((f) => f.state === 'generated').length;
  const missingCount = (app.missing_items ?? []).length;
  const checks = [
    [!missingCount, missingCount ? `${missingCount} item${missingCount === 1 ? '' : 's'} still missing` : 'Nothing missing'],
    [!aiCount, aiCount ? `${aiCount} AI-drafted field${aiCount === 1 ? '' : 's'} to read` : 'No unchecked AI text'],
    [true, app.route === 'email' ? (connected ? `Sends from ${connected.address}` : 'No mailbox: you get a ready-to-send copy') : `Goes to ${p.destination ?? 'the listing'}`],
  ];

  return (
    <div className="opp">
      <Link to={`/app/applications/${app.id}`} className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> Application</Link>
      <header className="stack-sm">
        <h1 className="page-title">{t('review.title')}</h1>
        <p className="muted">{o.title} · {o.organization} · <span className="app-status" style={{ background: 'var(--sky)' }}>{STATUS_LABEL[app.status]}</span></p>
        <p className="rv-intro"><ShieldCheck size={16} aria-hidden="true" /> {t('review.intro')}</p>
      </header>

      <div className="detail">
        <div className="stack">
          <MissingItems application={app} />

          <section className="dash-card rv-tools" aria-label="Drafting help">
            <div style={{ minWidth: 0 }}>
              <strong className="small">Need a starting point?</strong>
              <p className="hint">Drafts use only facts from your profile. You read and approve every word.</p>
            </div>
            <div className="row">
              {app.route === 'email' && <button className="btn btn-sm" onClick={() => draft.mutate({ application_id: app.id, kind: 'email' })} disabled={draft.isPending}><Sparkles size={16} /> {p.email?.body ? 'Redraft email' : 'Draft the email'}</button>}
              <button className="btn btn-sm" onClick={() => draft.mutate({ application_id: app.id, kind: 'cover_letter', field_key: 'cover_letter_text' })} disabled={draft.isPending}><Sparkles size={16} /> Draft a cover letter</button>
            </div>
            {draft.isPending && <span className="small muted" role="status">Drafting from your profile…</span>}
          </section>

          <section className="rv-preview" aria-labelledby="pv-h">
            <header className="rv-preview__bar">
              <h2 id="pv-h" className="rv-preview__title">{app.route === 'email' ? <Mail size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />} {app.route === 'email' ? 'Email that will be sent' : app.route === 'api' ? 'Application that will be submitted' : 'Your prepared answers'}</h2>
              <span className="rv-preview__exact">Exact preview</span>
            </header>
            <dl className="rv-envelope">
              {app.route === 'email' && connected && <div className="rv-row"><dt>From</dt><dd>{connected.address}</dd></div>}
              <div className="rv-row"><dt>To</dt><dd><strong>{p.destination ?? '–'}</strong></dd></div>
            </dl>
            <dl className="rv-body">
              {emailFields.map((f) => <EditableField key={f.key} field={f} onSave={save} inline={f.key === 'email_subject'} />)}
              {(p.email?.instructions ?? []).map((i) => <p key={i.kind} className="rv-instruction"><AlertCircle size={14} aria-hidden="true" /> Listing instruction: {i.kind === 'pdf_only' ? 'PDF files only' : i.kind === 'subject_reference' ? `put ${i.value} in the subject` : i.value}</p>)}
              {others.map((f) => <EditableField key={f.key} field={f} onSave={save} />)}
              {files.length > 0 && (
                <div className="rv-files">
                  <span className="rv-field__label">Attachments</span>
                  <div className="row" style={{ gap: 6 }}>{files.map((f) => (
                    <span key={f.key} className="rv-file rv-file--chip" data-state={f.state}><Paperclip size={14} aria-hidden="true" /> {f.value ? f.value.name : `${f.label}: no file`}{f.state && f.state !== 'filled' && <FieldState state={f.state} />}</span>
                  ))}</div>
                </div>
              )}
            </dl>
            {Object.entries(meta).map(([k, m]) => (m.warnings?.length || m.facts_used?.length) ? (
              <details key={k} className="rv-about">
                <summary><Sparkles size={14} aria-hidden="true" /> About the AI draft ({k.replace(/_/g, ' ')})</summary>
                {m.warnings?.length > 0 && <ul>{m.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                {m.facts_used?.length > 0 && <p className="muted">Uses only these facts from your profile: {m.facts_used.map((f) => f.claim).join('; ')}</p>}
              </details>
            ) : null)}
          </section>

          <TailoredResume listing={o} />
        </div>

        <aside className="action-card opp-side" aria-label="Approve">
          <div className="dash-card">
            <h2 className="pf-card__title">Before you approve</h2>
            <ul className="opp-checks">
              {checks.map(([ok, text]) => <li key={text} className={ok ? 'rv-ok' : 'rv-todo'}>{ok ? <Check size={15} aria-hidden="true" /> : <AlertCircle size={15} aria-hidden="true" />}{text}</li>)}
            </ul>
            {app.route === 'email' && !connected && (
              <p className="hint">Want it sent from your own address? <Link className="link" to="/app/settings/email">Connect Gmail or Outlook</Link>.</p>
            )}
            {confirming ? (
              <div className="rv-confirm" role="alertdialog" aria-labelledby="cf-h">
                <strong id="cf-h">Send this now to {p.destination}?</strong>
                <span className="small">The approval is recorded with the time and this exact content. Any later edit needs a new approval.</span>
                <div className="stack-sm">
                  <button className="btn btn-primary opp-cta" onClick={() => act('approve')} disabled={review.isPending}>{review.isPending ? 'Sending…' : 'Yes, send it'}</button>
                  <button className="btn" onClick={() => setConfirming(false)}>Not yet</button>
                </div>
              </div>
            ) : (
              <div className="stack-sm">
                <button className="btn btn-primary opp-cta" disabled={!canApprove} onClick={() => setConfirming(true)}><Send size={16} aria-hidden="true" /> {t('review.approve')}</button>
                {!canApprove && app.status !== 'ready_for_review' && <span className="hint">Fix the missing items first.</span>}
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => act('save')}>{t('review.save')}</button>
                  <button className="btn btn-sm btn-ghost" style={{ flex: 1 }} onClick={() => act('reject')}>{t('review.reject')}</button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
