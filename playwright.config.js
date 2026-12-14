// End-to-end tests against the local stack: `npx supabase start` + `npx supabase functions serve` + `npm run dev`.
// Global setup creates confirmed test users with the service role key (see tests/e2e/global-setup.js).
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  globalSetup: './tests/e2e/global-setup.js',
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173', trace: 'retain-on-failure', locale: 'en-GB', timezoneId: 'Africa/Kigali' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /onboarding/ },
  ],
  // The production build (prerendered public pages + app shell), served by `vite preview` with the same rewrites as hosting.
  webServer: process.env.E2E_BASE_URL ? undefined : { command: 'npm run build && npx vite preview --port 5173 --strictPort', port: 5173, reuseExistingServer: true, timeout: 180_000 },
});
