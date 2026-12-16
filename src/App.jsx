// Main entry and router for the signed-in app (/app/*) and auth screens. Public pages are served as static/edge HTML.
import { Suspense, lazy, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import AppShell from '@/components/AppShell';
import { LineSkeleton } from '@/components/ui';
import PageErrorBoundary from '@/components/PageErrorBoundary';
import { withI18n } from '@/i18n/lazy';

// Route-level code splitting: each screen is its own chunk (auth screens too: they carry Zod + React Hook Form).
const auth = (name) => lazy(() => import('@/features/auth/AuthPages').then((m) => ({ default: m[name] })));
const LoginPage = auth('LoginPage');
const SignupPage = auth('SignupPage');
const TwoStepPage = auth('TwoStepPage');
const MfaPage = auth('MfaPage');
const ResetPage = auth('ResetPage');
const UpdatePasswordPage = auth('UpdatePasswordPage');
const AuthCallback = auth('AuthCallback');
const HomePage = lazy(withI18n(() => import('@/features/dashboard/HomePage')));
const FindPage = lazy(withI18n(() => import('@/features/opportunities/FindPage')));
const OpportunityDetail = lazy(withI18n(() => import('@/features/opportunities/OpportunityDetail')));
const ComparePage = lazy(withI18n(() => import('@/features/opportunities/ComparePage')));
const SavedMatches = lazy(withI18n(() => import('@/features/matches/SavedMatches')));
const ApplicationsPage = lazy(withI18n(() => import('@/features/applications/ApplicationsPage')));
const ApplicationDetail = lazy(withI18n(() => import('@/features/applications/ApplicationDetail')));
const ReviewPage = lazy(withI18n(() => import('@/features/applications/ReviewPage')));
const GuidedApplication = lazy(withI18n(() => import('@/features/applications/GuidedApplication')));
const CalendarPage = lazy(withI18n(() => import('@/features/applications/CalendarPage')));
const ProfilePage = lazy(withI18n(() => import('@/features/profile/ProfilePage')));
const Onboarding = lazy(withI18n(() => import('@/features/profile/Onboarding')));
const ActivityLog = lazy(withI18n(() => import('@/features/dashboard/ActivityLog')));
const SettingsLayout = lazy(withI18n(() => import('@/features/settings/SettingsLayout')));
const PreferencesForm = lazy(withI18n(() => import('@/features/settings/PreferencesForm')));
const NotificationSettings = lazy(withI18n(() => import('@/features/settings/NotificationSettings')));
const EmailSettings = lazy(withI18n(() => import('@/features/email/EmailSettings')));
const AutomationSettings = lazy(withI18n(() => import('@/features/settings/AutomationSettings')));
const SecuritySettings = lazy(withI18n(() => import('@/features/settings/SecuritySettings')));
const PrivacySettings = lazy(withI18n(() => import('@/features/settings/PrivacySettings')));
const AdminPage = lazy(withI18n(() => import('@/features/admin/AdminPage')));
const AdminShell = lazy(() => import('@/features/admin/AdminShell'));

function Page({ children }) {
  const { pathname } = useLocation();
  return <PageErrorBoundary resetKey={pathname}><Suspense fallback={<div role="status"><span className="sr-only">Loading</span><LineSkeleton lines={6} /></div>}>{children}</Suspense></PageErrorBoundary>;
}

/**
 * Browsing needs no account: a signed-out visitor on an app listing page is sent to the public version
 * (/app/jobs -> /jobs, /app/opportunities/:id -> /jobs/<slug>). Returns null for pages that do need an account.
 */
export function guestPath(pathname, search = '') {
  const q = new URLSearchParams(search).get('q');
  const qs = q ? `?${new URLSearchParams({ q })}` : '';
  if (/^\/app\/jobs\/?$/.test(pathname)) return `/jobs${qs}`;
  if (/^\/app\/scholarships\/?$/.test(pathname)) return `/scholarships${qs}`;
  const m = pathname.match(/^\/app\/opportunities\/([0-9a-f-]{36})\/?$/i);
  if (m) return { id: m[1] };
  return null;
}

/** Full page load (public pages are server-rendered, outside this app). */
function GoPublic({ to }) {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let href = to;
      if (typeof to === 'object') {
        // Look the listing up in the public view (open listings only); fall back to the job list.
        const { data } = await supabase.from('public_opportunities').select('type, slug').eq('id', to.id).maybeSingle();
        href = data ? `/${data.type === 'job' ? 'jobs' : 'scholarships'}/${data.slug}` : '/jobs';
      }
      if (!cancelled) window.location.replace(href);
    })();
    return () => { cancelled = true; };
  }, [to]);
  return <div className="auth-wrap" role="status"><LineSkeleton /></div>;
}

/** Signed in + two-step passed. New users go to onboarding first. */
function RequireUser() {
  const { status, user } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <div className="auth-wrap" role="status"><LineSkeleton /></div>;
  if (status === 'signed_out') {
    const pub = guestPath(location.pathname, location.search);
    if (pub) return <GoPublic to={pub} />;
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  if (status === 'two_step') return <Navigate to="/auth/code" replace />;
  const adminArea = user?.role === 'admin' && location.pathname.startsWith('/app/admin');
  if (user && user.onboarding_step !== 'done' && !adminArea && !location.pathname.startsWith('/app/welcome') && !location.pathname.startsWith('/app/settings')) return <Navigate to="/app/welcome" replace />;
  return <Outlet />;
}

/** Admins only, with an authenticator-app session (aal2). The database enforces the same rule. */
export function RequireAdmin() {
  const { isAdmin, aal } = useAuth();
  const location = useLocation();
  if (!isAdmin) return <Navigate to="/app" replace />;
  if (aal !== 'aal2') return <Navigate to="/auth/mfa" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Page><LoginPage /></Page>} />
      <Route path="/signup" element={<Page><SignupPage /></Page>} />
      <Route path="/auth/code" element={<Page><TwoStepPage /></Page>} />
      <Route path="/auth/mfa" element={<Page><MfaPage /></Page>} />
      <Route path="/auth/reset" element={<Page><ResetPage /></Page>} />
      <Route path="/auth/update-password" element={<Page><UpdatePasswordPage /></Page>} />
      <Route path="/auth/callback" element={<Page><AuthCallback /></Page>} />

      <Route element={<RequireUser />}>
        {/* Admin console: its own layout and menu. Admins can still open the user app at /app. */}
        <Route element={<RequireAdmin />}>
          <Route path="/app/admin" element={<Page><AdminShell /></Page>}>
            <Route index element={<Page><AdminPage /></Page>} />
            <Route path=":section" element={<Page><AdminPage /></Page>} />
          </Route>
        </Route>
        <Route path="/app" element={<AppShell />}>
          <Route index element={<Page><HomePage /></Page>} />
          <Route path="welcome" element={<Page><Onboarding /></Page>} />
          <Route path="jobs" element={<Page><FindPage key="job" type="job" /></Page>} />
          <Route path="scholarships" element={<Page><FindPage key="scholarship" type="scholarship" /></Page>} />
          <Route path="saved" element={<Page><SavedMatches /></Page>} />
          <Route path="compare" element={<Page><ComparePage /></Page>} />
          <Route path="opportunities/:id" element={<Page><OpportunityDetail /></Page>} />
          <Route path="applications" element={<Page><ApplicationsPage /></Page>} />
          <Route path="applications/:id" element={<Page><ApplicationDetail /></Page>} />
          <Route path="applications/:id/review" element={<Page><ReviewPage /></Page>} />
          <Route path="applications/:id/guided" element={<Page><GuidedApplication /></Page>} />
          <Route path="calendar" element={<Page><CalendarPage /></Page>} />
          <Route path="profile" element={<Page><ProfilePage /></Page>} />
          <Route path="activity" element={<Page><ActivityLog /></Page>} />
          <Route path="settings" element={<Page><SettingsLayout /></Page>}>
            <Route index element={<Navigate to="preferences" replace />} />
            <Route path="preferences" element={<Page><PreferencesForm /></Page>} />
            <Route path="notifications" element={<Page><NotificationSettings /></Page>} />
            <Route path="email" element={<Page><EmailSettings /></Page>} />
            <Route path="automation" element={<Page><AutomationSettings /></Page>} />
            <Route path="security" element={<Page><SecuritySettings /></Page>} />
            <Route path="privacy" element={<Page><PrivacySettings /></Page>} />
          </Route>
          <Route path="*" element={<div className="dash-card page-error"><span className="page-error__icon" aria-hidden="true">?</span><h1 className="gd-h">We couldn&apos;t find that page</h1><p className="hint">The link may be old, or the item may have been removed.</p><div className="row"><a className="btn btn-primary" href="/app">Go home</a><a className="btn" href="/app/jobs">Find jobs</a></div></div>} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}
