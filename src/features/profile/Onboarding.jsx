// Onboarding: consent -> upload resume -> review parsed profile -> portfolio links -> preferences -> notifications -> automation level.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Check } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useConsents, useSetConsent, useUpdateUser } from '@/hooks/useProfile';
import { UploadForm } from './DocumentsPanel';
import ProfileEditor from './ProfileEditor';
import { PortfolioLinks } from './LinksAndAnswers';
import PreferencesForm from '../settings/PreferencesForm';
import NotificationSettings from '../settings/NotificationSettings';
import { CONSENT_TEXT } from '../settings/PrivacySettings';

const STEPS = ['consent', 'resume', 'review', 'links', 'preferences', 'notifications', 'automation', 'done'];
const STEP_NAMES = { consent: 'Permissions', resume: 'Resume', review: 'Your profile', links: 'Links', preferences: 'Preferences', notifications: 'Updates', automation: 'Automation' };

/** Labelled stepper: names on wide screens, "Step n of 7 · Name" + a bar on phones. */
function WizardHeader({ idx, onBack }) {
  const steps = STEPS.slice(0, -1);
  return (
    <header className="wizard-head">
      <div className="spread">
        <p className="wizard-eyebrow" aria-live="polite">Step {idx + 1} of {steps.length} · {STEP_NAMES[steps[idx]]}</p>
        {idx > 0 && <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}><ArrowLeft size={16} /> Back</button>}
      </div>
      <ol className="wizard-steps" aria-label="Setup steps">
        {steps.map((s, i) => (
          <li key={s} data-state={i < idx ? 'done' : i === idx ? 'current' : 'todo'} aria-current={i === idx ? 'step' : undefined}>
            <span className="wizard-name">{i < idx && <Check size={11} strokeWidth={3} aria-hidden="true" />}{STEP_NAMES[s]}<span className="sr-only">{i < idx ? ' (done)' : i === idx ? ' (current)' : ''}</span></span>
          </li>
        ))}
      </ol>
    </header>
  );
}

/** One step: title, intro, content. */
function Step({ title, intro, children, wide = false }) {
  return (
    <section className={`wizard-step stack${wide ? ' wizard-step--wide' : ''}`} aria-labelledby="step-title">
      <div className="stack-sm">
        <h1 id="step-title" className="page-title">{title}</h1>
        {intro && <p className="muted" style={{ maxWidth: 680 }}>{intro}</p>}
      </div>
      {children}
    </section>
  );
}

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
  const back = () => idx > 0 && go(STEPS[idx - 1]);

  return (
    <div className="wizard">
      <WizardHeader idx={idx} onBack={back} />

      {step === 'consent' && (
        <Step title="Before we start" intro="Choose what CareerPilot may do with your information. You can change these at any time in Settings.">
          {['matching', 'ai_drafting'].map((p) => (
            <label key={p} className="choice-card">
              <input type="checkbox" checked={consents?.[p] ?? false} onChange={(e) => setConsent.mutate({ purpose: p, granted: e.target.checked })} />
              <span><strong>{CONSENT_TEXT[p].title}</strong><br /><span className="small muted">{CONSENT_TEXT[p].body}</span></span>
            </label>
          ))}
          <p className="small muted">Email access and sharing with employers are asked for separately, only when you connect a mailbox or approve an application.</p>
          <div className="wizard-actions">
            <button className="btn btn-primary" onClick={next} disabled={!consents?.matching}>Continue</button>
            {!consents?.matching && <p className="hint">Matching needs your permission to compare your profile with listings.</p>}
          </div>
        </Step>
      )}

      {step === 'resume' && (
        <Step title="Upload your resume" intro={`PDF or DOCX up to 10 MB. ${consents?.ai_drafting ? 'We read it with AI and you check every section next.' : 'AI reading is off, so you will fill in your profile yourself next.'}`}>
          <div className="card stack"><UploadForm defaultType="resume" onUploaded={() => next()} /></div>
          <div className="wizard-actions"><span className="muted small">No resume handy?</span><button className="btn" onClick={next}>I'll fill in my profile manually</button></div>
        </Step>
      )}

      {step === 'review' && (
        <Step wide title="Check your profile" intro="Fix anything that's wrong, then tick “Looks right” on each section. CareerPilot only ever uses facts you confirm here.">
          <ProfileEditor onDone={next} submitLabel="Save and continue" />
        </Step>
      )}

      {step === 'links' && (
        <Step title="Add portfolio links" intro="GitHub, Behance, Dribbble, LinkedIn, Google Scholar, ORCID or your own site. Optional: we check each link and pull public data only from official APIs.">
          <div className="card stack"><PortfolioLinks /></div>
          <div className="wizard-actions"><button className="btn btn-primary" onClick={next}>Continue</button></div>
        </Step>
      )}

      {step === 'preferences' && (
        <Step title="What are you looking for?" intro="Only listings that fit these are matched. Everything here can be changed later in Settings.">
          <PreferencesForm onSaved={next} submitLabel="Save and continue" />
        </Step>
      )}

      {step === 'notifications' && (
        <Step title="How should we keep you posted?" intro="Choose when and where we tell you about new matches and deadlines.">
          <NotificationSettings onSaved={next} submitLabel="Save and continue" />
        </Step>
      )}

      {step === 'automation' && (
        <Step title="How much should CareerPilot do for you?" intro="You can change this at any time, and one switch pauses everything.">
          <label className="choice-card">
            <input type="radio" name="auto" defaultChecked onChange={() => updateUser.mutate({ automation_level: 'approve_each' })} />
            <span><strong>Ask me before every action (recommended)</strong><br /><span className="small muted">We prepare applications and emails; nothing is sent until you approve that exact content.</span></span>
          </label>
          <label className="choice-card">
            <input type="radio" name="auto" onChange={() => updateUser.mutate({ automation_level: 'rules' })} />
            <span><strong>Let me set narrow standing rules later</strong><br /><span className="small muted">For example: "jobs scoring 85+ from Greenhouse boards, using Resume v3, max 5 a day". Rules are off until you create one, and one switch pauses everything.</span></span>
          </label>
          <div className="wizard-actions">
            <button className="btn btn-primary" disabled={updateUser.isPending} onClick={async () => {
              // Wait until the account is marked as onboarded, or the route guard would send the user back here.
              await updateUser.mutateAsync({ onboarding_step: 'done' });
              navigate('/app');
            }}><Check size={16} /> Finish</button>
          </div>
        </Step>
      )}
    </div>
  );
}
