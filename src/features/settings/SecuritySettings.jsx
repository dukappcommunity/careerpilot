// MFA (TOTP authenticator app), two-step email check, email and password changes.
import { useEffect, useState } from 'react';
import { toast } from '@/lib/toast';
import { supabase } from '@/lib/supabase';
import { PWNED_MESSAGE, timesPwned } from '@/lib/pwnedPassword';
import { useAuth } from '@/hooks/useAuth';
import { useUpdateUser } from '@/hooks/useProfile';

export default function SecuritySettings() {
  const { user, isAdmin, aal } = useAuth();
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
      <section className="card stack-sm" aria-labelledby="mfa-h">
        <h2 id="mfa-h" style={{ fontSize: 18 }}>Authenticator app (two-factor)</h2>
        <p className="small muted">{isAdmin ? 'Required for admins.' : 'Optional but recommended. With it on, you skip the emailed sign-in code.'} Current session: {aal === 'aal2' ? 'verified with your app' : 'password only'}.</p>
        {verified.map((f) => <div key={f.id} className="spread"><span>{f.friendly_name}</span><button className="btn btn-sm" onClick={() => remove(f.id)}>Remove</button></div>)}
        {!enroll && <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={startEnroll}>Add an authenticator app</button>}
        {enroll && (
          <form className="stack-sm" onSubmit={verifyEnroll}>
            <p className="small">Scan this QR code with your authenticator app, or enter the key: <code>{enroll.totp.secret}</code></p>
            <img src={enroll.totp.qr_code} alt="QR code for your authenticator app" width="180" height="180" style={{ background: '#fff', borderRadius: 12 }} />
            <input className="input code-input" style={{ maxWidth: 220 }} inputMode="numeric" maxLength={6} aria-label="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={code.length !== 6}>Verify and turn on</button>
          </form>
        )}
      </section>

      <section className="card stack-sm" aria-labelledby="ts-h">
        <h2 id="ts-h" style={{ fontSize: 18 }}>Emailed sign-in code</h2>
        <label className="checkbox"><input type="checkbox" checked={user?.two_step_enabled ?? true} disabled={!verified.length && user?.two_step_enabled} onChange={(e) => updateUser.mutate({ two_step_enabled: e.target.checked })} /> Ask for a code by email after password sign-in</label>
        {!verified.length && <p className="hint">Add an authenticator app before turning this off.</p>}
      </section>

      <section className="card stack-sm" aria-labelledby="em-h">
        <h2 id="em-h" style={{ fontSize: 18 }}>Change email</h2>
        <form className="row" onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.auth.updateUser({ email }); if (error) toast.error(error.message); else toast.success('Check both inboxes to confirm the change.'); }}>
          <input className="input" type="email" placeholder={user?.email} aria-label="New email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ maxWidth: 320 }} />
          <button className="btn">Change email</button>
        </form>
      </section>

      <section className="card stack-sm" aria-labelledby="pw-h">
        <h2 id="pw-h" style={{ fontSize: 18 }}>Change password</h2>
        <form className="row" onSubmit={async (e) => {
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
          <input className="input" type="password" autoComplete="new-password" aria-label="New password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ maxWidth: 320 }} />
          <button className="btn">Change password</button>
        </form>
      </section>
    </div>
  );
}
