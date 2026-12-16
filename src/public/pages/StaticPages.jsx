// Public pages: the home page (live list of open jobs, edge-rendered) and the prerendered how it works, FAQ, about,
// editorial policy, privacy, terms and guides pages.
import { X, ArrowRight, BadgeCheck, BookOpen, Briefcase, CalendarCheck, CalendarX, Check, ChevronDown, ExternalLink, Eye, FileText, GraduationCap, Home, Lock, Mail, Route, Scale, ScrollText, Search, Send, ShieldCheck, Sparkles } from 'lucide-react';
import MiniMarkdown from '../MiniMarkdown';
import PublicLayout from '../PublicLayout';
import { Pager, PublicCard, WorkFilter } from './ListingPages';
import { CATEGORY_TO_SLUG } from '../taxonomy';
import { CATEGORY_LABEL, fmtDate } from '@/lib/format';

export const FAQ = [
  ['Is CareerPilot free?', 'Yes. Creating a profile, getting matches and preparing applications is free.'],
  ['Will CareerPilot apply to jobs without asking me?', 'No. By default every application and email waits for your approval, and you see exactly what will be sent first. You can optionally set narrow standing rules (for example, jobs scoring 85+ on certain boards, max 5 a day) and pause all automation with one switch.'],
  ['Where do the listings come from?', 'Straight from official recruitment portals: UN Careers, UN agencies such as UNDP, UNFPA and UN Women, NGOs, and employers\' own job boards (Greenhouse, Lever, Ashby, SmartRecruiters, Workable). Also NGO and UN listings from ReliefWeb, Rwandan job pages that publish structured job data, public remote-job feeds such as Remotive and Remote OK, and official scholarship programme pages. Every listing names its source and links to the official page. Listings in Rwanda and East Africa are shown first. We do not scrape LinkedIn, Indeed or Glassdoor.'],
  ['Does CareerPilot write my essays?', 'For scholarship essays we give an outline and feedback based on your real background, because many programmes forbid AI-written essays. Cover letters and emails are drafted only from facts in your profile, and you review them before sending.'],
  ['How do I know a scholarship is real?', 'Every scholarship is approved by an editor and re-checked daily. We hide listings that ask for fees or bank details, and every page shows when it was last verified and links to the official source.'],
  ['Can I delete my data?', 'Yes. You can export everything or delete your account at any time from Settings. Deleting removes your documents and revokes mailbox access.'],
];

export function LandingPage({ data = {} }) {
  const { items = [], page = 1, hasNext = false, total = null, q, show = 'jobs', work } = data;
  const sch = show === 'scholarships';
  const tabHref = (s) => { const p = new URLSearchParams(); if (s === 'scholarships') p.set('show', s); if (q) p.set('q', q); const qs = p.toString(); return qs ? `/?${qs}#listings` : '/#listings'; };
  return (
    <PublicLayout>
      <section className="pub-hero">
        <p className="pub-eyebrow">Free · No sign-up to browse</p>
        <h1 className="pub-title pub-title--xl">Remote jobs and funded scholarships, matched to you.</h1>
        <p className="pub-lead">Browse every open listing below, no account needed. Create a free profile when you want matches explained and applications prepared. Nothing is ever sent without your approval.</p>
        <form action="/" method="get" role="search" className="pub-search">
          <label className="sr-only" htmlFor="home-q">{sch ? 'Search scholarships' : 'Search jobs'}</label>
          {sch && <input type="hidden" name="show" value="scholarships" />}
          <Search size={18} aria-hidden="true" />
          <input id="home-q" name="q" defaultValue={q ?? ''} placeholder="Title, skill or company" />
          <button className="btn btn-primary">Search</button>
        </form>
        <div className="pub-quick">
          <span className="small muted">Popular:</span>
          {['data', 'it-software', 'design', 'marketing'].filter((c) => CATEGORY_TO_SLUG[c]).map((c) => <a key={c} href={`/jobs/${CATEGORY_TO_SLUG[c]}`}>{CATEGORY_LABEL[c]}</a>)}<a href="/scholarships">Scholarships</a>
        </div>
        <ul className="pub-trust">
          <li><BadgeCheck size={16} aria-hidden="true" /> Official sources only</li>
          <li><CalendarCheck size={16} aria-hidden="true" /> Checked daily</li>
          <li><ShieldCheck size={16} aria-hidden="true" /> You approve every application</li>
        </ul>
      </section>
      <section id="listings" aria-labelledby="jobs-h">
        <nav className="pub-tabs" aria-label="Show">
          <a href={tabHref('jobs')} aria-current={sch ? undefined : 'page'}><Briefcase size={16} aria-hidden="true" /> Jobs</a>
          <a href={tabHref('scholarships')} aria-current={sch ? 'page' : undefined}><GraduationCap size={16} aria-hidden="true" /> Scholarships</a>
        </nav>
        <div className="spread" style={{ marginBottom: 16 }}>
          <h2 id="jobs-h" className="pub-h2" style={{ margin: 0 }}>{sch ? (q ? `Open scholarships matching “${q}”` : 'Open scholarships') : (q ? `Open jobs matching “${q}”` : 'Open jobs')}</h2>
          <a className="link" href={sch ? '/scholarships' : '/jobs'}>{sch ? 'Filter by level and country' : 'Filter by field'}</a>
        </div>
        {!sch && <WorkFilter base="/" work={work} q={q} />}
        {items.length ? <div className="grid-3">{items.map((o) => <PublicCard key={o.id} o={o} />)}</div> : <p className="muted">{q ? `No open ${sch ? 'scholarships' : 'jobs'} match that search. Try another word.` : `No open ${sch ? 'scholarships' : 'jobs'} right now. New listings are added as sources are checked.`}</p>}
        <Pager base="/" page={page} hasNext={hasNext} total={total} q={q} extra={sch ? { show: 'scholarships' } : { work }} />
      </section>
      <section className="pub-cta" style={{ margin: '40px 0 24px' }}>
        <h2 className="pub-cta__h">Want to know which ones fit you?</h2>
        <p>A free profile lets CareerPilot score every new listing against your skills and eligibility, explain each match, and prepare applications you approve.</p>
        <a className="btn pub-cta__btn" href="/signup">Create your free profile</a>
      </section>
      <section className="grid-3" aria-label="What CareerPilot does">
        {[
          [Sparkles, 'Matches that explain themselves', 'Every match shows a score, the top reasons and any gaps, so you only spend time on real fits.', 'sky'],
          [ShieldCheck, 'You approve everything', 'See the exact fields, files and text before anything is sent. Pause all automation with one switch.', 'mint'],
          [Mail, 'Apply from your own email', 'Email applications go from your Gmail or Outlook after you approve them; other sites get a step-by-step guide.', 'lavender'],
          [Briefcase, 'Remote jobs worldwide', 'From official job-board APIs and feeds, checked daily for expired and suspicious listings.', 'peach'],
          [GraduationCap, 'Funded scholarships', "Bachelor's, master's and PhD funding, with eligibility, coverage and deadlines in plain language.", 'pink'],
          [BadgeCheck, 'Accuracy over volume', 'Drafts only use facts from your profile. Unverified details are flagged, never guessed.', 'slate'],
        ].map(([Icon, t, d, c]) => (
          <div key={t} className="card stack-sm" style={{ background: `var(--${c})`, color: 'var(--pastel-ink)', border: 0 }}><Icon size={22} aria-hidden="true" /><h2 style={{ fontSize: 19 }}>{t}</h2><p>{d}</p></div>
        ))}
      </section>
    </PublicLayout>
  );
}

function Prose({ title, updated, children }) {
  return (
    <PublicLayout crumbs={[['Home', '/'], [title, '#']]}>
      <article className="prose pub-prose">
        <header className="pub-prose__head">
          <h1 className="pub-title">{title}</h1>
          {updated && <p className="small muted">Last updated {updated}</p>}
        </header>
        {children}
      </article>
    </PublicLayout>
  );
}

const HOW_STEPS = [
  [FileText, 'you', 'Build your profile', 'Upload your resume (PDF or DOCX). We read it and you confirm every section. Add portfolio links and what you are looking for.'],
  [CalendarCheck, 'us', 'We collect listings daily', 'From approved sources only. Duplicates and expired listings are removed, and anything suspicious is flagged.'],
  [Sparkles, 'us', 'We score every listing for you', 'Each match shows a score, the top reasons it fits, and any gaps you could close.'],
  [Route, 'us', 'We pick the best way to apply', 'An approved apply API, an email from your own mailbox, or a step-by-step guide for the organisation’s site.'],
  [ShieldCheck, 'you', 'You review and approve', 'You see the exact content before anything is sent. Every action is logged, and you can export it.'],
];
const HOW_ROUTES = [
  [Send, 'Apply API', 'Where an employer has authorised it, we submit the form for you after you approve the exact answers and files.', 'sky'],
  [Mail, 'Your own email', 'Applications go from your Gmail or Outlook, so replies come straight to you. No mailbox connected? You get a ready-to-send copy.', 'mint'],
  [Route, 'Guided application', 'For sites we cannot submit to, every answer and file is prepared, with a checklist you finish in minutes.', 'lavender'],
];
const HOW_CONTROL = [
  'See every field, file and line of text before it is sent',
  'Each approval covers that exact content only',
  'One switch pauses all automation',
  'Daily limits: at most 20 a day and 3 per employer a week',
  'Sensitive questions are never filled in for you',
  'Export or delete everything at any time',
];

export const HowItWorksPage = () => (
  <PublicLayout crumbs={[['Home', '/'], ['How it works', '/how-it-works']]}>
    <section className="pub-hero">
      <p className="pub-eyebrow">How it works</p>
      <h1 className="pub-title pub-title--xl">From your profile to approved applications</h1>
      <p className="pub-lead">CareerPilot helps you find remote jobs and funded scholarships and apply to them, with you in control of every submission.</p>
      <div className="row"><a className="btn btn-primary" href="/signup">Get started free</a><a className="btn" href="/jobs">Browse remote jobs</a></div>
    </section>

    <section aria-labelledby="steps-h" className="hw-section">
      <h2 id="steps-h" className="pub-h2">Five steps</h2>
      <ol className="hw-steps">
        {HOW_STEPS.map(([Icon, who, title, body], i) => (
          <li key={title} className="hw-step">
            <span className="hw-step__num" aria-hidden="true">{i + 1}</span>
            <div className="hw-step__card">
              <div className="hw-step__top">
                <span className="hw-step__icon" aria-hidden="true"><Icon size={18} /></span>
                <span className={`hw-who hw-who--${who}`}>{who === 'you' ? 'You' : 'CareerPilot'}</span>
              </div>
              <h3 className="hw-step__title">{title}</h3>
              <p>{body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>

    <section aria-labelledby="routes-h" className="hw-section">
      <h2 id="routes-h" className="pub-h2">Three ways to apply</h2>
      <ul className="hw-routes">
        {HOW_ROUTES.map(([Icon, title, body, tone]) => (
          <li key={title} className="hw-route" style={{ background: `var(--${tone})` }}>
            <span className="hw-route__icon" aria-hidden="true"><Icon size={20} /></span>
            <h3 className="hw-step__title">{title}</h3>
            <p>{body}</p>
          </li>
        ))}
      </ul>
    </section>

    <section aria-labelledby="control-h" className="hw-control">
      <div>
        <h2 id="control-h" className="pub-cta__h">You stay in control</h2>
        <p>By default, every application waits for your approval. If you choose to, you can set narrow standing rules, and those still stay within these limits.</p>
      </div>
      <ul>{HOW_CONTROL.map((c) => <li key={c}><Check size={16} aria-hidden="true" /> {c}</li>)}</ul>
    </section>

    <section aria-labelledby="src-h" className="hw-section hw-two">
      <div className="pl-card">
        <h2 id="src-h" className="hw-step__title">Where listings come from</h2>
        <p>Official recruitment portals of the UN (UN Careers), UN agencies (such as UNDP, UNFPA and UN Women) and NGOs; employers&apos; own public job boards (Greenhouse, Lever, Ashby, SmartRecruiters, Workable); NGO and UN listings from ReliefWeb; Rwandan job pages that publish structured job data; public remote-job feeds such as Remotive and Remote OK, and official scholarship programme pages chosen by our editors. Each source has a recorded terms review, and new scholarship listings are checked by an editor before they appear. We only read pages whose robots.txt allows it and never work around a site that blocks automated access.</p>
        <a className="link" href="/editorial-policy">How we find and verify listings</a>
      </div>
      <div className="pl-card">
        <h2 className="hw-step__title">Common questions</h2>
        <ul className="hw-faq">{FAQ.slice(0, 3).map(([q]) => <li key={q}><a href="/faq">{q}</a></li>)}</ul>
        <a className="link" href="/faq">All questions</a>
      </div>
    </section>

    <section className="pub-cta">
      <h2 className="pub-cta__h">Ready when you are</h2>
      <p>Browse without an account, or create a free profile to get matches explained and applications prepared.</p>
      <a className="btn pub-cta__btn" href="/signup">Create your free profile</a>
    </section>
  </PublicLayout>
);

// FAQ entries grouped by topic (indexes into FAQ, which also feeds the FAQPage structured data).
const FAQ_GROUPS = [['Getting started', [0]], ['Applying', [1, 3]], ['Listings', [2, 4]], ['Your data', [5]]];

export const FaqPage = () => (
  <PublicLayout crumbs={[['Home', '/'], ['FAQ', '/faq']]}>
    <section className="pub-hero pub-hero--sm">
      <p className="pub-eyebrow">FAQ</p>
      <h1 className="pub-title">Frequently asked questions</h1>
      <p className="pub-lead">Short answers about matching, approvals, where listings come from, AI drafting and your data.</p>
    </section>
    <div className="pl-layout faq-layout">
      <div className="faq-groups">
        {FAQ_GROUPS.map(([title, idx]) => (
          <section key={title} aria-labelledby={`faq-${title}`} className="faq-group">
            <h2 id={`faq-${title}`} className="pl-card__h">{title}</h2>
            {idx.map((i) => {
              const [q, ans] = FAQ[i];
              return (
                <details key={q} className="faq-item" open={i === 0 || i === 1}>
                  <summary><h3 className="faq-item__q">{q}</h3><ChevronDown size={18} aria-hidden="true" className="faq-item__chev" /></summary>
                  <p>{ans}</p>
                </details>
              );
            })}
          </section>
        ))}
      </div>
      <aside className="pl-side" aria-label="More help">
        <div className="pl-card">
          <strong>Still have a question?</strong>
          <p className="small">See the full walkthrough, or read exactly how we handle your data.</p>
          <a className="btn pl-apply__btn" href="/how-it-works">How it works</a>
          <a className="btn pl-apply__btn" href="/privacy">Privacy policy</a>
        </div>
      </aside>
    </div>
    <section className="pub-cta">
      <h2 className="pub-cta__h">Try it free</h2>
      <p>Browse without an account, or create a profile to get matches explained and applications prepared.</p>
      <a className="btn pub-cta__btn" href="/signup">Create your free profile</a>
    </section>
  </PublicLayout>
);

const BELIEFS = [
  [ShieldCheck, 'Nothing without your permission', 'Every application waits for your approval unless you set a narrow rule yourself.'],
  [Eye, 'Show before send', 'You see the exact fields, files and text before anything leaves CareerPilot.'],
  [Scale, 'Respect the rules', 'Official sources only. We never bypass logins, CAPTCHAs or rate limits.'],
  [BadgeCheck, 'Accuracy over volume', 'Drafts use only facts from your profile. Unverified details are flagged, never guessed.'],
  [Lock, 'Least access', 'We ask only for what each feature needs, and you can revoke it at any time.'],
  [ScrollText, 'Everything is logged', 'A permanent activity log of every action and approval, which you can export.'],
];

export const AboutPage = () => (
  <PublicLayout crumbs={[['Home', '/'], ['About', '/about']]}>
    <section className="pub-hero">
      <p className="pub-eyebrow">About CareerPilot</p>
      <h1 className="pub-title pub-title--xl">Help finding the right opportunity, with you in charge</h1>
      <p className="pub-lead">CareerPilot is built for job seekers looking for remote work and for students and graduates looking for fully or partially funded scholarships, with a global audience in mind.</p>
    </section>

    <section aria-labelledby="who-h" className="hw-section">
      <h2 id="who-h" className="pub-h2">Who it is for</h2>
      <ul className="hw-routes ab-who">
        <li className="hw-route" style={{ background: 'var(--sky)' }}><span className="hw-route__icon" aria-hidden="true"><Briefcase size={20} /></span><h3 className="hw-step__title">Remote job seekers</h3><p>Open roles from official job boards, with pay, time zones and deadlines in one place, and matches that explain why they fit.</p></li>
        <li className="hw-route" style={{ background: 'var(--pink)' }}><span className="hw-route__icon" aria-hidden="true"><GraduationCap size={20} /></span><h3 className="hw-step__title">Students and graduates</h3><p>Funded bachelor’s, master’s and PhD places with eligibility in plain language, plus help with documents and recommendation letters.</p></li>
      </ul>
    </section>

    <section aria-labelledby="beliefs-h" className="hw-section">
      <h2 id="beliefs-h" className="pub-h2">What we believe</h2>
      <ul className="ab-beliefs">
        {BELIEFS.map(([Icon, t, d]) => (
          <li key={t} className="pl-card"><span className="hw-step__icon" aria-hidden="true"><Icon size={18} /></span><h3 className="hw-step__title">{t}</h3><p>{d}</p></li>
        ))}
      </ul>
    </section>

    <section aria-labelledby="ed-h" className="hw-section">
      <div className="pl-card ab-editorial">
        <h2 id="ed-h" className="hw-step__title">Our editorial team</h2>
        <p>Scholarship listings and guides are added and checked by the CareerPilot editorial team. Guides link to official programme pages as sources and show when they were last updated.</p>
        <a className="link" href="/editorial-policy">Read our editorial policy</a>
      </div>
    </section>

    <section className="pub-cta">
      <h2 className="pub-cta__h">See it for yourself</h2>
      <p>Browse open listings without an account, or create a free profile.</p>
      <a className="btn pub-cta__btn" href="/signup">Create your free profile</a>
    </section>
  </PublicLayout>
);

const CHECKS = [
  [CalendarCheck, 'Re-checked daily', 'Open listings are re-checked daily; listings that are removed at the source or pass their deadline are closed within 24 hours.'],
  [ExternalLink, 'Links checked', 'Application links are checked. Listings with missing deadlines or unverifiable details are marked "unverified".'],
  [ShieldCheck, 'Suspicious listings hidden', 'Listings that ask applicants for fees or bank details, or whose application domain does not match the organisation, are hidden until an editor reviews them.'],
  [BadgeCheck, 'Scholarships approved by an editor', 'Every scholarship is approved by an editor before publication.'],
];
const NEVER = [
  'Scrape sites that forbid it',
  'Bypass logins, CAPTCHAs or rate limits',
  'Republish full descriptions unless the source allows it',
  'Ask you to pay to apply',
];

export const EditorialPolicyPage = () => (
  <PublicLayout crumbs={[['Home', '/'], ['How we find and verify listings', '/editorial-policy']]}>
    <section className="pub-hero">
      <p className="pub-eyebrow">Editorial policy · Last updated 14 December 2026</p>
      <h1 className="pub-title pub-title--xl">How we find and verify listings</h1>
      <p className="pub-lead">Every listing on CareerPilot comes from a source we have reviewed, is checked daily, and links to its official page.</p>
    </section>

    <section aria-labelledby="src-h" className="hw-section">
      <div className="hw-control">
        <div>
          <h2 id="src-h" className="pub-cta__h">Sources</h2>
          <p>We only use official APIs, public feeds, licensed providers, and pages whose terms and robots.txt allow automated access. Each source has a recorded terms review, renewed every 6 months.</p>
        </div>
        <div>
          <p className="pub-eyebrow" style={{ color: 'inherit', opacity: 0.7 }}>We never</p>
          <ul>{NEVER.map((n) => <li key={n}><X size={16} aria-hidden="true" /> {n}</li>)}</ul>
        </div>
      </div>
    </section>

    <section aria-labelledby="ver-h" className="hw-section">
      <h2 id="ver-h" className="pub-h2">Verification</h2>
      <ul className="ep-checks">
        {CHECKS.map(([Icon, t, d]) => (
          <li key={t} className="pl-card"><span className="hw-step__icon" aria-hidden="true"><Icon size={18} /></span><h3 className="hw-step__title">{t}</h3><p>{d}</p></li>
        ))}
      </ul>
    </section>

    <section aria-labelledby="sum-h" className="hw-section hw-two">
      <div className="pl-card">
        <h2 id="sum-h" className="hw-step__title">Summaries</h2>
        <p>Summaries and key facts are written by CareerPilot from the listing and always link to the official page. Full descriptions are only republished where the source allows it.</p>
      </div>
      <div className="pl-card">
        <h2 className="hw-step__title">Spotted a problem?</h2>
        <p>Every listing shows when it was last verified. If something looks wrong, check the official page first: it always has the final word.</p>
        <a className="link" href="/faq">Read the FAQ</a>
      </div>
    </section>

    <section className="pub-cta">
      <h2 className="pub-cta__h">Browse verified listings</h2>
      <p>Open remote jobs and funded scholarships from reviewed sources, checked every day.</p>
      <div className="row"><a className="btn pub-cta__btn" href="/jobs">Remote jobs</a><a className="btn pub-cta__btn" href="/scholarships">Scholarships</a></div>
    </section>
  </PublicLayout>
);

/** Long-form legal page: plain-language summary, numbered sections and an "On this page" index (anchor links, no JS). */
function LegalDoc({ title, path, updated, intro, summary, sections }) {
  return (
    <PublicLayout crumbs={[['Home', '/'], [title, path]]}>
      <header className="pub-hero pub-hero--sm">
        <p className="pub-eyebrow">Legal</p>
        <h1 className="pub-title">{title}</h1>
        <p className="small muted">Last updated {updated}</p>
      </header>
      <div className="pl-layout lg-layout">
        <article className="lg-main">
          <p className="pl-answer">{intro}</p>
          <aside className="pg-answer" aria-label="In short">
            <strong>In short</strong>
            <ul className="lg-short">{summary.map((x) => <li key={x}><Check size={15} aria-hidden="true" />{x}</li>)}</ul>
          </aside>
          {sections.map(([id, heading, body], i) => (
            <section key={id} id={id} className="pl-card lg-section" aria-labelledby={`${id}-h`}>
              <h2 id={`${id}-h`} className="lg-section__h"><span className="lg-section__n" aria-hidden="true">{i + 1}</span>{heading}</h2>
              <div className="prose lg-body">{body}</div>
            </section>
          ))}
        </article>
        <aside className="pl-side" aria-label="On this page">
          <nav className="pl-card lg-toc" aria-label="Sections">
            <strong className="pl-card__h">On this page</strong>
            <ol>{sections.map(([id, heading]) => <li key={id}><a href={`#${id}`}>{heading}</a></li>)}</ol>
          </nav>
          <div className="pl-card">
            <strong>Your data, your controls</strong>
            <p className="small">Export or delete everything, and change what you allow, in Settings → Privacy &amp; data.</p>
            <a className="btn pl-apply__btn" href="/app/settings/privacy">Manage your data</a>
            <a className="btn pl-apply__btn" href="/faq">Read the FAQ</a>
          </div>
        </aside>
      </div>
    </PublicLayout>
  );
}

export const PrivacyPage = () => (
  <LegalDoc
    title="Privacy policy"
    path="/privacy"
    updated="14 December 2026"
    intro="This policy explains, in plain language, what CareerPilot does with your information. It is written to meet the GDPR (EU/UK), Rwanda's Law No. 058/2021 on the protection of personal data and privacy, Kenya's Data Protection Act, Nigeria's NDPA and the CCPA."
    summary={[
      'Your profile is used to match you with listings and prepare the applications you approve.',
      'AI processing and mailbox access happen only if you allow them.',
      'Employers receive only the exact content you approve.',
      'You can see, export and delete your data at any time.',
    ]}
    sections={[
      ['collect', 'What we collect and why', (
        <ul>
          <li><strong>Profile and resume</strong>: to match you with listings (your consent: matching).</li>
          <li><strong>AI processing</strong>: your resume and profile are sent to our AI provider, Anthropic (Claude), to parse your resume and draft text, only if you allow it. The provider does not train on this data and processes it under a data processing agreement.</li>
          <li><strong>Mailbox access</strong>: only if you connect Gmail or Outlook, to create and send the application emails you approve. Reply tracking is separate and optional and reads only the threads CareerPilot started.</li>
          <li><strong>Sharing with employers</strong>: only the exact content you approve for each application.</li>
        </ul>
      )],
      ['rights', 'Your rights', <p key="r">You can see, export and delete your data at any time in Settings. Deleting your account removes your documents and revokes mailbox tokens immediately; backups expire within 30 days. We keep an audit log of automated actions as long as legally required.</p>],
      ['security', 'Security', <p key="s">Documents are stored privately and only served through short-lived links. Mailbox tokens are encrypted. Every table is protected so that only you can reach your data.</p>],
    ]}
  />
);

export const TermsPage = () => (
  <LegalDoc
    title="Terms of service"
    path="/terms"
    updated="14 December 2026"
    intro="By using CareerPilot you agree to these terms."
    summary={[
      'You decide what is sent; nothing goes out without your approval.',
      'Keep your profile truthful and review what you send.',
      'Confirm details on the official page, and never pay a fee to apply.',
    ]}
    sections={[
      ['applications', 'Your applications', <p key="a">CareerPilot prepares applications; you decide what is sent. Applications are sent as you, from your identity, only with your approval.</p>],
      ['honesty', 'Keeping it truthful', <p key="h">Keep your profile truthful. Do not use CareerPilot to send content you have not reviewed.</p>],
      ['listings', 'Listings from third parties', <p key="l">Listings come from third parties. We check them, but always confirm details on the official page. We never ask you to pay to apply, and you should never pay a fee to apply for a job or scholarship.</p>],
      ['misuse', 'Misuse', <p key="m">We may suspend accounts that misuse the service, for example to send unsolicited applications at scale.</p>],
    ]}
  />
);

const readMinutes = (md = '') => Math.max(1, Math.round(md.split(/\s+/).filter(Boolean).length / 220));

export function GuidesIndexPage({ data }) {
  const guides = data.guides ?? [];
  return (
    <PublicLayout crumbs={[['Home', '/'], ['Guides', '/guides']]}>
      <section className="pub-hero pub-hero--sm">
        <p className="pub-eyebrow">Guides</p>
        <h1 className="pub-title">Practical guides to remote jobs and funded scholarships</h1>
        <p className="pub-lead">Short, sourced and reviewed every month. Each guide links to the official pages it relies on.</p>
      </section>
      {guides.length ? (
        <ul className="pg-grid">
          {guides.map((g, i) => (
            <li key={g.slug} className={`pg-card cat-${['data', 'design', 'scholarships', 'it-software', 'marketing', 'support'][i % 6]}`}>
              <span className="pg-card__icon" aria-hidden="true"><BookOpen size={20} /></span>
              <h2 className="pg-card__title"><a href={`/guides/${g.slug}`}>{g.title}</a></h2>
              {g.description && <p className="pg-card__desc">{g.description}</p>}
              <div className="pg-card__foot"><span className="small">Updated {fmtDate(g.updated_at, 'UTC')}</span><span className="pg-card__more" aria-hidden="true">Read guide <ArrowRight size={14} /></span></div>
            </li>
          ))}
        </ul>
      ) : <p className="pub-empty">New guides are on the way. In the meantime, browse <a className="link" href="/jobs">remote jobs</a> or <a className="link" href="/scholarships">scholarships</a>.</p>}
      <section className="pub-cta">
        <h2 className="pub-cta__h">Put a guide into practice</h2>
        <p>A free profile matches you with open listings and prepares applications you approve, using only facts you confirm.</p>
        <a className="btn pub-cta__btn" href="/signup">Create your free profile</a>
      </section>
    </PublicLayout>
  );
}

export function GuidePage({ data }) {
  const g = data.guide;
  return (
    <PublicLayout crumbs={[['Home', '/'], ['Guides', '/guides'], [g.title, `/guides/${g.slug}`]]}>
      <div className="pl-layout pg-layout">
        <article className="pg-article">
          <header className="pg-head">
            <p className="pub-eyebrow">Guide</p>
            <h1 className="pub-title">{g.title}</h1>
            <p className="pg-meta">{g.author ? `By ${g.author} · ` : ''}Last updated {fmtDate(g.updated_at, 'UTC', 'd MMMM yyyy')} · {readMinutes(g.body_md)} min read</p>
          </header>
          {g.answer && (
            <aside className="pg-answer" aria-label="In short">
              <strong>In short</strong>
              <p>{g.answer}</p>
            </aside>
          )}
          <div className="prose pg-body"><MiniMarkdown>{g.body_md}</MiniMarkdown></div>
          {!!g.sources?.length && (
            <section className="pl-card" aria-labelledby="src-h">
              <h2 id="src-h" className="pl-card__h">Sources</h2>
              <ul className="pg-sources">{g.sources.map((s) => <li key={s.url}><a className="link" href={s.url} rel="noopener noreferrer" target="_blank">{s.label}</a><ExternalLink size={13} aria-hidden="true" /></li>)}</ul>
            </section>
          )}
        </article>
        <aside className="pl-side" aria-label="Next steps">
          <div className="pl-card">
            <strong>Find openings</strong>
            <a className="btn pl-apply__btn" href="/jobs">Browse remote jobs</a>
            <a className="btn pl-apply__btn" href="/scholarships">Browse scholarships</a>
          </div>
          <div className="pl-card pl-promo">
            <Sparkles size={18} aria-hidden="true" />
            <strong>Get matched</strong>
            <p className="small">A free profile scores every new listing against your skills and eligibility, and explains why.</p>
            <a className="btn btn-sm" style={{ alignSelf: 'flex-start', background: 'var(--surface)' }} href="/signup">Create your profile</a>
          </div>
          <p className="small muted"><a className="link" href="/guides">All guides</a> · <a className="link" href="/editorial-policy">How we write them</a></p>
        </aside>
      </div>
    </PublicLayout>
  );
}

export function NotFoundPage() {
  return (
    <PublicLayout>
      <section className="pub-404">
        <p className="pub-404__code" aria-hidden="true">404</p>
        <h1 className="pub-title">We couldn&apos;t find that page</h1>
        <p className="pub-lead">The link may be old, or the listing may have closed or moved. Try a search, or start from one of these.</p>
        <form action="/" method="get" role="search" className="pub-search">
          <label className="sr-only" htmlFor="nf-q">Search jobs</label>
          <Search size={18} aria-hidden="true" />
          <input id="nf-q" name="q" placeholder="Title, skill or company" />
          <button className="btn btn-primary">Search</button>
        </form>
        <ul className="pub-404__links">
          {[[Briefcase, 'Remote jobs', 'Open roles from official job boards', '/jobs', 'sky'], [GraduationCap, 'Scholarships', 'Funded places, checked daily', '/scholarships', 'pink'], [BookOpen, 'Guides', 'Practical, sourced advice', '/guides', 'mint'], [Home, 'Home', 'Back to the start', '/', 'slate']].map(([Icon, t, d, href, tone]) => (
            <li key={href}><a href={href}><span className="pub-404__icon" style={{ background: `var(--${tone})` }} aria-hidden="true"><Icon size={18} /></span><span><strong>{t}</strong><span>{d}</span></span><ArrowRight size={16} aria-hidden="true" /></a></li>
          ))}
        </ul>
      </section>
    </PublicLayout>
  );
}

export function GonePage({ data }) {
  const base = data.type === 'job' ? '/jobs' : '/scholarships';
  const open = data.open ?? [];
  return (
    <PublicLayout>
      <section className="pub-gone">
        <span className="pub-gone__icon" aria-hidden="true"><CalendarX size={26} /></span>
        <h1 className="pub-title">This listing has closed</h1>
        <p className="pub-lead">{data.title ? `"${data.title}" is` : 'This opportunity is'} no longer available on its original site, or its deadline has passed. Nothing you saved in CareerPilot is lost.</p>
        <div className="row"><a className="btn btn-primary" href={base}>{data.type === 'job' ? 'Open remote jobs' : 'Open scholarships'}</a><a className="btn" href="/signup">Get matched to new listings</a></div>
      </section>
      {open.length > 0 && (
        <section aria-labelledby="open-h" style={{ marginTop: 32 }}>
          <h2 id="open-h" className="pub-h2">{data.type === 'job' ? 'Open remote jobs' : 'Open scholarships'} you can apply to now</h2>
          <div className="grid-3">{open.map((o) => <PublicCard key={o.id} o={o} />)}</div>
        </section>
      )}
    </PublicLayout>
  );
}
