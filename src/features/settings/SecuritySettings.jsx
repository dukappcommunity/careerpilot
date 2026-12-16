// MFA (TOTP authenticator app), two-step email check, email and password changes.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { toast } from '@/lib/toast';
import { supabase } from '@/lib/supabase';
import { PWNED_MESSAGE, timesPwned } from '@/lib/pwnedPassword';
import { useAuth } from '@/hooks/useAuth';
import { useUpdateUser } from '@/hooks/useProfile';
import { AtSign, KeyRound, LogOut, MailCheck, Smartphone } from 'lucide-react';
import { Group, Toggle } from './FormParts';

export default function SecuritySettings() {
  const { user, isAdmin, aal, reload, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const updateUser = useUpdateUser();
  const [factors, setFactors] = useState([]);
  const [enroll, setEnroll] = useState(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const load = () => supabase.auth.mfa.listFactors().then(({ data }) => setFactors(data?.totp ?? []));
  useEffect(() => {
    load();
  }, []);

  const startEnroll = async () => {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}` });
    if (error) return toast.error(error.message);
    setEnroll(data);
  };
  const verifyEnroll = async (e) => {
    e.preventDefault();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) return toast.error('That code is not right.');
    setEnroll(null);
    setCode('');
    await supabase.rpc('log_action', { p_action: 'auth.mfa_enabled', p_target: null, p_details: {} });
    toast.success('Authenticator app added.');
    load();
    await reload();
    // Admins who were sent here to set up two-factor continue to where they were going (the session is now aal2).
    if (isAdmin) navigate(location.state?.from ?? '/app/admin');
  };
  const remove = async (id) => {
    if (isAdmin) return toast.error('Admins must keep an authenticator app.');
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) return toast.error(error.message);
    load();
  };

  const verified = factors.filter((f) => f.status === 'verified');
  return (
    <div className="stack">
      <div className="pf-card stack">
        <h2 className="pf-card__title">Signing in</h2>
        <Group icon={Smartphone} tone="mint" title="Authenticator app" hint={isAdmin ? 'Required for admins.' : 'Optional but recommended. With it on, you skip the emailed sign-in code.'}>
          <p className="hint">This session: <strong>{aal === 'aal2' ? 'verified with your app' : 'password only'}</strong></p>
          {verified.map((f) => (
            <div key={f.id} className="pf-toggle" style={{ cursor: 'default' }}>
              <span><span className="pf-toggle__label">{f.friendly_name}</span><span className="hint" style={{ display: 'block' }}>Active</span></span>
              <button className="btn btn-sm" onClick={() => remove(f.id)}>Remove</button>
            </div>
          ))}
          {!enroll && <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={startEnroll}>{verified.length ? 'Add another app' : 'Add an authenticator app'}</button>}
          {enroll && (
            <form className="sec-enroll" onSubmit={verifyEnroll}>
              <img src={enroll.totp.qr_code} alt="QR code for your authenticator app" width="160" height="160" />
              <div className="stack-sm" style={{ minWidth: 0 }}>
                <p className="small">Scan the code with your authenticator app, or enter this key:</p>
                <code className="cal-feed">{enroll.totp.secret}</code>
                <input className="input code-input" style={{ maxWidth: 200 }} inputMode="numeric" maxLength={6} aria-label="6-digit code" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                <button className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }} disabled={code.length !== 6}>Verify and turn on</button>
              </div>
            </form>
          )}
        </Group>
        <Group icon={MailCheck} tone="sky" title="Emailed sign-in code" hint={!verified.length ? 'Add an authenticator app before turning this off.' : 'A code by email after your password.'}>
          <Toggle label="Ask for a code by email after password sign-in" checked={user?.two_step_enabled ?? true} disabled={!verified.length && user?.two_step_enabled} onChange={(e) => updateUser.mutate({ two_step_enabled: e.target.checked })} />
        </Group>
      </div>

      <div className="pf-card stack">
        <h2 className="pf-card__title">Account</h2>
        <Group icon={AtSign} tone="lavender" title="Email address" hint="We send a link to both addresses to confirm.">
          <form className="sec-row" onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.auth.updateUser({ email }); if (error) toast.error(error.message); else toast.success('Check both inboxes to confirm the change.'); }}>
            <input className="input" type="email" placeholder={user?.email ?? 'New email'} aria-label="New email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn" disabled={!email}>Change email</button>
          </form>
        </Group>
        <Group icon={KeyRound} tone="peach" title="Password" hint="10+ characters with upper and lower case letters and a number.">
          <form className="sec-row" onSubmit={async (e) => {
            e.preventDefault();
            if (password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return toast.error('Use 10+ characters with upper and lower case letters and a number.');
            if (await timesPwned(password)) return toast.error(PWNED_MESSAGE);
            const { error } = await supabase.auth.updateUser({ password });
            if (error) toast.error(error.message);
            else {
              setPassword('');
              toast.success('Password changed.');
            }
          }}>
            <input className="input" type="password" autoComplete="new-password" aria-label="New password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className="btn" disabled={!password}>Change password</button>
          </form>
        </Group>
        <Group icon={LogOut} tone="mint" title="Sign out" hint="Signing out of all devices ends every session, including phones and other browsers. Use it if you lost a device or think someone else is signed in.">
          <div className="sec-row">
            <button type="button" className="btn" onClick={() => logout('local')}>Sign out here</button>
            <button type="button" className="btn btn-danger-outline" onClick={() => { if (window.confirm('Sign out of CareerPilot on every device?')) logout('global'); }}>Sign out of all devices</button>
          </div>
        </Group>
      </div>
    </div>
  );
}
