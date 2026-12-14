import { Suspense, lazy, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from '@/lib/toast';
import { ArrowLeft, Download, ExternalLink, Mail, MessageSquareReply } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useAddNote, useApplication, useEmailAction, useEmailMessages, useNotes, useSetApplicationStatus, useStartApplication } from '@/hooks/useApplications';
import { useDocuments } from '@/hooks/useProfile';
import { DeadlineChip, ErrorState, LineSkeleton, CopyButton } from '@/components/ui';
import { STATUS_LABEL, fmtDate, fmtDateTime } from '@/lib/format';
import { signedUrl } from '@/lib/supabase';
import { googleCalendarLink } from '@core/ics.js';
import { useListingDetails } from '@/hooks/useOpportunities';

import MissingItems from './MissingItems';

const Markdown = lazy(() => import('@/components/Markdown'));

/** The listing left our cache: ask the original source whether it is still there; otherwise show the saved record. */
function SourceStatus({ app, o }) {
  const live = useListingDetails({ application_id: app.id }, { enabled: !!app.external_id });
  const available = live.data?.available;
  return (
    <div className={`notice ${available ? 'notice-info' : 'notice-warn'}`} role="status" style={{ flexDirection: 'column' }}>
      {live.isLoading ? <span>Checking {o.source_name ?? 'the original site'}…</span>
        : available ? <span>This opportunity is still listed on {live.data.source}. Details below come live from there.</span>
        : available === false ? <span>This opportunity is no longer available on {live.data?.source ?? 'its original site'}. Your application record is kept and shown from your history.</span>
        : <span>We can't check {o.source_name ?? 'the original site'} automatically. Your application record is kept; use the official page to check its status.</span>}
      {(live.data?.url || o.application_url || o.source_url) && available !== false && (
        <a className="btn btn-sm" style={{ alignSelf: 'flex-start' }} href={live.data?.url || o.application_url || o.source_url} target="_blank" rel="noopener noreferrer nofollow">Official page</a>
      )}
      {available && live.data?.description_md && (
        <details><summary>Current description</summary><Suspense fallback={null}><Markdown>{live.data.description_md}</Markdown></Suspense></details>
      )}
      <span className="small muted">Source reference: {app.source_key ?? '–'} · {app.external_id ?? '–'}</span>
    </div>
  );
}

const SUGGESTED = { acknowledged: 'Acknowledged', interview: 'Interview / Shortlisted', rejected: 'Rejected', needs_information: 'Needs information' };

function SendManually({ app }) {
  const { data: docs } = useDocuments();
  const confirm = useEmailAction();
  const [ref, setRef] = useState('');
  const email = app.payload?.email;
  const files = (app.payload?.files ?? []).map((f) => docs?.find((d) => d.id === f.document_id)).filter(Boolean);
  const download = async (d) => window.open(await signedUrl(d.storage_key), '_blank', 'noopener');
  return (
    <section className="notice notice-info" style={{ flexDirection: 'column' }} aria-labelledby="sm-h">
      <h2 id="sm-h" style={{ fontSize: 17 }}>Send this yourself</h2>
      <p className="small">Automatic sending did not work{app.last_error ? ` (${app.last_error})` : ''}. Your email is ready: copy it, attach the files, and send it from your own email app.</p>
      {email ? (
        <>
          <div className="card stack-sm">
            <div className="spread"><span><strong>To:</strong> {email.to}</span><CopyButton text={email.to} /></div>
            <div className="spread"><span><strong>Subject:</strong> {email.subject}</span><CopyButton text={email.subject} /></div>
            <div className="spread" style={{ alignItems: 'flex-start' }}><pre style={{ whiteSpace: 'pre-wrap', margin: 0, font: 'inherit' }}>{email.body}</pre><CopyButton text={email.body} /></div>
          </div>
          <div className="row">
            <a className="btn btn-sm btn-primary" href={app.payload?.manual_fallback?.mailto}><Mail size={16} /> Open in my email app</a>
            {files.map((d) => <button key={d.id} className="btn btn-sm" onClick={() => download(d)}><Download size={16} /> {d.file_name}</button>)}
          </div>
        </>
      ) : <a className="btn btn-sm" href={app.opportunity.application_url} target="_blank" rel="noopener noreferrer">Open the application page <ExternalLink size={14} /></a>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); confirm.mutate({ action: 'confirm', application_id: app.id, confirmation: ref || undefined }, { onSuccess: () => toast.success('Marked as submitted.') }); }}>
        <input className="input" style={{ maxWidth: 280 }} placeholder="Confirmation (optional)" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Confirmation number" />
        <button className="btn btn-sm">I sent it</button>
      </form>
    </section>
  );
}

export default function ApplicationDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data: app, isLoading, error, refetch } = useApplication(id);
  const { data: notes } = useNotes(id);
  const { data: messages } = useEmailMessages(id);
  const addNote = useAddNote();
  const setStatus = useSetApplicationStatus();
  const refresh = useStartApplication();
  const [note, setNote] = useState({ kind: 'note', body: '', due_at: '' });

  if (isLoading) return <LineSkeleton lines={8} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const o = app.opportunity;
  const inbound = (messages ?? []).filter((m) => m.direction === 'inbound');

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <Link to="/app/applications" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> Applications</Link>
      <header className={`panel cat-${o.category}`} style={{ background: 'var(--cat)', color: 'var(--pastel-ink)', border: 0 }}>
        <div className="spread">
          <div className="stack-sm">
            <h1 className="page-title">{o.title}</h1>
            <p>{o.organization} · <strong>{STATUS_LABEL[app.status]}</strong> · route: {app.route}</p>
            {app.submitted_at && <p className="small">Submitted {fmtDateTime(app.submitted_at, user?.time_zone)}{app.confirmation ? ` · ${app.confirmation}` : ''}</p>}
          </div>
          <div className="stack-sm" style={{ alignItems: 'flex-end' }}>
            <DeadlineChip deadline={o.deadline} />
            {o.deadline && <a className="small link" href={googleCalendarLink({ title: o.title, start: o.deadline, url: window.location.href })} target="_blank" rel="noopener noreferrer">Add deadline to Google Calendar</a>}
          </div>
        </div>
      </header>

      {o.deleted && <SourceStatus app={app} o={o} />}
      {!o.deleted && <MissingItems application={app} />}
      {app.status === 'send_manually' && <SendManually app={app} />}
      {app.status === 'needs_check' && (
        <div className="notice notice-warn" style={{ flexDirection: 'column' }}>
          <strong>We could not confirm whether this was sent</strong>
          <span className="small">To avoid sending twice, we will not resend it. Check your sent mail or the employer portal, then tell us.</span>
          <div className="row">
            <button className="btn btn-sm" onClick={() => setStatus.mutate({ id: app.id, status: 'withdrawn' })}>It was not sent</button>
            <Link className="btn btn-sm" to="/app/applications">Back</Link>
          </div>
        </div>
      )}

      {!o.deleted && <div className="row">
        {app.status === 'ready_for_review' && <Link className="btn btn-primary" to={`/app/applications/${app.id}/review`}>Review and approve</Link>}
        {app.route === 'manual' && !['submitted', 'acknowledged', 'interview', 'offer'].includes(app.status) && <Link className="btn btn-primary" to={`/app/applications/${app.id}/guided`}>Open guided application</Link>}
        <button className="btn" onClick={() => refresh.mutate({ application_id: app.id })} disabled={refresh.isPending}>{refresh.isPending ? 'Checking…' : 'Re-check readiness'}</button>
        <Link className="btn" to={`/app/opportunities/${o.id}`}>View listing</Link>
      </div>}

      {!!inbound.length && (
        <section className="card stack-sm" aria-labelledby="rep-h">
          <h2 id="rep-h" className="row" style={{ fontSize: 17 }}><MessageSquareReply size={18} /> Replies</h2>
          {inbound.map((m) => (
            <div key={m.id} className="spread" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
              <div><strong>{m.subject}</strong><div className="small muted">{m.snippet} · {fmtDate(m.created_at, user?.time_zone)}</div></div>
              {m.suggested_status && m.suggested_status !== app.status && ['acknowledged', 'interview', 'rejected'].includes(m.suggested_status) && (
                <button className="btn btn-sm" onClick={() => setStatus.mutate({ id: app.id, status: m.suggested_status })}>Mark as {SUGGESTED[m.suggested_status]}</button>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="card stack" aria-labelledby="notes-h">
        <h2 id="notes-h" style={{ fontSize: 17 }}>Notes, contacts and follow-ups</h2>
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (!note.body.trim()) return; addNote.mutate({ application_id: app.id, kind: note.kind, body: note.body.trim(), due_at: note.due_at ? new Date(note.due_at).toISOString() : null }, { onSuccess: () => setNote({ kind: 'note', body: '', due_at: '' }) }); }}>
          <select className="select" aria-label="Kind" value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })}>
            <option value="note">Note</option><option value="contact">Contact</option><option value="interview">Interview date</option><option value="follow_up">Follow-up reminder</option>
          </select>
          <input className="input" type="datetime-local" aria-label="Date (optional)" value={note.due_at} onChange={(e) => setNote({ ...note, due_at: e.target.value })} />
          <textarea className="textarea" style={{ gridColumn: '1 / -1', minHeight: 80 }} aria-label="Note" value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} />
          <button className="btn btn-sm" style={{ justifySelf: 'start' }}>Add</button>
        </form>
        <ul className="list-plain stack-sm">
          {(notes ?? []).map((n) => <li key={n.id} className="small"><strong>{n.kind.replace('_', ' ')}</strong>{n.due_at ? ` · ${fmtDateTime(n.due_at, user?.time_zone)}` : ''}: {n.body}</li>)}
          {!notes?.length && <li className="muted small">No notes yet. Add contacts, interview dates or a follow-up reminder.</li>}
        </ul>
      </section>
    </div>
  );
}
