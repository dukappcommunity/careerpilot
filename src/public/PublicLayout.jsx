import { Compass } from 'lucide-react';

export default function PublicLayout({ children, crumbs }) {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="pub-header">
        <a href="/" className="row" style={{ textDecoration: 'none', fontWeight: 600 }} aria-label="CareerPilot home">
          <span className="rail__logo" style={{ margin: 0, width: 36, height: 36 }}><Compass size={18} aria-hidden="true" /></span> CareerPilot
        </a>
        <nav aria-label="Main" className="pub-nav">
          <a href="/jobs">Remote jobs</a>
          <a href="/scholarships">Scholarships</a>
          <a href="/guides">Guides</a>
          <a href="/how-it-works">How it works</a>
        </nav>
        <div className="row">
          <a className="btn btn-sm btn-ghost" href="/login">Sign in</a>
          <a className="btn btn-sm btn-primary" href="/signup">Get started</a>
        </div>
      </header>
      {crumbs && (
        <nav aria-label="Breadcrumb" className="pub-crumbs small">
          <ol className="list-plain row">{crumbs.map(([name, href], i) => <li key={href}>{i < crumbs.length - 1 ? <><a href={href}>{name}</a> /</> : <span aria-current="page">{name}</span>}</li>)}</ol>
        </nav>
      )}
      <main id="main" className="pub-main">{children}</main>
      <footer className="pub-footer small">
        <nav aria-label="Footer" className="row">
          <a href="/about">About</a><a href="/editorial-policy">How we find and verify listings</a><a href="/faq">FAQ</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/llms.txt">llms.txt</a>
        </nav>
        <p className="muted">CareerPilot never applies or emails on your behalf without your approval. Listings link to their official sources.</p>
      </footer>
    </>
  );
}
