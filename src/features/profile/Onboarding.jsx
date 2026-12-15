// Onboarding: consent -> upload resume -> review parsed profile -> portfolio links -> preferences -> notifications -> automation level.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft, Check, Eye, Gauge, KeyRound, PauseCircle, ShieldCheck, Workflow } from 'lucide-react';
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

const AUTOMATION = [
  ['approve_each', ShieldCheck, 'mint', 'Ask me before every action', true, 'We prepare applications and emails; nothing is sent until you approve that exact content.',
    ['You review every application before it goes', 'Approve, edit or skip each one', 'Best while you get to know CareerPilot']],
  ['rules', Workflow, 'lavender', 'Let me set narrow standing rules later', false, 'For example: "jobs scoring 85+ from Greenhouse boards, using Resume v3, max 5 a day". Rules are off until you create one.',
    ['Nothing is automated until you write a rule', 'Each rule names the exact resume it may use', 'Anything outside a rule still waits for you']],
];
const SAFETY = [
  [Eye, 'See before send', 'The exact fields, files and text, every time.'],
  [KeyRound, 'One-time approvals', 'An approval covers that exact content only.'],
  [PauseCircle, 'One pause switch', 'Stops all automation instantly.'],
  [Gauge, 'Daily limits', 'At most 20 a day, 3 per employer a week.'],
];

/** Last step: choose approve-each or standing rules, then finish onboarding in one save. */
function AutomationChoice({ user, updateUser, onFinish }) {
  const [level, setLevel] = useState(user?.automation_level ?? 'approve_each');
  return (
    <>
      <div className="auto-options" role="radiogroup" aria-label="How applications get sent">
        {AUTOMATION.map(([value, Icon, tone, title, recommended, body, points]) => (
          <label key={value} className="auto-option">
            <input type="radio" name="automation_level" value={value} checked={level === value} onChange={() => setLevel(value)} />
            <span className="auto-option__top">
              <span className="pf-kind__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><Icon size={20} /></span>
              {recommended && <span className="auto-badge">Recommended</span>}
            </span>
            <span className="auto-option__title">{title}</span>
            <span className="hint">{body}</span>
            <ul className="auto-points">{points.map((p) => <li key={p}><Check size={14} strokeWidth={3} aria-hidden="true" />{p}</li>)}</ul>
          </label>
        ))}
      </div>
      <section className="pf-card stack" aria-labelledby="safety-h">
        <h2 id="safety-h" className="pf-card__title">Always on, whichever you choose</h2>
        <ul className="auto-safety">
          {SAFETY.map(([Icon, t, d]) => <li key={t}><span className="pf-group__icon" style={{ background: 'var(--slate)' }} aria-hidden="true"><Icon size={16} /></span><span><strong>{t}</strong><span className="hint" style={{ display: 'block' }}>{d}</span></span></li>)}
        </ul>
      </section>
      <div className="pe-bar">
        <div className="pe-bar__progress"><span className="small">Last step. You can change this at any time in Settings.</span></div>
        <button type="button" className="btn btn-primary" disabled={updateUser.isPending} onClick={async () => {
          // One save: the chosen level and "onboarded", so the route guard does not send the user back here.
          await updateUser.mutateAsync({ automation_level: level, onboarding_step: 'done' });
          onFinish();
        }}><Check size={16} aria-hidden="true" /> {updateUser.isPending ? 'Finishing…' : 'Finish setup'}</button>
      </div>
    </>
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
        <Step title="Add portfolio links" intro="Show your work: GitHub, LinkedIn, Behance, Dribbble, Google Scholar, ORCID or your own site.">
          <PortfolioLinks />
          <div className="pe-bar">
            <div className="pe-bar__progress"><span className="small">Optional. You can add or remove links later under Profile.</span></div>
            <button type="button" className="btn btn-primary" onClick={next}>Continue</button>
          </div>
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
        <Step title="How much should CareerPilot do for you?" intro="Pick how applications get sent. You can switch at any time in Settings → Automation.">
          <AutomationChoice user={user} updateUser={updateUser} onFinish={() => navigate('/app')} />
        </Step>
      )}
    </div>
  );
}
