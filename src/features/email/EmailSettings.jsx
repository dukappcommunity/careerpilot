// Connect Gmail / Outlook with the narrowest scopes; show status, scopes granted and a Disconnect (revoke) button.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from '@/lib/toast';
import { CheckCircle2, Mail, MailCheck, Reply, Unplug } from 'lucide-react';
import { Group, Toggle } from '../settings/FormParts';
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

  const canConnect = !!consents?.email_access;
  return (
    <div className="stack">
      <p className="muted">Applications go out from your own address. We draft each email and only send it after you approve that exact message. Without a mailbox, you get a ready-to-send copy instead.</p>

      <div className="pf-card stack">
        <h2 className="pf-card__title">1 · Permissions</h2>
        <Group icon={MailCheck} tone="sky" title={CONSENT_TEXT.email_access.title} hint="Needed to connect a mailbox.">
          <Toggle label="Allow sending from my mailbox" hint={CONSENT_TEXT.email_access.body} checked={consents?.email_access ?? false} onChange={(e) => setConsent.mutate({ purpose: 'email_access', granted: e.target.checked })} />
        </Group>
        <Group icon={Reply} tone="lavender" title={`${CONSENT_TEXT.reply_tracking.title} (optional)`} hint="Google treats this as a sensitive permission.">
          <Toggle label="Track replies" hint={CONSENT_TEXT.reply_tracking.body} checked={replies} onChange={(e) => { setReplies(e.target.checked); setConsent.mutate({ purpose: 'reply_tracking', granted: e.target.checked }); }} />
        </Group>
      </div>

      <div className="pf-card stack">
        <h2 className="pf-card__title">2 · Connect a mailbox</h2>
        <div className="em-providers">
          {[['gmail', 'Gmail', 'Google Workspace or personal Gmail'], ['outlook', 'Outlook', 'Microsoft 365, Outlook.com or Hotmail']].map(([id, name, hint]) => (
            <div key={id} className="em-provider">
              <span className="em-provider__icon" aria-hidden="true"><Mail size={20} /></span>
              <div style={{ minWidth: 0, flex: 1 }}><strong>{name}</strong><span className="hint" style={{ display: 'block' }}>{hint}</span></div>
              <button className="btn btn-sm btn-primary" disabled={!canConnect} onClick={() => connect(id)}>Connect {name}</button>
            </div>
          ))}
        </div>
        {!canConnect && <p className="hint">Turn on “Allow sending from my mailbox” above first.</p>}
      </div>

      {isLoading ? <LineSkeleton /> : !accounts?.length ? (
        <EmptyState icon={Mail} title="No mailbox connected">Connect one to send approved application emails from your own address.</EmptyState>
      ) : (
        <section className="pf-card stack" aria-labelledby="acc-h">
          <h2 id="acc-h" className="pf-card__title">Connected</h2>
          <ul className="list-plain stack-sm">
            {accounts.map((a) => (
              <li key={a.id} className="em-account">
                <span className="em-provider__icon" style={{ background: a.status === 'connected' ? 'var(--mint)' : 'var(--danger-bg)' }} aria-hidden="true">{a.status === 'connected' ? <CheckCircle2 size={20} /> : <Unplug size={20} />}</span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{a.address}</strong> <span className="hint">({a.provider})</span>
                  <div className="row" style={{ gap: 6, marginTop: 4 }}>
                    <span className={`link-status link-status--${a.status === 'connected' ? 'ok' : 'bad'}`}>{a.status}</span>
                    {[...new Set((a.scopes ?? []).map(scopeLabel).filter(Boolean))].map((sc) => <span key={sc} className="app-chip">{sc}</span>)}
                  </div>
                  {a.last_error && <p className="error-text small">{a.last_error}</p>}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {a.reply_tracking && a.status === 'connected' && <button className="btn btn-sm" onClick={async () => { await supabase.from('email_accounts').update({ reply_tracking: false }).eq('id', a.id); setConsent.mutate({ purpose: 'reply_tracking', granted: false }); refetch(); }}>Stop reply tracking</button>}
                  {a.status === 'connected' && <button className="btn btn-sm" onClick={() => window.confirm(`Disconnect ${a.address}? We will revoke access and delete the stored token.`) && action.mutate({ action: 'disconnect', account_id: a.id }, { onSuccess: () => toast.success('Disconnected and revoked.') })}><Unplug size={16} /> Disconnect</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
