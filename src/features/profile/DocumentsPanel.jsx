// Documents: resume versions (default per opportunity type), transcripts, certificates, passports, etc.
import { useState } from 'react';
import { toast } from '@/lib/toast';
import { Download, FileUp, Star, Trash2 } from 'lucide-react';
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
