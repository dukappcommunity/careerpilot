// Admin (MFA required): health, source registry with terms reviews, scholarship curation by URL, listing review queue.
import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { CheckCircle2, Download, FileSearch, Globe, Inbox, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Toggle } from '@/features/settings/FormParts';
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

/** Plain advice for the usual source failures. */
export function failureHint(message = '') {
  if (/HTTP 404/.test(message)) return 'The board was not found at the source: it may have moved or closed. Switch this source off.';
  if (/HTTP 40[13]/.test(message)) return 'The source refused access. Switch it off and check its terms; we never work around blocks.';
  if (/HTTP 429/.test(message)) return 'The source is rate-limiting us. Fetch less often (Terms → Fetch every).';
  if (/HTTP 5\d\d|Network error/.test(message)) return 'The source had a temporary problem. It will retry on the next run.';
  if (/appname|config\./.test(message)) return 'This source needs a setting before it can run (see Terms).';
  return '';
}

const PLATFORM = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', smartrecruiters: 'SmartRecruiters', workable: 'Workable', workday: 'Workday', oracle_hcm: 'Oracle Recruiting', un_careers: 'UN Careers' };

/** Paste an organization's careers page: find the recruitment platform behind it and add it as a (disabled) source. */
function AddPortal() {
  const qc = useQueryClient();
  const [url, setUrl] = useState('');
  const discover = useMutation({ mutationFn: () => admin({ action: 'discover_portal', url: url.trim() }), onError: (e) => toast.error(e.message) });
  const add = useMutation({
    mutationFn: (body) => admin({ action: 'add_portal', ...body }),
    onSuccess: () => { toast.success('Source added. Record its terms review, then switch it on.'); qc.invalidateQueries({ queryKey: ['admin', 'sources'] }); discover.reset(); setUrl(''); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <section className="pf-card stack" aria-labelledby="add-portal-h">
      <div>
        <h2 id="add-portal-h" className="pf-card__title">Add a career portal</h2>
        <p className="hint">Paste an organization&apos;s careers page (an NGO, UN agency, development bank, embassy or company). CareerPilot finds the recruitment platform behind it (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Workday, Oracle Recruiting or UN Careers) and reads vacancies straight from that official portal.</p>
      </div>
      <form className="link-add" onSubmit={(e) => { e.preventDefault(); discover.mutate(); }}>
        <div className="link-add__field"><input className="link-add__input" type="url" required aria-label="Careers page URL" placeholder="https://www.example.org/careers" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
        <button className="btn btn-primary" disabled={discover.isPending || !url}>{discover.isPending ? 'Checking…' : 'Find portal'}</button>
      </form>
      {discover.data && !discover.data.portals.length && <p className="notice notice-warn small" role="status">No supported recruitment platform found on that page. Try the page that lists the vacancies, or add single vacancies under Add a listing.</p>}
      {discover.data?.portals.map((p) => (
        <form key={p.key} className="adm-portal" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          add.mutate({ connector: p.connector, config: p.config, name: `${f.get('company')} (${PLATFORM[p.connector]})`, company: f.get('company'), scope: f.get('scope') });
        }}>
          <div><strong>{PLATFORM[p.connector]}</strong><span className="hint" style={{ display: 'block' }}>{Object.entries(p.config).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'all openings'}</span></div>
          <Field label="Organization name"><input name="company" className="input" required minLength={2} defaultValue={p.connector === 'un_careers' ? 'United Nations' : ''} /></Field>
          <Field label="Keep"><select name="scope" className="input" defaultValue="africa_or_remote"><option value="africa_or_remote">Africa and remote roles</option><option value="">All roles</option><option value="remote">Remote roles only</option></select></Field>
          <button className="btn btn-sm" disabled={add.isPending}>Add source</button>
        </form>
      ))}
    </section>
  );
}

function Sources() {
  const qc = useQueryClient();
  const { data: sources } = useQuery({ queryKey: ['admin', 'sources'], queryFn: async () => unwrap(await supabase.from('sources').select('*').order('name')) });
  const [editing, setEditing] = useState(null);
  // Latest failed run per source, to say why a source is failing.
  const { data: failedRuns } = useQuery({ queryKey: ['admin', 'failed-runs'], queryFn: async () => unwrap(await supabase.from('ingestion_runs').select('source_id, errors, started_at').eq('status', 'failed').order('started_at', { ascending: false }).limit(100)) });
  const lastError = (id) => (failedRuns ?? []).find((r) => r.source_id === id)?.errors?.at(-1)?.message;
  const update = useMutation({
    mutationFn: ({ id, patch }) => admin({ action: 'update_source', source_id: id, patch }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'sources'] }),
    onError: (e) => toast.error(e.message),
  });
  const run = useMutation({ mutationFn: (id) => admin({ action: 'run_source', source_id: id }), onSettled: () => qc.invalidateQueries({ queryKey: ['admin'] }), onSuccess: (r) => toast.success(r.skipped ? `Not run: source is ${r.skipped}` : `Run started: ${r.enqueued ?? 0} listings queued${r.out_of_scope ? `, ${r.out_of_scope} outside this source's scope skipped` : ''}`), onError: (e) => toast.error(e.message) });
  const reprocess = useMutation({ mutationFn: () => admin({ action: 'reprocess_listings' }), onSuccess: (r) => toast.success(`${r.listings} listings from ${r.sources} sources will be re-read on their next run. Use Run now to start.`), onError: (e) => toast.error(e.message) });
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
        <p className="hint" style={{ margin: 0, flex: 1, minWidth: 220 }}>Rebuild descriptions re-reads every open listing on its source&apos;s next run, so the AI step adds the four description sections and work arrangement. It uses AI credits for each listing.</p>
        <button className="btn btn-sm" disabled={reprocess.isPending} onClick={() => { if (window.confirm('Re-read every open listing on the next runs? This uses AI credits for each listing.')) reprocess.mutate(); }}>{reprocess.isPending ? 'Marking…' : 'Rebuild descriptions'}</button>
      </div>
      <AddPortal />
      <p className="notice notice-info small"><ShieldCheck size={16} aria-hidden="true" /> A source can only be enabled after its terms are reviewed (URL + date). Turning it off stops all fetching immediately. Review every 6 months.</p>
      <ul className="list-plain stack-sm">
        {(sources ?? []).map((s) => {
          const stale = s.tos_reviewed_at && Date.now() - new Date(s.tos_reviewed_at) > 182 * 86400000;
          const failing = s.consecutive_failures >= 2;
          return (
            <li key={s.id} className="adm-source" data-enabled={!!s.enabled}>
              <div className="adm-source__main">
                <div className="row" style={{ gap: 8 }}><strong>{s.name}</strong>{failing && <span className="link-status link-status--bad">Failing</span>}</div>
                <span className="hint">{s.key} · {s.access_method}{s.connector === 'manual' ? '' : ` · every ${s.schedule_every_hours ?? 24} h`}{s.config?.scope ? ` · ${s.config.scope === 'remote' ? 'remote roles only' : 'Africa and remote roles only'}` : ''}{s.config?.pages ? ` · ${s.config.pages.length} official pages` : ''}{s.allow_structured_data ? '' : ' · no JobPosting markup'} · last run {s.last_run_at ? ago(s.last_run_at) : 'never'}</span>
                {!s.enabled && /\bpaused: /.test(s.tos_notes ?? '') && <span className="hint" style={{ color: 'var(--danger)' }}>Paused automatically ({(s.tos_notes.match(/paused: ([^\]]+)/) ?? [])[1]}). Fix the cause, then switch it on again.</span>}
                {s.enabled && failing && lastError(s.id) && <span className="hint" style={{ color: 'var(--danger)' }}>Last error: {lastError(s.id)}. {failureHint(lastError(s.id))}</span>}
                {s.connector === 'reliefweb' && !s.config?.appname && <span className="hint" style={{ color: 'var(--danger)' }}>Needs a ReliefWeb app name: request one at apidoc.reliefweb.int, then add it under Terms.</span>}
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  {!s.tos_reviewed_at ? <span className="link-status link-status--bad">Terms not reviewed</span>
                    : stale ? <span className="app-chip app-chip--soon">Review due · {fmtDate(s.tos_reviewed_at)}</span>
                    : <span className="link-status link-status--ok"><ShieldCheck size={13} aria-hidden="true" /> Reviewed {fmtDate(s.tos_reviewed_at)}</span>}
                  {s.republish_allowed && <span className="app-chip">Full text allowed</span>}
                </div>
              </div>
              <div className="adm-source__actions">
                <Toggle label={s.enabled ? 'On' : 'Off'} checked={!!s.enabled} onChange={(e) => update.mutate({ id: s.id, patch: { enabled: e.target.checked } })} aria-label={`Enable ${s.name}`} />
                <button className="btn btn-sm" onClick={() => setEditing(s)}>Terms</button>
                <button className="btn btn-sm" aria-label={`Run ${s.name} now`} disabled={!s.enabled || s.connector === 'manual'} onClick={() => run.mutate(s.id)}><Play size={14} aria-hidden="true" /> Run now</button>
              </div>
            </li>
          );
        })}
      </ul>
      <Dialog open={!!editing} onClose={() => { setEditing(null); update.reset(); }} title={`Terms review: ${editing?.name}`}>
        {editing && (
          <form className="stack" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const patch = { tos_url: f.get('tos_url'), tos_reviewed_at: f.get('reviewed'), tos_notes: f.get('notes'), attribution: f.get('attribution') || null, republish_allowed: f.get('republish') === 'on', allow_structured_data: f.get('jsonld') === 'on' };
            if (f.get('every')) patch.schedule_every_hours = Number(f.get('every'));
            if (editing.connector === 'reliefweb') patch.config = { ...(editing.config ?? {}), appname: String(f.get('appname') ?? '').trim() || undefined };
            update.mutate({ id: editing.id, patch }, { onSuccess: () => setEditing(null) });
          }}>
            <Field label="Terms URL"><input name="tos_url" className="input" type="url" required defaultValue={editing.tos_url ?? ''} /></Field>
            <Field label="Reviewed on"><input name="reviewed" className="input" type="date" required defaultValue={editing.tos_reviewed_at ?? new Date().toISOString().slice(0, 10)} /></Field>
            <Field label="What is allowed"><textarea name="notes" className="textarea" defaultValue={editing.tos_notes ?? ''} /></Field>
            <Field label="Attribution text"><input name="attribution" className="input" defaultValue={editing.attribution ?? ''} /></Field>
            {editing.connector !== 'manual' && (
              <Field label="Fetch every"><select name="every" className="input" defaultValue={String(editing.schedule_every_hours ?? 24)}>{[1, 2, 3, 4, 6, 8, 12, 24].map((h) => <option key={h} value={h}>{h === 24 ? 'Once a day' : `${h} hours`}</option>)}</select></Field>
            )}
            {editing.connector === 'reliefweb' && (
              <Field label="ReliefWeb app name (approved by ReliefWeb)"><input name="appname" className="input" pattern="[A-Za-z0-9._-]{3,}" defaultValue={editing.config?.appname ?? ''} placeholder="e.g. careerpilot-abc123" /></Field>
            )}
            <label className="checkbox"><input type="checkbox" name="republish" defaultChecked={editing.republish_allowed} /> Terms allow republishing full descriptions</label>
            <label className="checkbox"><input type="checkbox" name="jsonld" defaultChecked={editing.allow_structured_data} /> Terms allow JobPosting markup (Google Jobs)</label>
            {update.isError && <p className="notice notice-danger small" role="alert"><ShieldAlert size={16} aria-hidden="true" /> Not saved: {update.error?.message}{update.error?.status ? ` (error ${update.error.status})` : ''}</p>}
            <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save review'}</button>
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
    <form className="pf-card stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); curate.mutate({ url: f.get('url'), title: f.get('title'), organization: f.get('org'), type: f.get('type') }); }}>
      <ol className="adm-flow">
        {[[Globe, 'Fetch once', 'Only if robots.txt allows'], [FileSearch, 'Extract the fields', 'Deadline, eligibility, funding'], [Inbox, 'Wait in the review queue', 'Nothing is published until you approve']].map(([Icon, t, d], i) => (
          <li key={t}><span className="adm-flow__n" aria-hidden="true">{i + 1}</span><span className="pf-group__icon" style={{ background: 'var(--sky)' }} aria-hidden="true"><Icon size={16} /></span><span><strong>{t}</strong><span className="hint" style={{ display: 'block' }}>{d}</span></span></li>
        ))}
      </ol>
      <div className="form-grid">
        <Field label="Official URL (https)"><input name="url" className="input" type="url" required /></Field>
        <Field label="Type"><select name="type" className="select"><option value="scholarship">Scholarship</option><option value="job">Job</option></select></Field>
        <Field label="Title"><input name="title" className="input" required /></Field>
        <Field label="Organisation"><input name="org" className="input" required /></Field>
      </div>
      <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={curate.isPending}>{curate.isPending ? 'Extracting…' : 'Extract for review'}</button>
      {result && <div className="notice notice-info small"><CheckCircle2 size={16} aria-hidden="true" /> Added to the review queue. Check carefully: {result.unverifiable?.join(', ') || 'no unverifiable fields reported'}{result.flags?.length ? `. Flags: ${result.flags.join(', ')}` : ''}.</div>}
    </form>
  );
}

// Readable "extracted facts" for the review dialog (raw JSON stays available underneath).
const fmtFact = (v) => {
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x).replace(/_/g, ' '))).join(', ');
  if (typeof v === 'object') return Object.entries(v).filter(([, x]) => x != null && x !== '' && !(Array.isArray(x) && !x.length)).map(([k, x]) => `${k.replace(/_/g, ' ')}: ${Array.isArray(x) ? x.join(', ') : typeof x === 'object' ? JSON.stringify(x) : x}`).join(' · ') || null;
  return String(v).replace(/_/g, ' ');
};

const DECISIONS = [
  ['publish', 'Publish', 'btn-primary', 'Goes live, flags are cleared, and it is matched to users.'],
  ['reject', 'Reject', 'btn-danger-outline', 'Hidden from everyone; logged as rejected.'],
  ['close', 'Close', '', 'Hidden; logged as closed (a real listing that is no longer open).'],
];

function ReviewForm({ o, pending, onDecide }) {
  const [summary, setSummary] = useState(o.summary ?? '');
  const facts = [
    ['Deadline', o.deadline ? fmtDate(o.deadline, 'UTC', 'd MMM yyyy, HH:mm') + ' UTC' : null],
    ['Funding', fmtFact(o.funding_type)],
    ['Coverage', fmtFact(o.coverage)],
    ['Eligibility', fmtFact(o.eligibility)],
    ['Degree levels', fmtFact(o.degree_levels)],
    ['Documents', fmtFact(o.required_documents)],
    ['AI essay policy', fmtFact(o.ai_essay_policy)],
  ];
  const missing = facts.filter(([, v]) => !v).map(([k]) => k);
  return (
    <form className="rq" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      onDecide(e.nativeEvent.submitter.value, { summary: f.get('summary'), deadline: f.get('deadline') ? new Date(f.get('deadline')).toISOString() : null, application_url: f.get('application_url') || null });
    }}>
      <div className="row" style={{ gap: 6 }}>
        <span className="app-chip">{o.organization}</span>
        <span className="app-chip">{o.type === 'scholarship' ? 'Scholarship' : `Job · ${CATEGORY_LABEL[o.category]}`}</span>
        <span className={`link-status link-status--${o.status === 'flagged' ? 'bad' : 'unknown'}`}>{o.status === 'flagged' ? 'Flagged' : 'Pending review'}</span>
      </div>
      {o.flags?.length > 0 && (
        <div className="rq-flags" role="alert">
          <ShieldAlert size={20} aria-hidden="true" />
          <div><strong>Scam or quality flags: {o.flags.map((f) => f.replace(/_/g, ' ')).join(', ')}</strong><p className="small">Only publish if you have checked the official source yourself.</p></div>
        </div>
      )}
      <div className="rq-cols">
        <div className="stack">
          <Field label="Summary (2–3 factual sentences)" hint={`${summary.length} characters`}><textarea name="summary" className="textarea" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
          <div className="form-grid">
            <Field label="Deadline"><input name="deadline" className="input" type="datetime-local" defaultValue={o.deadline ? o.deadline.slice(0, 16) : ''} /></Field>
            <Field label="Application URL"><input name="application_url" className="input" type="url" defaultValue={o.application_url ?? ''} /></Field>
          </div>
        </div>
        <aside className="stack-sm">
          <div className="rq-source">
            <span className="hint">Check every fact against the official page. The page text is not stored.</span>
            {o.source_url && <a className="btn btn-sm" href={o.source_url} target="_blank" rel="noopener noreferrer nofollow">Open the source page</a>}
          </div>
          <dl className="ad-facts rq-facts">
            {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {missing.length > 0 && <p className="hint">Not found: {missing.join(', ')}.</p>}
          <details className="rv-about"><summary>Raw extracted data</summary><pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '8px 0 0' }}>{JSON.stringify({ deadline: o.deadline, funding_type: o.funding_type, coverage: o.coverage, eligibility: o.eligibility, degree_levels: o.degree_levels, required_documents: o.required_documents, ai_essay_policy: o.ai_essay_policy }, null, 2)}</pre></details>
        </aside>
      </div>
      <div className="rq-decide">
        {DECISIONS.map(([value, label, cls, hint]) => (
          <div key={value} className="rq-decide__opt">
            <button className={`btn ${cls}`} value={value} disabled={pending}>{label}</button>
            <span className="hint">{hint}</span>
          </div>
        ))}
      </div>
    </form>
  );
}

function ReviewQueue() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['admin', 'queue'], queryFn: async () => unwrap(await supabase.from('opportunities').select('*').in('status', ['pending_review', 'flagged']).order('created_at', { ascending: false }).limit(50)) });
  const [open, setOpen] = useState(null);
  const review = useMutation({ mutationFn: (b) => admin({ action: 'review_listing', ...b }), onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'queue'] }); setOpen(null); }, onError: (e) => toast.error(e.message) });
  if (isLoading) return <LineSkeleton />;
  if (!data.length) return <p className="link-empty"><CheckCircle2 size={18} aria-hidden="true" style={{ verticalAlign: '-4px' }} /> Nothing waiting for review.</p>;
  return (
    <>
      <p className="hint">{data.length} waiting · newest first</p>
      <ul className="list-plain stack-sm">
        {data.map((o) => (
          <li key={o.id} className={`adm-queue cat-${o.category}`}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong>{o.title}</strong> <span className="muted">· {o.organization}</span>
              <div className="row" style={{ gap: 6, marginTop: 6 }}>
                <span className={`link-status link-status--${o.status === 'flagged' ? 'bad' : 'unknown'}`}>{o.status === 'flagged' ? <><ShieldAlert size={13} aria-hidden="true" /> Flagged</> : 'Pending review'}</span>
                {(o.flags ?? []).map((f) => <span key={f} className="app-chip app-chip--urgent">{f.replace(/_/g, ' ')}</span>)}
                <span className="app-chip">{CATEGORY_LABEL[o.category]}</span>
                <span className="app-chip">{o.deadline ? `Deadline ${fmtDate(o.deadline)}` : 'No deadline'}</span>
              </div>
            </div>
            <button className="btn btn-sm btn-primary" onClick={() => setOpen(o)}>Review</button>
          </li>
        ))}
      </ul>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.title} wide>
        {open && <ReviewForm o={open} pending={review.isPending} onDecide={(decision, patch) => review.mutate({ opportunity_id: open.id, decision, patch })} />}
      </Dialog>
    </>
  );
}

function Support() {
  const [email, setEmail] = useState('');
  const view = useMutation({ mutationFn: () => admin({ action: 'support_documents', email }), onError: (e) => toast.error(e.message) });
  return (
    <div className="stack">
      <p className="notice notice-info small"><ShieldCheck size={16} aria-hidden="true" /> You can see a user's documents only while they have given support access (Settings → Privacy &amp; data). Each viewing is recorded in their activity log and they are notified. Links expire after 10 minutes.</p>
      <form className="link-add" onSubmit={(e) => { e.preventDefault(); view.mutate(); }}>
        <div className="link-add__field"><input className="link-add__input" type="email" required aria-label="User email" placeholder="user@example.com" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <button className="btn btn-primary" disabled={view.isPending}>Open documents</button>
      </form>
      {view.data && (
        <div className="pf-card stack-sm">
          <p className="small">Access granted for: <strong>{view.data.grant.reason}</strong> · until {fmtDate(view.data.grant.expires_at, 'UTC', 'd MMM yyyy, HH:mm')} UTC</p>
          <ul className="list-plain stack-sm">
            {view.data.files.map((f) => <li key={f.id} className="ad-reply" style={{ alignItems: 'center' }}><span style={{ minWidth: 0, flex: 1 }}><strong className="small">{f.file_name}</strong><span className="hint" style={{ display: 'block' }}>{f.type} · {f.version_label}</span></span>{f.url ? <a className="btn btn-sm" href={f.url} target="_blank" rel="noopener noreferrer"><Download size={14} aria-hidden="true" /> Open</a> : <span className="hint">{f.scan_status}</span>}</li>)}
            {!view.data.files.length && <li className="muted small">No documents.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One admin section per URL (/app/admin, /app/admin/sources, …), shown inside the admin console layout. */
export const ADMIN_SECTIONS = [
  { key: '', label: 'Overview', title: 'Overview', intro: 'Health of the pipeline, queues, costs and recent source runs.', Component: Health },
  { key: 'sources', label: 'Sources', title: 'Sources', intro: 'Where listings come from. A source runs only after its terms review is recorded.', Component: Sources },
  { key: 'review', label: 'Review queue', title: 'Review queue', intro: 'Listings that need a person to check them before they are shown.', Component: ReviewQueue },
  { key: 'curation', label: 'Add a listing', title: 'Add a listing', intro: 'Add a scholarship or job from its official page.', Component: Curation },
  { key: 'support', label: 'Support', title: 'Support', intro: "Open a user's documents while they have given support access.", Component: Support },
];

export default function AdminPage() {
  const { section = '' } = useParams();
  const s = ADMIN_SECTIONS.find((x) => x.key === section);
  if (!s) return <Navigate to="/app/admin" replace />;
  const { Component } = s;
  return (
    <div className="stack">
      <header>
        <h1 className="page-title">{s.title}</h1>
        <p className="muted">{s.intro} Every action here is logged.</p>
      </header>
      <Component />
    </div>
  );
}
