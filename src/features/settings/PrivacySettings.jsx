import { useState } from 'react';
import { toast } from '@/lib/toast';
import { Bot, Building2, Download, MailCheck, Reply, Sparkles, Trash2 } from 'lucide-react';
import { Toggle } from './FormParts';
import { callFunction } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { useConsents, useSetConsent } from '@/hooks/useProfile';
import { Dialog } from '@/components/ui';
import SupportAccess from './SupportAccess';

export const CONSENT_TEXT = {
  matching: { title: 'Match me with listings', body: 'Compare your profile and preferences with job and scholarship listings to score and explain matches. Your data stays in CareerPilot.' },
  ai_drafting: { title: 'Use AI to read my resume and draft text', body: 'Send your resume and profile to our AI provider (Anthropic, Claude) to parse your resume and draft cover letters, emails and answers. The provider does not train on this data. Drafts only use facts from your profile, and you review everything.' },
  email_access: { title: 'Send applications from my mailbox', body: 'Let CareerPilot create drafts and send application emails from your Gmail or Outlook, only after you approve each one (or a standing rule you set). We never read your inbox for this.' },
  reply_tracking: { title: 'Track replies to my applications', body: 'Read replies only in the email threads CareerPilot started, to suggest status updates. Unrelated mail is never read or stored.' },
  employer_sharing: { title: 'Share my application with employers', body: 'When you approve an application, the exact fields and files shown in the preview are sent to that organisation. Nothing else is shared.' },
};

const CONSENT_ICON = { matching: Sparkles, ai_drafting: Bot, email_access: MailCheck, reply_tracking: Reply, employer_sharing: Building2 };

export default function PrivacySettings() {
  const { signOut } = useAuth();
  const { data: consents } = useConsents();
  const setConsent = useSetConsent();
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const doExport = async () => {
    setExporting(true);
    try {
      const { url } = await callFunction('export-data');
      window.location.assign(url);
      toast.success('Your export is downloading (link valid for 10 minutes).');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setExporting(false);
    }
  };
  const doDelete = async () => {
    try {
      await callFunction('delete-account', { confirm: 'DELETE' });
      await signOut();
      window.location.assign('/');
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="stack">
      <section className="pf-card stack" aria-labelledby="consent-h">
        <div>
          <h2 id="consent-h" className="pf-card__title">What you allow</h2>
          <p className="hint">Each permission is separate. Turning one off takes effect straight away.</p>
        </div>
        <div className="stack-sm">
          {Object.entries(CONSENT_TEXT).map(([k, c]) => {
            const Icon = CONSENT_ICON[k] ?? Sparkles;
            return (
              <div key={k} className="pv-consent">
                <span className="pf-group__icon" style={{ background: 'var(--sky)' }} aria-hidden="true"><Icon size={16} /></span>
                <Toggle label={c.title} hint={c.body} checked={consents?.[k] ?? false} onChange={(e) => setConsent.mutate({ purpose: k, granted: e.target.checked })} />
              </div>
            );
          })}
        </div>
      </section>
      <SupportAccess />
      <section className="pf-card stack" aria-labelledby="export-h">
        <h2 id="export-h" className="pf-card__title">Your data</h2>
        <div className="pv-row">
          <div style={{ minWidth: 0 }}><strong>Export your data</strong><p className="hint">A ZIP with everything we hold about you (JSON) and all your files.</p></div>
          <button className="btn" onClick={doExport} disabled={exporting}><Download size={16} /> {exporting ? 'Preparing…' : 'Export all my data'}</button>
        </div>
      </section>
      <section className="pv-danger" aria-labelledby="del-h">
        <div style={{ minWidth: 0 }}>
          <h2 id="del-h" className="pv-danger__title">Delete your account</h2>
          <p className="small">Deletes your profile, documents, applications and matches now, and revokes mailbox access. This cannot be undone.</p>
        </div>
        <button className="btn btn-danger" onClick={() => setDeleting(true)}><Trash2 size={16} /> Delete my account</button>
      </section>
      <Dialog open={deleting} onClose={() => setDeleting(false)} title="Delete your account?">
        <div className="stack">
          <p>Type <strong>DELETE</strong> to confirm. Consider exporting your data first.</p>
          <input className="input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} aria-label="Type DELETE to confirm" />
          <div className="row"><button className="btn btn-danger" disabled={confirmText !== 'DELETE'} onClick={doDelete}>Delete everything</button><button className="btn" onClick={() => setDeleting(false)}>Cancel</button></div>
        </div>
      </Dialog>
    </div>
  );
}
