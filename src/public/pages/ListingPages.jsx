// Public listing pages (edge-rendered): index, category / country / level pages and one page per listing.
import KeyFacts, { eligibilityText } from '@/components/KeyFacts';
import { CATEGORY_LABEL, EMPLOYMENT_LABEL, LEVEL_LABEL, REMOTE_LABEL, countryName, deadlineLabel, fmtDate, initials, payLabel } from '@/lib/format';
import PublicLayout from '../PublicLayout';
import { CATEGORY_TO_SLUG, COUNTRY_TO_SLUG, LEVEL_SLUGS } from '../taxonomy';

export function PublicCard({ o }) {
  const href = `/${o.type === 'job' ? 'jobs' : 'scholarships'}/${o.slug}`;
  const pay = o.type === 'job' ? payLabel(o)?.base : o.funding_type === 'full' ? 'Fully funded' : o.funding_type === 'partial' ? 'Partially funded' : null;
  const tags = o.type === 'job' ? [EMPLOYMENT_LABEL[o.employment_type], REMOTE_LABEL[o.remote_type]] : (o.degree_levels ?? []).map((l) => LEVEL_LABEL[l]);
  return (
    <article className={`opp-card cat-${o.category}`}>
      <div className="opp-card__top">
        <div className="spread"><span className="chip">{o.posted_at ? fmtDate(o.posted_at, 'UTC', 'd MMM') : CATEGORY_LABEL[o.category]}</span><span className="chip">{deadlineLabel(o.deadline).text}</span></div>
        <div className="spread" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div style={{ minWidth: 0 }}><div className="opp-card__org">{o.organization}</div><h3 className="opp-card__title"><a href={href}>{o.title}</a></h3></div>
          <div className="logo-circle" aria-hidden="true">{initials(o.organization)}</div>
        </div>
        <div className="tags">{tags.filter(Boolean).slice(0, 3).map((t) => <span key={t} className="tag">{t}</span>)}</div>
      </div>
      <div className="opp-card__bottom">
        <div><div style={{ fontWeight: 600 }}>{pay ?? (o.type === 'job' ? 'Pay not listed' : 'Funding: see details')}</div><div className="muted small">{o.type === 'job' ? (o.allowed_timezones?.length ? `${o.allowed_timezones[0]}–${o.allowed_timezones.at(-1)}` : o.locations?.[0] ?? 'Remote') : countryName(o.host_country) ?? ''}</div></div>
        <span className="btn btn-primary btn-sm" aria-hidden="true">Details</span>
      </div>
    </article>
  );
}

/** Previous / next links for paged listing lists (plain links: works without JavaScript and for crawlers). */
export function Pager({ base, page = 1, hasNext, q }) {
  if (page <= 1 && !hasNext) return null;
  const href = (n) => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (n > 1) p.set('page', String(n));
    const qs = p.toString();
    return qs ? `${base}?${qs}` : base;
  };
  return (
    <nav aria-label="Pages" className="row" style={{ marginTop: 24, justifyContent: 'center', alignItems: 'center' }}>
      {page > 1 && <a className="btn" rel="prev" href={href(page - 1)}>← Newer</a>}
      <span className="muted small">Page {page}</span>
      {hasNext && <a className="btn" rel="next" href={href(page + 1)}>Older →</a>}
    </nav>
  );
}

export function IndexPage({ data }) {
  const { kind, title, intro, items, filters, crumbs, q, page, hasNext } = data;
  const base = kind === 'job' ? '/jobs' : '/scholarships';
  return (
    <PublicLayout crumbs={crumbs}>
      <section className="stack" style={{ marginBottom: 24 }}>
        <h1 className="headline" style={{ fontSize: 'clamp(32px, 5vw, 48px)', lineHeight: 1.1 }}>{title}</h1>
        <p className="muted" style={{ maxWidth: 720 }}>{intro}</p>
        <form action={base} method="get" role="search" className="row">
          <label className="sr-only" htmlFor="pub-q">Search</label>
          <input id="pub-q" name="q" className="input" style={{ maxWidth: 420 }} defaultValue={q ?? ''} placeholder={kind === 'job' ? 'Title, skill or company' : 'Programme, field or university'} />
          <button className="btn btn-primary">Search</button>
        </form>
        <nav aria-label="Browse" className="pill-row">
          {filters.map(([label, href, active]) => <a key={href} href={href} className="pill" aria-current={active ? 'page' : undefined} style={active ? { background: 'var(--ink)', color: 'var(--bg)' } : undefined}>{label}</a>)}
        </nav>
      </section>
      {items.length ? <div className="grid-3">{items.map((o) => <PublicCard key={o.id} o={o} />)}</div> : <p className="muted">No open listings here right now. New listings arrive daily: <a className="link" href="/signup">get matched by email</a>.</p>}
      <Pager base={data.base ?? base} page={page} hasNext={hasNext} q={q} />
      <section className="panel stack-sm" style={{ marginTop: 32 }}>
        <h2 style={{ fontSize: 20 }}>Get matched, not spammed</h2>
        <p>Create a free profile and CareerPilot scores every new {kind === 'job' ? 'remote job' : 'scholarship'} against your skills and eligibility, explains each match, and prepares applications that you approve before anything is sent.</p>
        <a className="btn btn-primary" style={{ alignSelf: 'flex-start' }} href="/signup">Create your profile</a>
      </section>
    </PublicLayout>
  );
}

export function filtersFor(kind, active) {
  if (kind === 'job') return [['All remote jobs', '/jobs', !active], ...Object.entries(CATEGORY_TO_SLUG).map(([c, s]) => [CATEGORY_LABEL[c], `/jobs/${s}`, active === c])];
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
  return (
    <PublicLayout crumbs={crumbs}>
      <article className="stack" style={{ maxWidth: 860 }}>
        {closed && (
          <div className="notice notice-danger" role="status"><strong>Closed.</strong>&nbsp;This listing no longer accepts applications. Similar open listings are below.</div>
        )}
        <header className={`panel cat-${o.category}`} style={{ background: 'var(--cat)', color: 'var(--pastel-ink)', border: 0 }}>
          <div className="stack-sm">
            <span className="chip" style={{ alignSelf: 'flex-start' }}>{o.type === 'job' ? 'Remote job' : 'Scholarship'} · {CATEGORY_LABEL[o.category]}</span>
            <h1 className="page-title">{o.title}</h1>
            <p style={{ fontWeight: 500 }}>{o.organization}</p>
          </div>
        </header>
        <p style={{ fontSize: 18, lineHeight: 1.6 }}>{answerFor(o)}</p>
        <section aria-labelledby="kf"><h2 id="kf" style={{ fontSize: 20, marginBottom: 8 }}>Key facts</h2><KeyFacts o={o} timeZone="UTC" /></section>
        {!!(o.requirements ?? []).length && <section><h2 style={{ fontSize: 20 }}>Requirements</h2><ul>{o.requirements.map((r) => <li key={r}>{r}</li>)}</ul></section>}
        {!!(o.skills ?? []).length && <section><h2 style={{ fontSize: 20 }}>Skills</h2><p>{o.skills.join(', ')}</p></section>}
        {!!(o.required_documents ?? []).length && <section><h2 style={{ fontSize: 20 }}>Documents you need</h2><ul>{o.required_documents.map((d) => <li key={d}>{d.replace(/_/g, ' ')}</li>)}</ul></section>}
        <div className="row">
          {!closed && <a className="btn btn-primary" href={o.application_url || o.source_url} rel="noopener noreferrer nofollow" target="_blank">Apply on the official site</a>}
          <a className="btn" href="/signup">See how well you match</a>
        </div>
        <p className="small muted">
          Source: <a className="link" href={o.source_url} rel="noopener noreferrer nofollow" target="_blank">{o.source_name ?? 'official page'}</a>
          {o.source_attribution ? ` · ${o.source_attribution}` : ''} · Last verified {o.last_verified ? fmtDate(o.last_verified, 'UTC') : 'not yet'}. Summary written by CareerPilot from the listing; check the official page before applying. CareerPilot never asks for fees.
        </p>
      </article>
      {!!similar?.length && (
        <section style={{ marginTop: 32 }} aria-labelledby="sim-h">
          <h2 id="sim-h" className="card-title" style={{ marginBottom: 16 }}>{closed ? 'Similar open listings' : 'You may also like'}</h2>
          <div className="grid-3">{similar.map((s) => <PublicCard key={s.id} o={s} />)}</div>
        </section>
      )}
    </PublicLayout>
  );
}
