// Sentry loads after the page is idle. PII scrubbing: resumes, emails, documents and form contents never reach Sentry.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /\+?\d[\d\s()-]{7,}\d/g;

export function scrub(value) {
  if (typeof value === 'string') return value.replace(EMAIL, '[email]').replace(PHONE, '[phone]');
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /resume|document|payload|answer|body|email|phone|token|password|profile|cover|essay|file/i.test(k) ? '[scrubbed]' : scrub(v);
    }
    return out;
  }
  return value;
}

export function beforeSend(event) {
  delete event.user;
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.url) event.request.url = event.request.url.split('?')[0];
  }
  if (event.message) event.message = scrub(event.message);
  event.exception?.values?.forEach((e) => (e.value = scrub(e.value)));
  event.breadcrumbs = (event.breadcrumbs ?? []).filter((b) => b.category !== 'console').map((b) => ({ ...b, message: scrub(b.message), data: b.data ? scrub(b.data) : undefined }));
  event.extra = event.extra ? scrub(event.extra) : undefined;
  return event;
}

let loaded = null;

/** Report a caught error once Sentry has loaded (beforeSend scrubs personal data). No-op otherwise. */
export function reportError(error, extra) {
  loaded?.captureException(error, extra ? { extra } : undefined);
}

export function initSentryWhenIdle() {
  const dsn = import.meta.env.VITE_SENTRY_DSN;
  if (!dsn) return;
  const start = () =>
    import('@sentry/react').then((Sentry) => {
      Sentry.init({ dsn, environment: import.meta.env.MODE, sendDefaultPii: false, tracesSampleRate: 0, beforeSend, beforeBreadcrumb: (b) => (b.category === 'ui.input' ? null : b) });
      loaded = Sentry;
    });
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 5000 });
  else setTimeout(start, 3000);
}
