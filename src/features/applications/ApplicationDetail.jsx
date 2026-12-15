import { Suspense, lazy, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from '@/lib/toast';
import { ArrowLeft, Bell, CalendarPlus, Check, Compass, Download, ExternalLink, Mail, MessageSquareReply, RefreshCw, Send, StickyNote, UserRound, Video } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useAddNote, useApplication, useEmailAction, useEmailMessages, useNotes, useSetApplicationStatus, useStartApplication } from '@/hooks/useApplications';
import { useDocuments } from '@/hooks/useProfile';
import { DeadlineChip, ErrorState, LineSkeleton, CopyButton } from '@/components/ui';
import { STATUS_LABEL, fmtDate, fmtDateTime, initials } from '@/lib/format';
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
    <section className="dash-card ad-callout ad-callout--info" aria-labelledby="sm-h">
      <h2 id="sm-h" className="ad-callout__title">Send this yourself</h2>
      <p className="small">Automatic sending did not work{app.last_error ? ` (${app.last_error})` : ''}. Your email is ready: copy it, attach the files, and send it from your own email app.</p>
      {email ? (
        <>
          <div className="ad-email stack-sm">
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

// Progress tracker: where an application is on its way. A closed outcome replaces the last step's label.
const STEPS = ['Saved', 'Prepared', 'Approved', 'Sent', 'Response'];
const STEP_OF = {
  discovered: 0, saved: 0, needs_information: 1, ready_for_review: 1, approved: 2, send_manually: 2, needs_check: 2, sending: 2,
  submitted: 3, acknowledged: 3, interview: 4, offer: 4, rejected: 4, withdrawn: 4, expired: 4,
};
const OUTCOME = { interview: 'Interview', offer: 'Offer', rejected: 'Not selected', withdrawn: 'Withdrawn', expired: 'Expired' };
const STATUS_TONE = { needs_information: 'peach', ready_for_review: 'sky', approved: 'sky', send_manually: 'pink', needs_check: 'pink', submitted: 'mint', acknowledged: 'mint', interview: 'lavender', offer: 'mint', rejected: 'slate', withdrawn: 'slate', expired: 'slate' };
const ROUTE_ICON = { email: Mail, api: Send, manual: Compass };
const NOTE_ICON = { note: StickyNote, contact: UserRound, interview: Video, follow_up: Bell };
const NOTE_LABEL = { note: 'Note', contact: 'Contact', interview: 'Interview', follow_up: 'Follow-up' };
const NOTE_PLACEHOLDER = { note: 'Anything worth remembering', contact: 'Name, role, email…', interview: 'Who, format, what to prepare…', follow_up: 'What to follow up on' };

function Progress({ status }) {
  const at = STEP_OF[status] ?? 0;
  const labels = STEPS.map((l, i) => (i === 4 && OUTCOME[status] ? OUTCOME[status] : l));
  return (
    <ol className="ad-progress" aria-label="Application progress">
      {labels.map((l, i) => (
        <li key={l} data-state={i < at ? 'done' : i === at ? 'current' : 'todo'} aria-current={i === at ? 'step' : undefined}>
          <span className="ad-progress__dot" aria-hidden="true">{i < at ? <Check size={12} strokeWidth={3} /> : null}</span>
          <span className="ad-progress__label">{l}</span>
        </li>
      ))}
    </ol>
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

  const done = ['submitted', 'acknowledged', 'interview', 'offer'].includes(app.status);
  const calendar = o.deadline ? googleCalendarLink({ title: o.title, start: o.deadline, url: window.location.href }) : null;
  const facts = [
    ['Status', <span key="s" className="app-status" style={{ background: `var(--${STATUS_TONE[app.status] ?? 'slate'})` }}>{STATUS_LABEL[app.status]}</span>],
    ['How it is sent', <span key="r" style={{ textTransform: 'capitalize' }}>{app.route ?? '–'}</span>],
    ['Deadline', o.deadline ? fmtDateTime(o.deadline, user?.time_zone) : 'Not stated'],
    app.submitted_at && ['Submitted', fmtDateTime(app.submitted_at, user?.time_zone)],
    app.confirmation && ['Confirmation', app.confirmation],
    app.created_at && ['Started', fmtDate(app.created_at, user?.time_zone)],
  ].filter(Boolean);

  return (
    <div className="opp">
      <Link to="/app/applications" className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }}><ArrowLeft size={16} /> Applications</Link>
      <header className={`opp-hero cat-${o.category}`}>
        <div className="opp-hero__top">
          <span className="opp-hero__logo" aria-hidden="true">{initials(o.organization)}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <span className="app-status" style={{ background: 'var(--surface)' }}>{STATUS_LABEL[app.status]}</span>
            <h1 className="opp-hero__title">{o.title}</h1>
            <p className="opp-hero__org">{o.organization}</p>
          </div>
        </div>
        <ul className="opp-hero__meta">
          <li><DeadlineChip deadline={o.deadline} /></li>
          {app.route && <li style={{ textTransform: 'capitalize' }}>{(() => { const I = ROUTE_ICON[app.route] ?? ExternalLink; return <I size={14} aria-hidden="true" />; })()} {app.route}</li>}
          {app.submitted_at && <li><Check size={14} aria-hidden="true" /> Submitted {fmtDateTime(app.submitted_at, user?.time_zone)}{app.confirmation ? ` · ${app.confirmation}` : ''}</li>}
        </ul>
        <Progress status={app.status} />
      </header>

      <div className="detail">
        <div className="stack">
          {o.deleted && <SourceStatus app={app} o={o} />}
          {!o.deleted && <MissingItems application={app} />}
          {app.status === 'send_manually' && <SendManually app={app} />}
          {app.status === 'needs_check' && (
            <section className="dash-card ad-callout ad-callout--warn">
              <h2 className="ad-callout__title">We could not confirm whether this was sent</h2>
              <p className="small">To avoid sending twice, we will not resend it. Check your sent mail or the employer portal, then tell us.</p>
              <div className="row">
                <button className="btn btn-sm" onClick={() => setStatus.mutate({ id: app.id, status: 'withdrawn' })}>It was not sent</button>
                <Link className="btn btn-sm" to="/app/applications">Back</Link>
              </div>
            </section>
          )}

          {!o.deleted && (app.status === 'ready_for_review' || (app.route === 'manual' && !done)) && (
            <section className="dash-card" aria-labelledby="next-h">
              <h2 id="next-h" className="pf-card__title">What's next</h2>
              {app.status === 'ready_for_review'
                ? <p>Everything is prepared. Check exactly what will be sent, then approve it.</p>
                : <p>This one is submitted on the official site. The guided page walks you through it with everything ready to copy.</p>}
              <div className="row">
                {app.status === 'ready_for_review' && <Link className="btn btn-primary" to={`/app/applications/${app.id}/review`}>Review and approve</Link>}
                {app.route === 'manual' && !done && <Link className="btn btn-primary" to={`/app/applications/${app.id}/guided`}>Open guided application</Link>}
              </div>
            </section>
          )}

          {!!inbound.length && (
            <section className="dash-card" aria-labelledby="rep-h">
              <h2 id="rep-h" className="pf-card__title">Replies <span className="doc-count">{inbound.length}</span></h2>
              <ul className="list-plain stack-sm">
                {inbound.map((m) => (
                  <li key={m.id} className="ad-reply">
                    <MessageSquareReply size={16} aria-hidden="true" style={{ flex: 'none', marginTop: 3 }} />
                    <div className="stack-sm" style={{ minWidth: 0, flex: 1 }}>
                      <div><strong>{m.subject}</strong><div className="hint">{m.snippet} · {fmtDate(m.created_at, user?.time_zone)}</div></div>
                      {m.suggested_status && m.suggested_status !== app.status && ['acknowledged', 'interview', 'rejected'].includes(m.suggested_status) && (
                        <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setStatus.mutate({ id: app.id, status: m.suggested_status })}>Mark as {SUGGESTED[m.suggested_status]}</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="dash-card" aria-labelledby="notes-h">
            <h2 id="notes-h" className="pf-card__title">Notes, contacts and follow-ups</h2>
            <form className="ad-noteform" onSubmit={(e) => { e.preventDefault(); if (!note.body.trim()) return; addNote.mutate({ application_id: app.id, kind: note.kind, body: note.body.trim(), due_at: note.due_at ? new Date(note.due_at).toISOString() : null }, { onSuccess: () => setNote({ kind: 'note', body: '', due_at: '' }) }); }}>
              <div className="choice-chips" role="group" aria-label="Kind">
                {Object.entries(NOTE_LABEL).map(([k, l]) => { const I = NOTE_ICON[k]; return <button key={k} type="button" className="choice-chip" aria-pressed={note.kind === k} onClick={() => setNote({ ...note, kind: k })}><I size={14} aria-hidden="true" /> {l}</button>; })}
              </div>
              <textarea className="textarea" style={{ minHeight: 72 }} aria-label="Note" placeholder={NOTE_PLACEHOLDER[note.kind]} value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} />
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <label className="row small" style={{ gap: 6 }}>{note.kind === 'follow_up' ? 'Remind me on' : 'Date (optional)'}<input className="input" style={{ width: 'auto', minHeight: 36 }} type="datetime-local" value={note.due_at} onChange={(e) => setNote({ ...note, due_at: e.target.value })} /></label>
                <button className="btn btn-sm btn-primary" disabled={!note.body.trim() || addNote.isPending}>Add {NOTE_LABEL[note.kind].toLowerCase()}</button>
              </div>
            </form>
            {notes?.length ? (
              <ol className="ad-timeline">
                {notes.map((n) => {
                  const I = NOTE_ICON[n.kind] ?? StickyNote;
                  return (
                    <li key={n.id}>
                      <span className="ad-timeline__icon" aria-hidden="true"><I size={14} /></span>
                      <div style={{ minWidth: 0 }}>
                        <div className="hint"><strong style={{ color: 'var(--ink)' }}>{NOTE_LABEL[n.kind] ?? n.kind}</strong>{n.due_at ? ` · ${fmtDateTime(n.due_at, user?.time_zone)}` : ''}{n.created_at ? ` · added ${fmtDate(n.created_at, user?.time_zone)}` : ''}</div>
                        <p className="ad-timeline__body">{n.body}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : <p className="hint">No notes yet. Add contacts, interview dates or a follow-up reminder.</p>}
          </section>
        </div>

        <aside className="action-card opp-side" aria-label="Application details">
          <div className="dash-card">
            <h2 className="pf-card__title">Details</h2>
            <dl className="ad-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </div>
          <div className="dash-card">
            <h2 className="pf-card__title">Actions</h2>
            <div className="stack-sm">
              {!o.deleted && <Link className="btn btn-sm" to={`/app/opportunities/${o.id}`}><ExternalLink size={14} aria-hidden="true" /> View listing</Link>}
              {!o.deleted && <button className="btn btn-sm" onClick={() => refresh.mutate({ application_id: app.id })} disabled={refresh.isPending}><RefreshCw size={14} aria-hidden="true" /> {refresh.isPending ? 'Checking…' : 'Re-check readiness'}</button>}
              {calendar && <a className="btn btn-sm" href={calendar} target="_blank" rel="noopener noreferrer"><CalendarPlus size={14} aria-hidden="true" /> Add deadline to Google Calendar</a>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
