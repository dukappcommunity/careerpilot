// Catches a rendering error in one page so the rest of the app keeps working, and offers a way out.
import { Component } from 'react';
import { AlertTriangle } from 'lucide-react';
import { reportError } from '@/lib/sentry';
import { isStaleBuildError, reloadForNewBuild } from '@/lib/staleBuild';

export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // An app update replaced the file this page needed: load the new version instead of showing an error.
    if (isStaleBuildError(error) && reloadForNewBuild()) return;
    // Reported to Sentry when it has loaded (it scrubs personal data first); never shown to the user.
    reportError(error, { componentStack: info?.componentStack });
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="dash-card page-error" role="alert">
        <span className="page-error__icon" aria-hidden="true"><AlertTriangle size={22} /></span>
        <h1 className="gd-h">Something went wrong on this page</h1>
        <p className="hint">Nothing was sent or changed. Try again, or go back to your home page.</p>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={() => this.setState({ error: null })}>Try again</button>
          <a className="btn" href="/app">Go home</a>
        </div>
      </div>
    );
  }
}
