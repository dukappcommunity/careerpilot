import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from '@/lib/toast';
import { Compass, Eye, ShieldCheck, Sparkles } from 'lucide-react';
import { callFunction, supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { PWNED_MESSAGE, timesPwned } from '@/lib/pwnedPassword';
import { Field } from '@/components/ui';

const emailSchema = z.email('Enter a valid email address');
const passwordSchema = z.string().min(10, 'Use at least 10 characters').regex(/[a-z]/, 'Add a lowercase letter').regex(/[A-Z]/, 'Add an uppercase letter').regex(/\d/, 'Add a number');

const PROMISES = [
  [Sparkles, 'Matches that explain themselves', 'A score, the reasons and any gaps for every remote job and funded scholarship.'],
  [Eye, 'See exactly what is sent', 'Every field, file and line of text, before anything leaves CareerPilot.'],
  [ShieldCheck, 'Nothing without your approval', 'You approve each application. One switch pauses everything.'],
];

function AuthCard({ title, intro, children, footer }) {
  return (
    <div className="auth-split">
      <aside className="auth-brand" aria-label="About CareerPilot">
        <Link to="/" className="auth-brand__logo"><span className="auth-brand__mark"><Compass size={18} aria-hidden="true" /></span> CareerPilot</Link>
        <div className="auth-brand__body">
          <p className="auth-brand__lead">Remote jobs and funded scholarships, matched to you.</p>
          <ul className="auth-brand__list">
            {PROMISES.map(([Icon, t, d]) => <li key={t}><span className="auth-brand__icon" aria-hidden="true"><Icon size={16} /></span><span><strong>{t}</strong><span>{d}</span></span></li>)}
          </ul>
        </div>
        <p className="auth-brand__foot">Free · Official sources only · Your data stays yours</p>
      </aside>
      <main className="auth-main">
        <div className="auth-card stack">
          <Link to="/" className="row auth-card__logo" style={{ textDecoration: 'none', fontWeight: 600 }}><span className="rail__logo" style={{ margin: 0, width: 36, height: 36 }}><Compass size={18} /></span> CareerPilot</Link>
          <div className="stack-sm">
            <h1 className="page-title">{title}</h1>
            {intro && <p className="muted">{intro}</p>}
          </div>
          {children}
          {footer && <div className="small muted auth-card__foot">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

function OAuthButtons() {
  const go = (provider) => supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/auth/callback` } });
  return (
    <div className="stack-sm">
      <div className="auth-or" aria-hidden="true"><span>or</span></div>
      <button type="button" className="btn" onClick={() => go('google')}>Continue with Google</button>
      <button type="button" className="btn" onClick={() => go('linkedin_oidc')}>Continue with LinkedIn</button>
    </div>
  );
}

export function LoginPage() {
  const { status, home } = useAuth();
  const location = useLocation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(z.object({ email: emailSchema, password: z.string().min(1, 'Enter your password') })) });
  if (status === 'ready') return <Navigate to={location.state?.from ?? home} replace />;
  if (status === 'two_step') return <Navigate to="/auth/code" replace />;
  const onSubmit = async ({ email, password }) => {
    setBusy(true);
    setFailure(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password }).catch((e) => ({ error: e }));
    setBusy(false);
    if (error) setFailure(signInMessage(error));
  };
  return (
    <AuthCard title="Sign in" footer={<>New here? <Link className="link" to="/signup">Create an account</Link> · <Link className="link" to="/auth/reset">Forgot password?</Link></>}>
      <form className="stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <Field label="Email" htmlFor="email" error={errors.email?.message}><input id="email" type="email" autoComplete="email" className="input" aria-invalid={!!errors.email} {...register('email')} /></Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}><input id="password" type="password" autoComplete="current-password" className="input" aria-invalid={!!errors.password} {...register('password')} /></Field>
        {failure && <p role="alert" className="error-text">{failure}</p>}
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <OAuthButtons />
    </AuthCard>
  );
}

/** Plain-language reason a password sign-in failed (shown on the form, not only as a toast). */
export function signInMessage(error) {
  const m = `${error?.code ?? ''} ${error?.message ?? ''}`;
  if (/email_not_confirmed|confirm/i.test(m)) return 'Confirm your email first: open the link we sent you.';
  if (/invalid_credentials|invalid login/i.test(m)) return 'Email or password is not right.';
  if (/rate|too many|over_request/i.test(m)) return 'Too many attempts. Wait a few minutes and try again.';
  if (/fetch|network|failed to/i.test(m)) return 'Could not reach the server. Check your connection and try again.';
  return `Sign-in failed: ${error?.message ?? 'unknown error'}`;
}

export function SignupPage() {
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(z.object({ full_name: z.string().min(2, 'Enter your name').max(120), email: emailSchema, password: passwordSchema, terms: z.literal(true, { message: 'Accept the terms to continue' }) })),
  });
  const onSubmit = async ({ full_name, email, password }) => {
    if (await timesPwned(password)) return toast.error(PWNED_MESSAGE);
    const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name }, emailRedirectTo: `${window.location.origin}/auth/callback` } });
    if (error) return toast.error(error.message);
    setSent(true);
  };
  if (sent) return <AuthCard title="Check your email" intro="We sent you a link to confirm your address. Open it on this device to continue." />;
  return (
    <AuthCard title="Create your account" intro="Find remote jobs and funded scholarships that fit you. Nothing is ever sent without your approval." footer={<>Have an account? <Link className="link" to="/login">Sign in</Link></>}>
      <form className="stack" onSubmit={handleSubmit(onSubmit)} noValidate>
        <Field label="Full name" htmlFor="name" error={errors.full_name?.message}><input id="name" autoComplete="name" className="input" {...register('full_name')} /></Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message}><input id="email" type="email" autoComplete="email" className="input" {...register('email')} /></Field>
        <Field label="Password" htmlFor="password" hint="At least 10 characters with upper and lower case letters and a number." error={errors.password?.message}>
          <input id="password" type="password" autoComplete="new-password" className="input" {...register('password')} />
        </Field>
        <label className="checkbox"><input type="checkbox" {...register('terms')} /> <span>I agree to the <a className="link" href="/terms" target="_blank">terms</a> and <a className="link" href="/privacy" target="_blank">privacy policy</a>.</span></label>
        {errors.terms && <span className="error-text">{errors.terms.message}</span>}
        <button className="btn btn-primary" disabled={isSubmitting}>Create account</button>
      </form>
      <OAuthButtons />
    </AuthCard>
  );
}

/** Two-step email check after password sign-in. */
export function TwoStepPage() {
  const { status, reload, signOut, user, home } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const send = async () => {
    try {
      await callFunction('two-step-email', { action: 'send' });
      setSentAt(Date.now());
      toast.success('Code sent. Check your email.');
    } catch (e) {
      toast.error(e.message);
    }
  };
  useEffect(() => {
    if (status === 'two_step' && !sentAt) send();
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  if (status === 'signed_out') return <Navigate to="/login" replace />;
  if (status === 'ready') return <Navigate to={home} replace />;
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await callFunction('two-step-email', { action: 'verify', code });
      await reload();
      // The callback route sends the now-verified user to their home (admins: the Admin dashboard), using the
      // role freshly loaded from the server rather than anything known before verification.
      navigate('/auth/callback', { replace: true });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="Enter your code" intro={`We emailed a 6-digit code to ${user?.email ?? 'you'}. It expires in 10 minutes.`}
      footer={<button className="btn btn-ghost btn-sm" onClick={signOut}>Use another account</button>}>
      <form className="stack" onSubmit={verify}>
        <label className="sr-only" htmlFor="code">Code</label>
        <input id="code" className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <button className="btn btn-primary" disabled={code.length !== 6 || busy}>Continue</button>
        <button type="button" className="btn btn-ghost" onClick={send} disabled={Date.now() - sentAt < 30000}>Send a new code</button>
      </form>
    </AuthCard>
  );
}

/** TOTP challenge (optional for users, required for admins before admin screens). */
export function MfaPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { reload, home } = useAuth();
  const [code, setCode] = useState('');
  const [factor, setFactor] = useState(null);
  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data }) => setFactor(data?.totp?.find((f) => f.status === 'verified') ?? null));
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) return toast.error('That code is not right.');
    await reload();
    navigate(location.state?.from ?? home);
  };
  if (factor === null)
    return <AuthCard title="Set up your authenticator app" intro="This area needs two-factor authentication."><Link className="btn btn-primary" to="/app/settings/security" state={{ from: location.state?.from }}>Set up now</Link></AuthCard>;
  return (
    <AuthCard title="Authenticator code" intro="Enter the 6-digit code from your authenticator app.">
      <form className="stack" onSubmit={submit}>
        <input aria-label="Code" className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <button className="btn btn-primary" disabled={code.length !== 6}>Verify</button>
      </form>
    </AuthCard>
  );
}

export function ResetPage() {
  const [sent, setSent] = useState(false);
  const { register, handleSubmit } = useForm();
  const onSubmit = async ({ email }) => {
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/update-password` });
    setSent(true); // same message whether or not the account exists
  };
  return (
    <AuthCard title="Reset your password" intro={sent ? 'If an account exists for that address, we sent a reset link.' : 'We will email you a link to choose a new password.'}>
      {!sent && (
        <form className="stack" onSubmit={handleSubmit(onSubmit)}>
          <Field label="Email" htmlFor="email"><input id="email" type="email" required className="input" {...register('email')} /></Field>
          <button className="btn btn-primary">Send link</button>
        </form>
      )}
    </AuthCard>
  );
}

export function UpdatePasswordPage() {
  const navigate = useNavigate();
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(z.object({ password: passwordSchema })) });
  const onSubmit = async ({ password }) => {
    if (await timesPwned(password)) return toast.error(PWNED_MESSAGE);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return toast.error(error.message);
    toast.success('Password updated.');
    navigate('/app');
  };
  return (
    <AuthCard title="Choose a new password">
      <form className="stack" onSubmit={handleSubmit(onSubmit)}>
        <Field label="New password" htmlFor="pw" error={errors.password?.message}><input id="pw" type="password" autoComplete="new-password" className="input" {...register('password')} /></Field>
        <button className="btn btn-primary">Save password</button>
      </form>
    </AuthCard>
  );
}

export function AuthCallback() {
  const { status, home } = useAuth();
  if (status === 'loading') return <div className="auth-wrap"><p role="status">Signing you in…</p></div>;
  if (status === 'two_step') return <Navigate to="/auth/code" replace />;
  return <Navigate to={status === 'ready' ? home : '/login'} replace />;
}
