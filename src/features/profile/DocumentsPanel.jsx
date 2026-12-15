// Documents: resume versions (default per opportunity type), transcripts, certificates, passports, etc.
import { useState } from 'react';
import { toast } from '@/lib/toast';
import { CircleAlert, Download, FileCheck2, FileText, FileUp, Loader2, ScanSearch, ShieldCheck, Sparkles, Star, Trash2, UploadCloud } from 'lucide-react';
import { DOC_TYPES, MAX_UPLOAD_BYTES, RESUME_MIME } from '@core/schemas.js';
import { useDeleteDocument, useDocuments, useUpdateDocument, useUploadDocument } from '@/hooks/useProfile';
import { signedUrl } from '@/lib/supabase';
import { EmptyState, LineSkeleton } from '@/components/ui';
import { fmtDate } from '@/lib/format';

const TYPE_LABEL = { resume: 'Resume / CV', cover_letter: 'Cover letter', transcript: 'Transcript', certificate: 'Certificate', recommendation: 'Recommendation letter', passport: 'Passport', language_test: 'Language test', other: 'Other' };
const OTHER_MIME = [...RESUME_MIME, 'image/png', 'image/jpeg', 'image/webp'];

export function UploadForm({ defaultType = 'resume', onUploaded }) {
  const upload = useUploadDocument();
  const [type, setType] = useState(defaultType);
  const [label, setLabel] = useState('');
  const [expires, setExpires] = useState('');
  const onFile = async (file) => {
    if (!file) return;
    const allowed = type === 'resume' ? RESUME_MIME : OTHER_MIME;
    if (!allowed.includes(file.type)) return toast.error(type === 'resume' ? 'Upload a PDF or DOCX file.' : 'Upload a PDF, DOCX or image.');
    if (file.size > MAX_UPLOAD_BYTES) return toast.error('Files must be 10 MB or smaller.');
    try {
      const { result, doc } = await upload.mutateAsync({ file, type, version_label: label || (type === 'resume' ? 'Default' : TYPE_LABEL[type]), expires_at: expires || null, is_default: false });
      if (result?.parsed === false && result.message) toast.info(result.message);
      else toast.success(type === 'resume' && result?.parsed ? 'Resume read. Check your profile below.' : 'Uploaded and checked.');
      onUploaded?.(doc, result);
    } catch (e) {
      toast.error(e.message);
    }
  };
  return (
    <div className="card stack-sm">
      <div className="form-grid">
        <label className="field"><span className="label">Type</span><select className="select" value={type} onChange={(e) => setType(e.target.value)}>{DOC_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></label>
        <label className="field"><span className="label">Version name</span><input className="input" placeholder={type === 'resume' ? 'e.g. Software, Data, Academic CV' : ''} value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        {['passport', 'language_test', 'certificate'].includes(type) && <label className="field"><span className="label">Expires on (optional)</span><input type="date" className="input" value={expires} onChange={(e) => setExpires(e.target.value)} /></label>}
      </div>
      <label className="btn btn-primary" style={{ alignSelf: 'flex-start' }} aria-busy={upload.isPending}>
        <FileUp size={16} /> {upload.isPending ? (type === 'resume' ? 'Uploading and reading…' : 'Uploading and checking…') : 'Choose a file'}
        <input type="file" className="sr-only" accept={type === 'resume' ? '.pdf,.docx' : '.pdf,.docx,.png,.jpg,.jpeg,.webp'} disabled={upload.isPending} onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <p className="hint">PDF or DOCX up to 10 MB. Files are private, scanned before use, and only shared when you approve an application.</p>
    </div>
  );
}

/** Plain-language check of a chosen resume file. Returns an error message, or null when it can be uploaded. */
export function resumeFileProblem(file) {
  if (!file) return 'Choose a file.';
  if (!RESUME_MIME.includes(file.type) && !/\.(pdf|docx)$/i.test(file.name)) return 'That file type is not supported. Upload a PDF or DOCX.';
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

export default function DocumentsPanel() {
  const { data, isLoading } = useDocuments();
  const update = useUpdateDocument();
  const del = useDeleteDocument();
  if (isLoading) return <LineSkeleton />;
  const open = async (d) => window.open(await signedUrl(d.storage_key), '_blank', 'noopener');
  const setDefaultFor = (d, kind, on) => update.mutate({ id: d.id, default_for: on ? [...new Set([...(d.default_for ?? []), kind])] : (d.default_for ?? []).filter((k) => k !== kind) });
  return (
    <div className="stack">
      <UploadForm />
      {!data?.length ? <EmptyState icon={FileUp} title="No documents yet">Upload your resume to get started; add transcripts and certificates for scholarships.</EmptyState> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead><tr><th>Document</th><th>Type</th><th>Check</th><th>Default for</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id}>
                  <td>{d.file_name}<div className="small muted">{d.version_label} · {Math.round(d.size_bytes / 1024)} KB · {fmtDate(d.created_at)}{d.expires_at ? ` · expires ${fmtDate(d.expires_at)}` : ''}</div></td>
                  <td>{TYPE_LABEL[d.type]}</td>
                  <td><span className={`state state-${d.scan_status === 'clean' ? 'filled' : d.scan_status === 'pending' ? 'generated' : 'missing'}`}>{d.scan_status === 'clean' ? 'Safe' : d.scan_status === 'pending' ? 'Checking' : 'Blocked'}</span></td>
                  <td>
                    {d.type === 'resume' ? (
                      <div className="stack-sm">
                        <label className="checkbox small"><input type="checkbox" checked={(d.default_for ?? []).includes('job')} onChange={(e) => setDefaultFor(d, 'job', e.target.checked)} /> Jobs</label>
                        <label className="checkbox small"><input type="checkbox" checked={(d.default_for ?? []).includes('scholarship')} onChange={(e) => setDefaultFor(d, 'scholarship', e.target.checked)} /> Scholarships</label>
                      </div>
                    ) : (
                      <button className="btn btn-sm btn-ghost" aria-pressed={d.is_default} onClick={() => update.mutate({ id: d.id, is_default: !d.is_default })}><Star size={14} /> {d.is_default ? 'Default' : 'Make default'}</button>
                    )}
                  </td>
                  <td className="row" style={{ flexWrap: 'nowrap' }}>
                    {d.scan_status === 'clean' && <button className="btn btn-sm icon-btn" aria-label={`Download ${d.file_name}`} onClick={() => open(d)}><Download size={16} /></button>}
                    <button className="btn btn-sm icon-btn" aria-label={`Delete ${d.file_name}`} onClick={() => window.confirm(`Delete ${d.file_name}?`) && del.mutate(d)}><Trash2 size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
