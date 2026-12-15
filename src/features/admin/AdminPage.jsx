// Admin (MFA required): health, source registry with terms reviews, scholarship curation by URL, listing review queue.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Play, ShieldAlert } from 'lucide-react';
import { callFunction, supabase, unwrap } from '@/lib/supabase';
import { Dialog, ErrorState, Field, LineSkeleton } from '@/components/ui';
import { CATEGORY_LABEL, ago, fmtDate } from '@/lib/format';

const admin = (body) => callFunction('admin-tools', body);

function Health() {
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => admin({ action: 'stats' }), refetchInterval: 60_000 });
  if (isLoading) return <LineSkeleton />;
  if (error || !data) return <ErrorState error={error ?? new Error('No data')} onRetry={refetch} />;
  const subs = data.submissions ?? { submitted: 0, error_rate: 0 };
  const runs = data.runs ?? [];
  return (
    <div className="stack">
      <div className="dash-card adm-stats">
        {[['Pending review', data.pending_review], ['Flagged', data.flagged], ['Submissions (7d)', subs.submitted], ['Submission error rate', `${Math.round((subs.error_rate ?? 0) * 100)}%`], ['Email failures (7d)', data.email_failures], ['Database size', data.database_mb != null ? `${data.database_mb} / ${data.database_limit_mb} MB` : '–'], ...Object.entries(data.queue_depths ?? {}).map(([q, n]) => [`Queue: ${q}`, n])].map(([k, v]) => (
          <div key={k} className="adm-stat"><span className="hint">{k}</span><span className="adm-stat__value" style={{ color: k.includes('error') && subs.error_rate > 0.05 ? 'var(--danger)' : undefined }}>{v ?? '–'}</span></div>
        ))}
      </div>
      {data.monitoring && (
        <section className="dash-card" aria-labelledby="mon-h">
          <h2 id="mon-h" style={{ fontSize: 17 }}>Last {data.monitoring.days} days</h2>
          <p className="small">AI cost: <strong>${data.monitoring.ai_cost_usd}</strong> ({data.monitoring.ai_calls} calls) · per active user ${data.monitoring.ai_cost_per_user_usd} · background jobs ${data.monitoring.ai_cost_system_usd} · submission error rate {Math.round((data.monitoring.submission_error_rate ?? 0) * 1000) / 10}%</p>
          {data.monitoring.ai_top_users?.length > 0 && <p className="small muted">Highest AI cost: {data.monitoring.ai_top_users.map((u) => `${u.user_id.slice(0, 8)}… $${u.cost} (${u.calls})`).join(' · ')}</p>}
          <div style={{ overflowX: 'auto' }}>
            <table className="table">
              <thead><tr><th>Scheduled job</th><th>Runs</th><th>Average</th><th>Longest</th><th>Near time limit (&gt;120 s of 150 s)</th><th>Errors</th></tr></thead>
              <tbody>{(data.monitoring.jobs ?? []).map((j) => (
                <tr key={j.fn}><td>{j.fn}</td><td>{j.runs}</td><td>{(j.avg_ms / 1000).toFixed(1)} s</td><td>{(j.max_ms / 1000).toFixed(1)} s</td>
                  <td style={j.near_timeout ? { color: 'var(--danger)' } : undefined}>{j.near_timeout}</td><td style={j.errors ? { color: 'var(--danger)' } : undefined}>{j.errors}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      )}
      <div className="dash-card" style={{ overflowX: 'auto' }}>
        <h2 className="pf-card__title">Recent source runs</h2>
        <table className="table">
          <thead><tr><th>Source</th><th>Started</th><th>Status</th><th>Fetched</th><th>New</th><th>Updated</th><th>Closed</th><th>Flagged</th><th>Errors</th></tr></thead>
          <tbody>{runs.map((r) => <tr key={r.id}><td>{r.source?.name ?? '–'}</td><td>{ago(r.started_at)}</td><td>{r.status}</td><td>{r.fetched}</td><td>{r.new}</td><td>{r.updated}</td><td>{r.closed}</td><td>{r.flagged}</td><td title={JSON.stringify(r.errors)}>{r.errors?.length ?? 0}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function Sources() {
  const qc = useQueryClient();
  const { data: sources } = useQuery({ queryKey: ['admin', 'sources'], queryFn: async () => unwrap(await supabase.from('sources').select('*').order('name')) });
  const [editing, setEditing] = useState(null);
  const update = useMutation({
    mutationFn: ({ id, patch }) => admin({ action: 'update_source', source_id: id, patch }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'sources'] }),
    onError: (e) => toast.error(e.message),
  });
  const run = useMutation({ mutationFn: (id) => admin({ action: 'run_source', source_id: id }), onSuccess: (r) => toast.success(`Run started: ${r.enqueued ?? 0} listings queued`), onError: (e) => toast.error(e.message) });
  return (
    <div className="stack">
      <p className="small muted">A source can only be enabled after its terms are reviewed (URL + date). Disabling stops all fetching immediately. Review every 6 months.</p>
      <div style={{ overflowX: 'auto' }}>
        <table className="table">
          <thead><tr><th>Source</th><th>Access</th><th>Terms reviewed</th><th>Last run</th><th>Enabled</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {(sources ?? []).map((s) => {
              const stale = s.tos_reviewed_at && Date.now() - new Date(s.tos_reviewed_at) > 182 * 86400000;
              return (
                <tr key={s.id}>
                  <td>{s.name}<div className="small muted">{s.key}{s.consecutive_failures >= 2 ? ' · failing' : ''}</div></td>
                  <td className="small">{s.access_method}<br />{s.allow_structured_data ? '' : 'no JobPosting markup'}</td>
                  <td className="small">{s.tos_reviewed_at ? fmtDate(s.tos_reviewed_at) : <span className="state state-missing">Not reviewed</span>}{stale && <div className="state state-generated">Review due</div>}</td>
                  <td className="small">{s.last_run_at ? ago(s.last_run_at) : '–'}</td>
                  <td><input type="checkbox" aria-label={`Enable ${s.name}`} checked={s.enabled} onChange={(e) => update.mutate({ id: s.id, patch: { enabled: e.target.checked } })} /></td>
                  <td className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn btn-sm" onClick={() => setEditing(s)}>Terms</button>
                    <button className="btn btn-sm icon-btn" aria-label={`Run ${s.name} now`} disabled={!s.enabled || s.connector === 'manual'} onClick={() => run.mutate(s.id)}><Play size={14} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={`Terms review: ${editing?.name}`}>
        {editing && (
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            update.mutate({ id: editing.id, patch: { tos_url: f.get('tos_url'), tos_reviewed_at: f.get('reviewed'), tos_notes: f.get('notes'), attribution: f.get('attribution') || null, republish_allowed: f.get('republish') === 'on', allow_structured_data: f.get('jsonld') === 'on' } }, { onSuccess: () => setEditing(null) });
          }}>
            <Field label="Terms URL"><input name="tos_url" className="input" type="url" required defaultValue={editing.tos_url ?? ''} /></Field>
            <Field label="Reviewed on"><input name="reviewed" className="input" type="date" required defaultValue={editing.tos_reviewed_at ?? new Date().toISOString().slice(0, 10)} /></Field>
            <Field label="What is allowed"><textarea name="notes" className="textarea" defaultValue={editing.tos_notes ?? ''} /></Field>
            <Field label="Attribution text"><input name="attribution" className="input" defaultValue={editing.attribution ?? ''} /></Field>
            <label className="checkbox"><input type="checkbox" name="republish" defaultChecked={editing.republish_allowed} /> Terms allow republishing full descriptions</label>
            <label className="checkbox"><input type="checkbox" name="jsonld" defaultChecked={editing.allow_structured_data} /> Terms allow JobPosting markup (Google Jobs)</label>
            <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>Save review</button>
          </form>
        )}
      </Dialog>
    </div>
  );
}

function Curation() {
  const qc = useQueryClient();
  const [result, setResult] = useState(null);
  const curate = useMutation({ mutationFn: (body) => admin({ action: 'curate_url', ...body }), onSuccess: (r) => { setResult(r); qc.invalidateQueries({ queryKey: ['admin', 'queue'] }); }, onError: (e) => toast.error(e.message) });
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); curate.mutate({ url: f.get('url'), title: f.get('title'), organization: f.get('org'), type: f.get('type') }); }}>
      <p className="small muted">Add an official programme page. We fetch it once (only if robots.txt allows), extract the fields, and it waits in the review queue until you approve it.</p>
      <div className="form-grid">
        <Field label="Official URL (https)"><input name="url" className="input" type="url" required /></Field>
        <Field label="Type"><select name="type" className="select"><option value="scholarship">Scholarship</option><option value="job">Job</option></select></Field>
        <Field label="Title"><input name="title" className="input" required /></Field>
        <Field label="Organisation"><input name="org" className="input" required /></Field>
      </div>
      <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={curate.isPending}>{curate.isPending ? 'Extracting…' : 'Extract for review'}</button>
      {result && <div className="notice notice-info small">Added to the review queue. Check carefully: {result.unverifiable?.join(', ') || 'no unverifiable fields reported'}{result.flags?.length ? `. Flags: ${result.flags.join(', ')}` : ''}.</div>}
    </form>
  );
}

function ReviewQueue() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'queue'], queryFn: async () => unwrap(await supabase.from('opportunities').select('*').in('status', ['pending_review', 'flagged']).order('created_at', { ascending: false }).limit(50)) });
  const [open, setOpen] = useState(null);
  const review = useMutation({ mutationFn: (b) => admin({ action: 'review_listing', ...b }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'queue'] }); setOpen(null); }, onError: (e) => toast.error(e.message) });
  if (isLoading) return <LineSkeleton />;
  if (!data.length) return <p className="muted">Nothing waiting for review.</p>;
  return (
    <>
      <ul className="list-plain stack-sm">
        {data.map((o) => (
          <li key={o.id} className="card spread">
            <div><strong>{o.title}</strong> · {o.organization} <span className={`state state-${o.status === 'flagged' ? 'missing' : 'generated'}`}>{o.status}</span>{o.flags?.length ? <span className="small"> ({o.flags.join(', ')})</span> : null}<div className="small muted">{CATEGORY_LABEL[o.category]} · {o.deadline ? `deadline ${fmtDate(o.deadline)}` : 'no deadline'}</div></div>
            <button className="btn btn-sm" onClick={() => setOpen(o)}>Review</button>
          </li>
        ))}
      </ul>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.title} wide>
        {open && (
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            review.mutate({ opportunity_id: open.id, decision: e.nativeEvent.submitter.value, patch: { summary: f.get('summary'), deadline: f.get('deadline') ? new Date(f.get('deadline')).toISOString() : null, application_url: f.get('application_url') || null } });
          }}>
            {open.flags?.length > 0 && <div className="notice notice-danger"><ShieldAlert size={18} /> Scam/quality flags: {open.flags.join(', ')}. Only publish if you verified the official source.</div>}
            <Field label="Summary (2–3 factual sentences)"><textarea name="summary" className="textarea" defaultValue={open.summary ?? ''} /></Field>
            <div className="form-grid">
              <Field label="Deadline"><input name="deadline" className="input" type="datetime-local" defaultValue={open.deadline ? open.deadline.slice(0, 16) : ''} /></Field>
              <Field label="Application URL"><input name="application_url" className="input" type="url" defaultValue={open.application_url ?? ''} /></Field>
            </div>
            <a className="link small" href={open.source_url} target="_blank" rel="noopener noreferrer nofollow">Open the source page</a>
            <p className="small muted">The page text is not stored. Check the extracted facts against the source page above before publishing.</p>
            <details><summary>Extracted facts</summary><pre className="small" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify({ deadline: open.deadline, funding_type: open.funding_type, coverage: open.coverage, eligibility: open.eligibility, degree_levels: open.degree_levels, required_documents: open.required_documents, ai_essay_policy: open.ai_essay_policy }, null, 2)}</pre></details>
            <div className="row"><button className="btn btn-primary" value="publish">Publish</button><button className="btn" value="reject">Reject</button><button className="btn" value="close">Close</button></div>
          </form>
        )}
      </Dialog>
    </>
  );
}

function Support() {
  const [email, setEmail] = useState('');
  const view = useMutation({ mutationFn: () => admin({ action: 'support_documents', email }), onError: (e) => toast.error(e.message) });
  return (
    <div className="stack">
      <p className="small muted">You can see a user's documents only while they have given support access (Settings → Privacy & data). Each viewing is recorded in their activity log and they are notified. Links expire after 10 minutes.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); view.mutate(); }}>
        <input className="input" style={{ maxWidth: 320 }} type="email" required aria-label="User email" placeholder="user@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn btn-primary" disabled={view.isPending}>Open documents</button>
      </form>
      {view.data && (
        <div className="card stack-sm">
          <p className="small">Access granted for: <strong>{view.data.grant.reason}</strong> · until {fmtDate(view.data.grant.expires_at, 'UTC', 'd MMM yyyy, HH:mm')} UTC</p>
          <ul className="list-plain stack-sm">
            {view.data.files.map((f) => <li key={f.id} className="spread small"><span>{f.file_name} · {f.type} · {f.version_label}</span>{f.url ? <a className="btn btn-sm" href={f.url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="muted">{f.scan_status}</span>}</li>)}
            {!view.data.files.length && <li className="muted small">No documents.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  const [tab, setTab] = useState('health');
  const tabs = [['health', 'Health'], ['sources', 'Sources'], ['curation', 'Add a listing'], ['queue', 'Review queue'], ['support', 'Support']];
  return (
    <div className="stack">
      <header>
        <h1 className="page-title">Admin</h1>
        <p className="muted">Health, sources, curation and review. Every action here is logged.</p>
      </header>
      <div className="pill-row" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className="choice-chip" onClick={() => setTab(k)}>{l}</button>)}</div>
      <div role="tabpanel">{tab === 'health' ? <Health /> : tab === 'sources' ? <Sources /> : tab === 'curation' ? <Curation /> : tab === 'support' ? <Support /> : <ReviewQueue />}</div>
    </div>
  );
}
