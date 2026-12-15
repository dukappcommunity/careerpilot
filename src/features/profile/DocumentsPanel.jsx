// Documents: resume versions (default per opportunity type), transcripts, certificates, passports, etc.
import { useState } from 'react';
import { toast } from '@/lib/toast';
import { CircleAlert, CircleCheck, Download, FileCheck2, FileText, FileUp, Loader2, Plus, ScanSearch, ShieldCheck, Sparkles, Star, Trash2, UploadCloud } from 'lucide-react';
import { DOC_TYPES, MAX_UPLOAD_BYTES, RESUME_MIME } from '@core/schemas.js';
import { useDeleteDocument, useDocuments, useUpdateDocument, useUploadDocument } from '@/hooks/useProfile';
import { signedUrl } from '@/lib/supabase';
import { EmptyState, LineSkeleton } from '@/components/ui';
import { fmtDate } from '@/lib/format';

const TYPE_LABEL = { resume: 'Resume / CV', cover_letter: 'Cover letter', transcript: 'Transcript', certificate: 'Certificate', recommendation: 'Recommendation letter', passport: 'Passport', language_test: 'Language test', other: 'Other' };
const OTHER_MIME = [...RESUME_MIME, 'image/png', 'image/jpeg', 'image/webp'];

/** Plain-language check of a chosen resume file. Returns an error message, or null when it can be uploaded. */
export function resumeFileProblem(file) {
  return fileProblem(file, 'resume');
}

/** Same check for any document type: resumes and cover letters are PDF/DOCX; other documents may also be images. */
export function fileProblem(file, type) {
  if (!file) return 'Choose a file.';
  const textOnly = ['resume', 'cover_letter'].includes(type);
  const okType = (textOnly ? RESUME_MIME : OTHER_MIME).includes(file.type) || (textOnly ? /\.(pdf|docx)$/i : /\.(pdf|docx|png|jpe?g|webp)$/i).test(file.name);
  if (!okType) return textOnly ? 'That file type is not supported. Upload a PDF or DOCX.' : 'That file type is not supported. Upload a PDF, DOCX or image.';
  if (file.size > MAX_UPLOAD_BYTES) return 'That file is over 10 MB. Save a smaller copy and try again.';
  if (file.size === 0) return 'That file is empty.';
  return null;
}

const kb = (n) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Onboarding resume step: drag-and-drop zone with clear states (ready, working, failed).
 * Progress is honest: one request uploads, scans and (with AI consent) reads the file, so we list what happens
 * instead of showing a fake percentage.
 */
export function ResumeDropzone({ aiReading, onUploaded }) {
  const upload = useUploadDocument();
  const { data: docs } = useDocuments();
  const [drag, setDrag] = useState(false);
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const existing = (docs ?? []).find((d) => d.type === 'resume' && d.is_default) ?? (docs ?? []).find((d) => d.type === 'resume');

  const send = async (f) => {
    const problem = resumeFileProblem(f);
    setFile(f ?? null);
    setError(problem);
    if (problem) return;
    try {
      const { result, doc } = await upload.mutateAsync({ file: f, type: 'resume', version_label: 'Default', is_default: !existing });
      if (result?.parsed === false && result.message) toast.info(result.message);
      else toast.success(result?.parsed ? 'Resume read. Check your profile next.' : 'Resume uploaded and checked.');
      onUploaded?.(doc, result);
    } catch (e) {
      setError(e.message || 'The upload did not finish. Try again.');
    }
  };
  const busy = upload.isPending;
  const steps = [
    [UploadCloud, 'Uploading privately'],
    [ScanSearch, 'Scanning for viruses'],
    ...(aiReading ? [[Sparkles, 'Reading your experience, education and skills']] : []),
  ];

  return (
    <div className="stack">
      {busy ? (
        <div className="dz dz--busy" role="status" aria-live="polite">
          <div className="dz__file"><FileText size={20} aria-hidden="true" /><span><strong>{file?.name}</strong><span className="hint" style={{ display: 'block' }}>{file ? kb(file.size) : ''}</span></span></div>
          <ul className="dz__steps">{steps.map(([Icon, t]) => <li key={t}><Icon size={16} aria-hidden="true" />{t}</li>)}</ul>
          <p className="dz__wait"><Loader2 size={16} className="spin" aria-hidden="true" /> Working on it. This usually takes under 30 seconds.</p>
        </div>
      ) : (
        <label
          className="dz" data-drag={drag} data-error={!!error}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files?.[0]); }}
        >
          <input type="file" className="sr-only" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { send(e.target.files?.[0]); e.target.value = ''; }} />
          <span className="dz__icon" aria-hidden="true">{error ? <CircleAlert size={28} /> : <FileUp size={28} />}</span>
          <span className="dz__title">{error ? 'Let\u2019s try that again' : drag ? 'Drop it here' : <><span className="dz--pointer">Drag your resume here</span><span className="dz--touch">Choose your resume</span></>}</span>
          <span className="hint">{error ? <span className="error-text" role="alert">{error}</span> : <><span className="dz--pointer">or <span className="dz__browse">browse your files</span></span><span className="dz--touch"><span className="dz__browse">Tap to pick a file</span></span></>}</span>
          <span className="dz__formats"><span className="chip">PDF</span><span className="chip">DOCX</span><span className="hint">up to 10 MB</span></span>
        </label>
      )}

      {existing && !busy && (
        <div className="dz-existing">
          <FileCheck2 size={18} aria-hidden="true" />
          <span style={{ flex: 1, minWidth: 0 }}>You already uploaded <strong>{existing.file_name}</strong>.</span>
          <button type="button" className="btn btn-sm" onClick={() => onUploaded?.(existing, null)}>Use this one</button>
        </div>
      )}

      <ol className="dz-next">
        <li><span>1</span><div><strong>{aiReading ? 'We read it for you' : 'You fill in your profile'}</strong><span className="hint">{aiReading ? 'Experience, education, skills and languages are pulled out for you.' : 'AI reading is off, so nothing is read automatically.'}</span></div></li>
        <li><span>2</span><div><strong>You check every section</strong><span className="hint">Only facts you confirm are ever used.</span></div></li>
        <li><span>3</span><div><strong>Matches start</strong><span className="hint">New listings are scored against your profile daily.</span></div></li>
      </ol>
      <p className="hint dz-privacy"><ShieldCheck size={14} aria-hidden="true" /> Files are private, scanned before use, and only shared with an employer when you approve an application.</p>
    </div>
  );
}

// Documents scholarships and applications commonly ask for (shown as a checklist).
const CHECKLIST = ['resume', 'cover_letter', 'transcript', 'certificate', 'recommendation', 'language_test', 'passport'];
const DAY = 86400000;
const NOUN = { resume: 'resume', cover_letter: 'cover letter', transcript: 'transcript', certificate: 'certificate', recommendation: 'recommendation letter', passport: 'passport', language_test: 'language test result', other: 'document' };

function expiryBadge(expires) {
  if (!expires) return null;
  const days = Math.ceil((new Date(expires) - Date.now()) / DAY);
  if (days < 0) return ['bad', `Expired ${fmtDate(expires)}`];
  if (days <= 30) return ['warn', `Expires in ${days} day${days === 1 ? '' : 's'}`];
  return ['muted', `Expires ${fmtDate(expires)}`];
}

const SCAN = { clean: ['ok', 'Safe'], pending: ['warn', 'Checking'], infected: ['bad', 'Blocked'], error: ['bad', 'Could not check'] };
const extOf = (d) => (d.mime === 'application/pdf' ? 'PDF' : d.mime?.includes('wordprocessingml') ? 'DOCX' : d.mime?.startsWith('image/') ? 'IMG' : 'FILE');

/** Upload any document: type chips, optional name and expiry, then drop or pick the file. */
function DocumentUploader({ type, setType }) {
  const upload = useUploadDocument();
  const [label, setLabel] = useState('');
  const [expires, setExpires] = useState('');
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState(null);
  const [file, setFile] = useState(null);
  const textOnly = ['resume', 'cover_letter'].includes(type);
  const send = async (f) => {
    const problem = fileProblem(f, type);
    setFile(f ?? null);
    setError(problem);
    if (problem) return;
    try {
      const { result } = await upload.mutateAsync({ file: f, type, version_label: label || (type === 'resume' ? 'Default' : TYPE_LABEL[type]), expires_at: expires || null, is_default: false });
      if (result?.parsed === false && result.message) toast.info(result.message);
      else toast.success(type === 'resume' && result?.parsed ? 'Resume read. Check your profile below.' : 'Uploaded and checked.');
      setLabel('');
      setExpires('');
    } catch (e) {
      setError(e.message || 'The upload did not finish. Try again.');
    }
  };
  return (
    <div className="pf-card stack" id="upload-doc">
      <div className="field">
        <span className="label" id="doc-type-l">What are you adding?</span>
        <div className="choice-chips" role="group" aria-labelledby="doc-type-l">
          {DOC_TYPES.map((t) => <button key={t} type="button" className="choice-chip" aria-pressed={type === t} onClick={() => { setType(t); setError(null); }}>{TYPE_LABEL[t]}</button>)}
        </div>
      </div>
      <div className="form-grid">
        <label className="field"><span className="label">Name this version (optional)</span><input className="input" placeholder={type === 'resume' ? 'e.g. Data, Software, Academic CV' : TYPE_LABEL[type]} value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        {['passport', 'language_test', 'certificate'].includes(type) && <label className="field"><span className="label">Expires on (optional)</span><input type="date" className="input" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>}
      </div>
      {upload.isPending ? (
        <div className="dz dz--compact dz--busy" role="status" aria-live="polite">
          <p className="dz__wait"><Loader2 size={16} className="spin" aria-hidden="true" /> Uploading <strong>{file?.name}</strong> and {type === 'resume' ? 'reading it' : 'scanning it'}…</p>
        </div>
      ) : (
        <label className="dz dz--compact" data-drag={drag} data-error={!!error}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); send(e.dataTransfer.files?.[0]); }}>
          <input type="file" className="sr-only" accept={textOnly ? '.pdf,.docx' : '.pdf,.docx,.png,.jpg,.jpeg,.webp'} onChange={(e) => { send(e.target.files?.[0]); e.target.value = ''; }} />
          <span className="dz__icon dz__icon--sm" aria-hidden="true">{error ? <CircleAlert size={22} /> : <FileUp size={22} />}</span>
          <span style={{ minWidth: 0 }}>
            <span className="dz__title dz__title--sm"><span className="dz--pointer">Drop your {NOUN[type]} here or <span className="dz__browse">browse</span></span><span className="dz--touch">Tap to add your {NOUN[type]}</span></span>
            {error ? <span className="error-text" role="alert" style={{ display: 'block' }}>{error}</span> : <span className="hint" style={{ display: 'block' }}>{textOnly ? 'PDF or DOCX' : 'PDF, DOCX or image'}, up to 10 MB. Private and scanned before use.</span>}
          </span>
        </label>
      )}
    </div>
  );
}

export default function DocumentsPanel() {
  const { data, isLoading } = useDocuments();
  const update = useUpdateDocument();
  const del = useDeleteDocument();
  const [type, setType] = useState('resume');
  const [confirmDelete, setConfirmDelete] = useState(null);
  if (isLoading) return <LineSkeleton />;
  const docs = data ?? [];
  const have = new Set(docs.map((d) => d.type));
  const open = async (d) => window.open(await signedUrl(d.storage_key), '_blank', 'noopener');
  const setDefaultFor = (d, kind, on) => update.mutate({ id: d.id, default_for: on ? [...new Set([...(d.default_for ?? []), kind])] : (d.default_for ?? []).filter((k) => k !== kind) });
  const addType = (t) => {
    setType(t);
    document.getElementById('upload-doc')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const groups = DOC_TYPES.map((t) => [t, docs.filter((d) => d.type === t)]).filter(([, list]) => list.length);
  return (
    <div className="stack">
      <div className="doc-checklist" aria-label="Document checklist">
        {CHECKLIST.map((t) => (have.has(t)
          ? <span key={t} className="doc-check doc-check--done"><CircleCheck size={14} aria-hidden="true" />{TYPE_LABEL[t]}<span className="sr-only"> (added)</span></span>
          : <button key={t} type="button" className="doc-check" onClick={() => addType(t)}><Plus size={14} aria-hidden="true" />{TYPE_LABEL[t]}</button>))}
      </div>

      <DocumentUploader type={type} setType={setType} />

      {!docs.length ? <EmptyState icon={FileUp} title="No documents yet">Upload your resume to get started; add transcripts and certificates for scholarships.</EmptyState> : groups.map(([t, list]) => (
        <section key={t} className="stack-sm" aria-labelledby={`docs-${t}`}>
          <h3 id={`docs-${t}`} className="pf-card__title">{TYPE_LABEL[t]} <span className="doc-count">{list.length}</span></h3>
          <ul className="list-plain stack-sm">
            {list.map((d) => {
              const [scanTone, scanText] = SCAN[d.scan_status] ?? SCAN.error;
              const exp = expiryBadge(d.expires_at);
              return (
                <li key={d.id} className="doc-card">
                  <span className={`doc-ext doc-ext--${extOf(d).toLowerCase()}`} aria-hidden="true">{extOf(d)}</span>
                  <div className="doc-card__body">
                    <div className="doc-card__name">{d.file_name}</div>
                    <div className="hint">{d.version_label} · {kb(d.size_bytes ?? 0)} · added {fmtDate(d.created_at)}</div>
                    <div className="doc-card__tags">
                      <span className={`link-status link-status--${scanTone === 'ok' ? 'ok' : scanTone === 'bad' ? 'bad' : 'unknown'}`}>{scanTone === 'ok' ? <ShieldCheck size={13} aria-hidden="true" /> : scanTone === 'bad' ? <CircleAlert size={13} aria-hidden="true" /> : <Loader2 size={13} className="spin" aria-hidden="true" />} {scanText}</span>
                      {exp && <span className={`doc-exp doc-exp--${exp[0]}`}>{exp[1]}</span>}
                      {d.type === 'resume' ? (
                        <>
                          <button type="button" className="doc-default" aria-pressed={(d.default_for ?? []).includes('job')} onClick={() => setDefaultFor(d, 'job', !(d.default_for ?? []).includes('job'))}><Star size={13} aria-hidden="true" /> Default for jobs</button>
                          <button type="button" className="doc-default" aria-pressed={(d.default_for ?? []).includes('scholarship')} onClick={() => setDefaultFor(d, 'scholarship', !(d.default_for ?? []).includes('scholarship'))}><Star size={13} aria-hidden="true" /> Default for scholarships</button>
                        </>
                      ) : (
                        <button type="button" className="doc-default" aria-pressed={!!d.is_default} onClick={() => update.mutate({ id: d.id, is_default: !d.is_default })}><Star size={13} aria-hidden="true" /> {d.is_default ? 'Default' : 'Make default'}</button>
                      )}
                    </div>
                  </div>
                  <div className="doc-card__actions">
                    {confirmDelete === d.id ? (
                      <>
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => { del.mutate(d); setConfirmDelete(null); }}>Delete</button>
                        <button type="button" className="btn btn-sm" onClick={() => setConfirmDelete(null)}>Keep</button>
                      </>
                    ) : (
                      <>
                        {d.scan_status === 'clean' && <button type="button" className="btn btn-sm icon-btn" aria-label={`Download ${d.file_name}`} onClick={() => open(d)}><Download size={16} /></button>}
                        <button type="button" className="btn btn-sm icon-btn" aria-label={`Delete ${d.file_name}`} onClick={() => setConfirmDelete(d.id)}><Trash2 size={16} /></button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
