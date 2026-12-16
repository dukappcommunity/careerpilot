// Public listing pages (edge-rendered): index, category / country / level pages and one page per listing.
import { CalendarClock, CalendarX, Check, ExternalLink, Search, Globe2, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import KeyFacts, { eligibilityText } from '@/components/KeyFacts';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, REMOTE_LABEL, WORK_LABEL, countryName, deadlineLabel, fmtDate, initials, payLabel, workLabel } from '@/lib/format';
import { lastPage, pageNumbers } from '@/lib/pagination';
import PublicLayout from '../PublicLayout';
import DescriptionSections from '@/components/DescriptionSections';
import { CATEGORY_TO_SLUG, COUNTRY_TO_SLUG, LEVEL_SLUGS } from '../taxonomy';

export function PublicCard({ o }) {
  const href = `/${o.type === 'job' ? 'jobs' : 'scholarships'}/${o.slug}`;
  const pay = o.type === 'job' ? payLabel(o)?.base : o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : null;
  const tags = o.type === 'job' ? [workLabel(o), o.employment_type !== 'part_time' && o.employment_type !== 'full_time' ? EMPLOYMENT_LABEL[o.employment_type] : null] : (o.degree_levels ?? []).map((l) => LEVEL_LABEL[l]);
  return (
    <article className={`opp-card cat-${o.category}`}>
      <div className="opp-card__top">
        <div className="spread"><span className="chip">{o.posted_at ? fmtDate(o.posted_at, 'UTC', 'd MMM') : CATEGORY_LABEL[o.category]}</span><span className="chip">{deadlineLabel(o.deadline).text}</span></div>
        <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div style={{ minWidth: 0 }}><div className="opp-card__org">{o.organization}</div><h3 className="opp-card__title"><a href={href}>{o.title}</a></h3></div>
          <div className="logo-circle" aria-hidden="true">{initials(o.organization)}</div>
        </div>
        <div className="tags">
          {o.status === 'unverified' && <span className="tag tag--unverified">Not yet verified</span>}
          {tags.filter(Boolean).slice(0, o.status === 'unverified' ? 2 : 3).map((t) => <span key={t} className="tag">{t}</span>)}
        </div>
      </div>
      <div className="opp-card__bottom">
        <div><div style={{ fontWeight: 600 }}>{pay ?? (o.type === 'job' ? 'Pay not listed' : 'Funding: see details')}</div><div className="muted small">{o.type === 'job' ? (o.allowed_timezones?.length ? `${o.allowed_timezones[0]}–${o.allowed_timezones.at(-1)}` : o.locations?.[0] ?? 'Remote') : countryName(o.host_country) ?? ''}</div></div>
        <span className="btn btn-primary btn-sm" aria-hidden="true">Details</span>
      </div>
    </article>
  );
}

/** Previous / next links for paged listing lists (plain links: works without JavaScript and for crawlers). */
/** Numbered pages (1 2 3 … 12) that keep the search and filters. Falls back to "next" when the total is unknown. */
export function Pager({ base, page = 1, hasNext, total = null, size = 24, q, extra = {} }) {
  if (page <= 1 && !hasNext) return null;
  const href = (n) => {
    const p = new URLSearchParams(Object.entries(extra).filter(([, v]) => v));
    if (q) p.set('q', q);
    if (n > 1) p.set('page', String(n));
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };
  const last = total != null ? lastPage(total, size) : hasNext ? page + 1 : page;
  return (
    <nav aria-label="Pages" className="pager">
      {page > 1 ? <a className="pager__step" rel="prev" href={href(page - 1)}>← Previous</a> : <span className="pager__step" aria-disabled="true">← Previous</span>}
      <ol className="pager__nums">
        {pageNumbers(page, last).map((n, i) => (n === '…'
          ? <li key={`gap-${i}`} className="pager__gap" aria-hidden="true">…</li>
          : <li key={n}>{n === page ? <span className="pager__num" aria-current="page">{n}</span> : <a className="pager__num" href={href(n)} aria-label={`Page ${n}`}>{n}</a>}</li>))}
      </ol>
      {page < last ? <a className="pager__step" rel="next" href={href(page + 1)}>Next →</a> : <span className="pager__step" aria-disabled="true">Next →</span>}
    </nav>
  );
}

/** Remote / Hybrid / On-site / Part-time links for job lists (keeps the search; resets to page 1). */
export function WorkFilter({ base, work, q, extra = {} }) {
  const href = (w) => {
    const p = new URLSearchParams(Object.entries(extra).filter(([, v]) => v));
    if (q) p.set('q', q);
    if (w) p.set('work', w);
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };
  return (
    <nav className="pub-tabs pub-tabs--work" aria-label="Work arrangement">
      <a href={href('')} aria-current={!work ? 'page' : undefined}>All</a>
      {Object.entries(WORK_LABEL).map(([k, label]) => <a key={k} href={href(k)} aria-current={work === k ? 'page' : undefined}>{label}</a>)}
    </nav>
  );
}

export function IndexPage({ data }) {
  const { kind, title, intro, items, filters, crumbs, q, work, page, hasNext, total } = data;
  const base = kind === 'job' ? '/jobs' : '/scholarships';
  return (
    <PublicLayout crumbs={crumbs}>
      <section className="pub-hero pub-hero--sm">
        <h1 className="pub-title">{title}</h1>
        <p className="pub-lead">{intro}</p>
        <form action={base} method="get" role="search" className="pub-search">
          <label className="sr-only" htmlFor="pub-q">Search</label>
          <Search size={18} aria-hidden="true" />
          <input id="pub-q" name="q" defaultValue={q ?? ''} placeholder={kind === 'job' ? 'Title, skill or company' : 'Programme, field or university'} />
          <button className="btn btn-primary">Search</button>
        </form>
        <nav aria-label="Browse" className="pill-row">
          {filters.map(([label, href, active]) => <a key={href} href={href} className="pill" aria-current={active ? 'page' : undefined} style={active ? { background: 'var(--ink)', color: 'var(--bg)' } : undefined}>{label}</a>)}
        </nav>
      </section>
      {kind === 'job' && <WorkFilter base={data.base ?? base} work={work} q={q} />}
      {total != null && <p className="muted small" style={{ margin: '0 0 12px' }}>{total} open {kind === 'job' ? (total === 1 ? 'job' : 'jobs') : total === 1 ? 'scholarship' : 'scholarships'}</p>}
      {items.length ? <div className="grid-3">{items.map((o) => <PublicCard key={o.id} o={o} />)}</div> : <p className="muted">No open listings here right now. New listings arrive daily: <a className="link" href="/signup">get matched by email</a>.</p>}
      <Pager base={data.base ?? base} page={page} hasNext={hasNext} total={total} q={q} extra={{ work }} />
      <section className="pub-cta">
        <h2 className="pub-cta__h">Get matched, not spammed</h2>
        <p>Create a free profile and CareerPilot scores every new {kind === 'job' ? 'remote job' : 'scholarship'} against your skills and eligibility, explains each match, and prepares applications that you approve before anything is sent.</p>
        <a className="btn pub-cta__btn" href="/signup">Create your profile</a>
      </section>
    </PublicLayout>
  );
}

export function filtersFor(kind, active) {
  if (kind === 'job') return [['All jobs', '/jobs', !active], ...Object.entries(CATEGORY_TO_SLUG).map(([c, s]) => [CATEGORY_LABEL[c], `/jobs/${s}`, active === c])];
  return [['All scholarships', '/scholarships', !active], ...Object.keys(LEVEL_SLUGS).map((l) => [LEVEL_LABEL[l], `/scholarships/${l}`, active === l]),
    ...['GB', 'DE', 'US', 'CA', 'AU', 'JP', 'KR', 'CN', 'NL', 'SE'].map((c) => [countryName(c), `/scholarships/${COUNTRY_TO_SLUG[c]}`, active === c])];
}

/** The 2–3 sentence factual answer that opens every listing page (GEO). */
export function answerFor(o) {
  if (o.summary) return o.summary;
  const dl = o.deadline ? `Applications close on ${fmtDate(o.deadline, 'UTC', 'd MMMM yyyy')} (UTC).` : 'No deadline is listed; check the official page.';
  if (o.type === 'job') {
    const pay = payLabel(o)?.base;
    return `${o.organization} is hiring a ${o.title}${o.remote_type ? ` (${REMOTE_LABEL[o.remote_type].toLowerCase()})` : ''}. ${pay ? `Pay: ${pay}. ` : ''}${dl}`;
  }
  return `${o.title} is offered by ${o.organization}${o.host_country ? ` in ${countryName(o.host_country)}` : ''}. Eligibility: ${eligibilityText(o)}. ${dl}`;
}

export function ListingPage({ data }) {
  const { o, similar, crumbs, closed } = data;
  const dl = deadlineLabel(o.deadline);
  const pay = o.type === 'job' ? payLabel(o)?.base : o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : null;
  const where = o.type === 'job' ? [workLabel(o), o.remote_type !== 'fully_remote' ? o.locations?.[0] : null].filter(Boolean).join(' · ') || null : countryName(o.host_country);
  const apply = o.application_url || o.source_url;
  // Some sources (Remote OK) require a followed link back; others get nofollow.
  const rel = o.source_follow_links ? 'noopener noreferrer' : 'noopener noreferrer nofollow';
  return (
    <PublicLayout crumbs={crumbs}>
      {closed && (
        <div className="pl-closed" role="status">
          <CalendarX size={20} aria-hidden="true" />
          <div style={{ minWidth: 0, flex: 1 }}><strong>Closed.</strong> This listing no longer accepts applications. The details stay here for reference; similar open listings are below.</div>
          <a className="btn btn-sm" href={o.type === 'job' ? '/jobs' : '/scholarships'}>See open listings</a>
        </div>
      )}
      <header className={`pl-hero cat-${o.category}`}>
        <span className="pl-hero__logo" aria-hidden="true">{initials(o.organization)}</span>
        <div style={{ minWidth: 0 }}>
          <span className="chip">{o.type === 'job' ? 'Job' : 'Scholarship'} · {CATEGORY_LABEL[o.category]}</span>
          <h1 className="pl-hero__title">{o.title}</h1>
          <p className="pl-hero__org">{o.organization}</p>
          <ul className="pl-hero__meta">
            {closed ? <li className="pl-hero__closed">Closed</li> : <li><CalendarClock size={14} aria-hidden="true" /> {dl.text}</li>}
            {pay && <li><Wallet size={14} aria-hidden="true" /> {pay}</li>}
            {where && <li><Globe2 size={14} aria-hidden="true" /> {where}</li>}
            {o.type === 'job' && o.employment_type && !(where ?? '').includes(EMPLOYMENT_LABEL[o.employment_type]) && <li>{EMPLOYMENT_LABEL[o.employment_type]}</li>}
          </ul>
        </div>
      </header>

      <div className="pl-layout">
        <article className="pl-main">
          <p className="pl-answer">{answerFor(o)}</p>
          <section className="pl-card" aria-labelledby="kf"><h2 id="kf" className="pl-card__h">Key facts</h2><KeyFacts o={o} timeZone="UTC" /></section>
          {o.description_sections && (
            <section className="pl-card" aria-label="Job description"><DescriptionSections sections={o.description_sections} organization={o.organization} /><p className="hint">Organized by CareerPilot from the original posting. The official page is the reference.</p></section>
          )}
          {!o.description_sections && !!(o.requirements ?? []).length && (
            <section className="pl-card"><h2 className="pl-card__h">Requirements</h2><ul className="pl-checks">{o.requirements.map((r) => <li key={r}><Check size={15} aria-hidden="true" />{r}</li>)}</ul></section>
          )}
          {!!(o.skills ?? []).length && (
            <section className="pl-card"><h2 className="pl-card__h">Skills</h2><ul className="pl-chips">{o.skills.map((k) => <li key={k}>{k}</li>)}</ul></section>
          )}
          {!!(o.required_documents ?? []).length && (
            <section className="pl-card"><h2 className="pl-card__h">Documents you need</h2><ul className="pl-checks">{o.required_documents.map((d) => <li key={d}><Check size={15} aria-hidden="true" />{d.replace(/_/g, ' ')}</li>)}</ul></section>
          )}
          <p className="small muted">
            Source: <a className="link" href={o.source_url} rel={rel} target="_blank">{o.source_name ?? 'official page'}</a>
            {o.source_attribution ? ` · ${o.source_attribution}` : ''} · Last verified {o.last_verified ? fmtDate(o.last_verified, 'UTC') : 'not yet'}. Summary written by CareerPilot from the listing; check the official page before applying. CareerPilot never asks for fees.
          </p>
        </article>

        <aside className="pl-side" aria-label="Apply">
          <div className="pl-card pl-apply">
            <div className="pl-apply__row"><span className="muted small">Deadline</span><strong>{o.deadline ? fmtDate(o.deadline, 'UTC', 'd MMM yyyy') : 'Not stated'}</strong></div>
            {pay && <div className="pl-apply__row"><span className="muted small">{o.type === 'job' ? 'Pay' : 'Funding'}</span><strong>{pay}</strong></div>}
            {closed ? (
              <>
                <p className="pl-apply__closed"><CalendarX size={16} aria-hidden="true" /> Applications are closed</p>
                <a className="btn btn-primary pl-apply__btn" href={o.type === 'job' ? '/jobs' : '/scholarships'}>See open listings</a>
              </>
            ) : (
              <>
                {apply && <a className="btn btn-primary pl-apply__btn" href={apply} rel={rel} target="_blank">Apply on the official site <ExternalLink size={15} aria-hidden="true" /></a>}
                <a className="btn pl-apply__btn" href="/signup">See how well you match</a>
              </>
            )}
            <p className="pl-apply__note"><ShieldCheck size={14} aria-hidden="true" /> Free. We never apply or email for you without your approval.</p>
          </div>
          <div className="pl-card pl-promo">
            <Sparkles size={18} aria-hidden="true" />
            <strong>Get a match score</strong>
            <p className="small">A free profile scores this listing against your skills and eligibility, explains why, and prepares your application.</p>
          </div>
        </aside>
      </div>

      {!!similar?.length && (
        <section style={{ marginTop: 40 }} aria-labelledby="sim-h">
          <h2 id="sim-h" className="pub-h2">{closed ? 'Similar open listings' : 'You may also like'}</h2>
          <div className="grid-3">{similar.map((s) => <PublicCard key={s.id} o={s} />)}</div>
        </section>
      )}
    </PublicLayout>
  );
}
