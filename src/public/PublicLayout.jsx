import { Compass } from 'lucide-react';

const FOOTER = [
  ['Explore', [['Remote jobs', '/jobs'], ['Scholarships', '/scholarships'], ['Guides', '/guides'], ['How it works', '/how-it-works']]],
  ['About', [['About CareerPilot', '/about'], ['How we find and verify listings', '/editorial-policy'], ['FAQ', '/faq'], ['llms.txt', '/llms.txt']]],
  ['Legal', [['Privacy', '/privacy'], ['Terms', '/terms']]],
];

export default function PublicLayout({ children, crumbs }) {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="pub-header">
        <div className="pub-header__inner">
          <a href="/" className="pub-logo" aria-label="CareerPilot home"><span className="pub-logo__mark" aria-hidden="true"><Compass size={18} /></span> CareerPilot</a>
          <nav aria-label="Main" className="pub-nav">
            <a href="/jobs">Remote jobs</a>
            <a href="/scholarships">Scholarships</a>
            <a href="/guides">Guides</a>
            <a href="/how-it-works">How it works</a>
          </nav>
          <div className="pub-actions">
            <a className="btn btn-sm btn-ghost" href="/login">Sign in</a>
            <a className="btn btn-sm btn-primary" href="/signup">Get started</a>
          </div>
        </div>
      </header>
      {crumbs && (
        <nav aria-label="Breadcrumb" className="pub-crumbs small">
          <ol>{crumbs.map(([name, href], i) => <li key={href}>{i < crumbs.length - 1 ? <a href={href}>{name}</a> : <span aria-current="page">{name}</span>}</li>)}</ol>
        </nav>
      )}
      <main id="main" className="pub-main">{children}</main>
      <footer className="pub-footer">
        <div className="pub-footer__inner">
          <div className="pub-footer__brand">
            <a href="/" className="pub-logo"><span className="pub-logo__mark" aria-hidden="true"><Compass size={18} /></span> CareerPilot</a>
            <p className="small">Remote jobs and funded scholarships, matched to you. CareerPilot never applies or emails on your behalf without your approval. Listings link to their official sources.</p>
          </div>
          {FOOTER.map(([title, links]) => (
            <nav key={title} aria-label={title} className="pub-footer__col">
              <h2 className="pub-footer__h">{title}</h2>
              <ul>{links.map(([l, h]) => <li key={h}><a href={h}>{l}</a></li>)}</ul>
            </nav>
          ))}
        </div>
      </footer>
    </>
  );
}
