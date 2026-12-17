import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import '@/styles/tokens.css';
import '@/styles/base.css';
import '@/styles/app.css';
import '@/i18n/lazy'; // starts loading i18next after the shell
import { persistOptions, queryClient } from '@/lib/queryClient';
import { initSentryWhenIdle } from '@/lib/sentry';
import { reloadForNewBuild } from '@/lib/staleBuild';
import { AuthProvider } from '@/hooks/useAuth';
import App from './App';

const Toasts = lazy(() => import('@/components/Toasts'));

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <Suspense fallback={null}><Toasts /></Suspense>
        </AuthProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
);

initSentryWhenIdle();
// Vite reports a failed on-demand load (old tab after a deploy) here: reload once to get the new build.
window.addEventListener('vite:preloadError', (e) => {
  if (reloadForNewBuild()) e.preventDefault();
});
