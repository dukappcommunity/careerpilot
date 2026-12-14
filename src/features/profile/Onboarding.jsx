// Onboarding: consent -> upload resume -> review parsed profile -> portfolio links -> preferences -> notifications -> automation level.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Check } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useConsents, useSetConsent, useUpdateUser } from '@/hooks/useProfile';
import { UploadForm } from './DocumentsPanel';
import ProfileEditor from './ProfileEditor';
import { PortfolioLinks } from './LinksAndAnswers';
import PreferencesForm from '../settings/PreferencesForm';
import NotificationSettings from '../settings/NotificationSettings';
import { CONSENT_TEXT } from '../settings/PrivacySettings';

const STEPS = ['consent', 'resume', 'review', 'links', 'preferences', 'notifications', 'automation', 'done'];

export default function Onboarding() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const updateUser = useUpdateUser();
  const { data: consents } = useConsents();
  const setConsent = useSetConsent();
  const [step, setStep] = useState(STEPS.includes(user?.onboarding_step) && user.onboarding_step !== 'done' ? user.onboarding_step : 'consent');
  // Never skip the consent question: anyone at an early step who has not answered it starts there.
  useEffect(() => {
    if (consents && consents.matching === undefined && ['resume', 'review'].includes(step)) setStep('consent');
  }, [consents, step]);
  const idx = STEPS.indexOf(step);
  const go = (next) => {
    setStep(next);
    updateUser.mutate({ onboarding_step: next });
    window.scrollTo({ top: 0 });
  };
  const next = () => go(STEPS[idx + 1]);

  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      <ol className="wizard-steps" aria-label={`Step ${idx + 1} of ${STEPS.length - 1}`}>{STEPS.slice(0, -1).map((s, i) => <li key={s} data-done={i <= idx} />)}</ol>

      {step === 'consent' && (
        <section className="stack">
          <h1 className="page-title">Before we start</h1>
          <p className="muted">Choose what CareerPilot may do with your information. You can change these at any time in Settings.</p>
          {['matching', 'ai_drafting'].map((p) => (
            <label key={p} className="card checkbox" style={{ alignItems: 'flex-start' }}>
              <input type="checkbox" checked={consents?.[p] ?? false} onChange={(e) => setConsent.mutate({ purpose: p, granted: e.target.checked })} />
              <span><strong>{CONSENT_TEXT[p].title}</strong><br /><span className="small muted">{CONSENT_TEXT[p].body}</span></span>
            </label>
          ))}
          <p className="small muted">Email access and sharing with employers are asked for separately, only when you connect a mailbox or approve an application.</p>
          <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={next} disabled={!consents?.matching}>Continue</button>
          {!consents?.matching && <p className="hint">Matching needs your permission to compare your profile with listings.</p>}
        </section>
      )}

      {step === 'resume' && (
        <section className="stack">
          <h1 className="page-title">Upload your resume</h1>
          <p className="muted">PDF or DOCX up to 10 MB. {consents?.ai_drafting ? 'We read it with AI and you check every section next.' : 'AI reading is off, so you will fill in your profile yourself next.'}</p>
          <UploadForm defaultType="resume" onUploaded={() => next()} />
          <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={next}>I'll fill in my profile manually</button>
        </section>
      )}

      {step === 'review' && (
        <section className="stack">
          <h1 className="page-title">Check your profile</h1>
          <p className="muted">Correct anything we got wrong and confirm each section. We only ever use facts you confirm here.</p>
          <ProfileEditor onDone={next} />
        </section>
      )}

      {step === 'links' && (
        <section className="stack">
          <h1 className="page-title">Add portfolio links</h1>
          <p className="muted">GitHub, Behance, Dribbble, LinkedIn, Google Scholar, ORCID or your own site. We check each link and pull public data only from official APIs.</p>
          <PortfolioLinks />
          <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={next}>Continue</button>
        </section>
      )}

      {step === 'preferences' && (
        <section className="stack">
          <h1 className="page-title">What are you looking for?</h1>
          <PreferencesForm onSaved={next} />
        </section>
      )}

      {step === 'notifications' && (
        <section className="stack">
          <h1 className="page-title">How should we keep you posted?</h1>
          <NotificationSettings onSaved={next} />
        </section>
      )}

      {step === 'automation' && (
        <section className="stack">
          <h1 className="page-title">How much should CareerPilot do for you?</h1>
          <label className="card checkbox" style={{ alignItems: 'flex-start' }}>
            <input type="radio" name="auto" defaultChecked onChange={() => updateUser.mutate({ automation_level: 'approve_each' })} />
            <span><strong>Ask me before every action (recommended)</strong><br /><span className="small muted">We prepare applications and emails; nothing is sent until you approve that exact content.</span></span>
          </label>
          <label className="card checkbox" style={{ alignItems: 'flex-start' }}>
            <input type="radio" name="auto" onChange={() => updateUser.mutate({ automation_level: 'rules' })} />
            <span><strong>Let me set narrow standing rules later</strong><br /><span className="small muted">For example: "jobs scoring 85+ from Greenhouse boards, using Resume v3, max 5 a day". Rules are off until you create one, and one switch pauses everything.</span></span>
          </label>
          <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={updateUser.isPending} onClick={async () => {
            // Wait until the account is marked as onboarded, or the route guard would send the user back here.
            await updateUser.mutateAsync({ onboarding_step: 'done' });
            navigate('/app');
          }}><Check size={16} /> Finish</button>
        </section>
      )}
    </div>
  );
}
