// Checklist of exactly what is missing, each with a one-click fix (upload here, answer here, or go to the field).
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from '@/lib/toast';
import { AlertCircle } from 'lucide-react';
import { useSaveOverrides } from '@/hooks/useApplications';
import { useSaveAnswer, useUploadDocument } from '@/hooks/useProfile';
import { DOC_TYPES, MAX_UPLOAD_BYTES } from '@core/schemas.js';

function Fix({ item, application }) {
  const [value, setValue] = useState('');
  const saveOverride = useSaveOverrides();
  const saveAnswer = useSaveAnswer();
  const upload = useUploadDocument();
  const { fix } = item;

  if (fix?.kind === 'document') {
    const type = DOC_TYPES.includes(fix.doc_type) ? fix.doc_type : 'other';
    return (
      <label className="btn btn-sm">
        {upload.isPending ? 'Uploading…' : 'Upload'}
        <input type="file" className="sr-only" accept=".pdf,.docx,.png,.jpg" onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > MAX_UPLOAD_BYTES) return toast.error('Files must be 10 MB or smaller.');
          try {
            await upload.mutateAsync({ file, type, parse: false });
            await saveOverride.mutateAsync({ application, overrides: {} });
            toast.success('Uploaded and checked.');
          } catch (err) {
            toast.error(err.message);
          }
        }} />
      </label>
    );
  }
  if (fix?.kind === 'profile') return <Link className="btn btn-sm" to="/app/profile">Fix in profile</Link>;
  if (fix?.kind === 'draft' || fix?.kind === 'edit') return <Link className="btn btn-sm" to={`/app/applications/${application.id}/review`}>Write it</Link>;
  // Answer here: for this application only (sensitive) or also save to the answer bank.
  const sensitive = fix?.kind === 'answer_here';
  return (
    <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={async (e) => {
      e.preventDefault();
      if (!value.trim()) return;
      if (!sensitive) await saveAnswer.mutateAsync({ question_key: item.key, label: item.label, answer: value.trim() });
      await saveOverride.mutateAsync({ application, overrides: { [item.key]: value.trim() } });
    }}>
      <label className="sr-only" htmlFor={`fix-${item.key}`}>{item.label}</label>
      <input id={`fix-${item.key}`} className="input" style={{ minHeight: 36 }} value={value} onChange={(e) => setValue(e.target.value)} placeholder={sensitive ? 'Answer for this application only' : 'Your answer'} />
      <button className="btn btn-sm btn-primary">Save</button>
    </form>
  );
}

export default function MissingItems({ application }) {
  const items = application.missing_items ?? [];
  if (!items.length) return null;
  return (
    <section className="notice notice-warn" aria-labelledby="missing-h" style={{ flexDirection: 'column' }}>
      <h2 id="missing-h" className="row" style={{ fontSize: 17 }}><AlertCircle size={18} aria-hidden="true" /> Missing before this can go out ({items.length})</h2>
      <ul className="list-plain stack-sm">
        {items.map((m) => (
          <li key={m.key} className="spread" style={{ borderTop: '1px solid #f1d39b', paddingTop: 8 }}>
            <div><strong>{m.label}</strong><div className="small">{m.reason}</div></div>
            <Fix item={m} application={application} />
          </li>
        ))}
      </ul>
    </section>
  );
}
