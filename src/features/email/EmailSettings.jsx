// Connect Gmail / Outlook with the narrowest scopes; show status, scopes granted and a Disconnect (revoke) button.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from '@/lib/toast';
import { Mail, Unplug } from 'lucide-react';
import { callFunction, supabase } from '@/lib/supabase';
import { useEmailAccounts } from '@/hooks/useDashboard';
import { useEmailAction } from '@/hooks/useApplications';
import { useConsents, useSetConsent } from '@/hooks/useProfile';
import { EmptyState, LineSkeleton } from '@/components/ui';
import { CONSENT_TEXT } from '../settings/PrivacySettings';

const MESSAGES = {
  connected: ['success', 'Mailbox connected.'], cancelled: ['info', 'Connection cancelled.'], expired: ['warning', 'That link expired. Try again.'],
  scope_denied: ['warning', 'Sending permission was not granted, so we cannot send from this mailbox.'], no_offline_access: ['warning', 'We need offline access to send later. Try again and accept all requested permissions.'],
  error: ['error', 'Could not connect the mailbox.'],
};
const scopeLabel = (s) => (/gmail\.send|Mail\.Send/i.test(s) ? 'Send email' : /compose|ReadWrite/i.test(s) ? 'Create drafts' : /readonly|Mail\.Read$/i.test(s) ? 'Read replies in application threads' : null);

export default function EmailSettings() {
  const [params, setParams] = useSearchParams();
  const { data: accounts, isLoading, refetch } = useEmailAccounts();
  const { data: consents } = useConsents();
  const setConsent = useSetConsent();
  const action = useEmailAction();
  const [replies, setReplies] = useState(false);

  useEffect(() => {
    const m = MESSAGES[params.get('email')];
    if (m) {
      toast[m[0]](m[1]);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const connect = async (provider) => {
    try {
      const { url } = await callFunction('email-oauth-start', { provider, reply_tracking: replies });
      window.location.assign(url);
    } catch (e) {
      toast.error(e.message);
    }
  };

  return (
    <div className="stack">
      <p className="muted">Applications go out from your own address. We draft each email and only send it after you approve that exact message. Without a mailbox, you get a ready-to-send copy instead.</p>
      <label className="card checkbox" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={consents?.email_access ?? false} onChange={(e) => setConsent.mutate({ purpose: 'email_access', granted: e.target.checked })} />
        <span><strong>{CONSENT_TEXT.email_access.title}</strong><br /><span className="small muted">{CONSENT_TEXT.email_access.body}</span></span>
      </label>
      <label className="card checkbox" style={{ alignItems: 'flex-start' }}>
        <input type="checkbox" checked={replies} onChange={(e) => { setReplies(e.target.checked); setConsent.mutate({ purpose: 'reply_tracking', granted: e.target.checked }); }} />
        <span><strong>{CONSENT_TEXT.reply_tracking.title} (optional)</strong><br /><span className="small muted">{CONSENT_TEXT.reply_tracking.body} Google treats this as a sensitive permission.</span></span>
      </label>
      <div className="row">
        <button className="btn btn-primary" disabled={!consents?.email_access} onClick={() => connect('gmail')}><Mail size={16} /> Connect Gmail</button>
        <button className="btn btn-primary" disabled={!consents?.email_access} onClick={() => connect('outlook')}><Mail size={16} /> Connect Outlook</button>
      </div>

      {isLoading ? <LineSkeleton /> : !accounts?.length ? (
        <EmptyState icon={Mail} title="No mailbox connected">Connect one to send approved application emails from your own address.</EmptyState>
      ) : (
        <ul className="list-plain stack-sm">
          {accounts.map((a) => (
            <li key={a.id} className="card spread">
              <div>
                <strong>{a.address}</strong> <span className="muted small">({a.provider})</span>
                <div className="small">Status: <span className={`state state-${a.status === 'connected' ? 'filled' : 'missing'}`}>{a.status}</span>{a.last_error ? ` · ${a.last_error}` : ''}</div>
                <div className="small muted">Permissions: {[...new Set((a.scopes ?? []).map(scopeLabel).filter(Boolean))].join(', ') || '–'}</div>
              </div>
              <div className="row">
                {a.reply_tracking && a.status === 'connected' && <button className="btn btn-sm" onClick={async () => { await supabase.from('email_accounts').update({ reply_tracking: false }).eq('id', a.id); setConsent.mutate({ purpose: 'reply_tracking', granted: false }); refetch(); }}>Stop reply tracking</button>}
                {a.status === 'connected' && <button className="btn btn-sm" onClick={() => window.confirm(`Disconnect ${a.address}? We will revoke access and delete the stored token.`) && action.mutate({ action: 'disconnect', account_id: a.id }, { onSuccess: () => toast.success('Disconnected and revoked.') })}><Unplug size={16} /> Disconnect</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
