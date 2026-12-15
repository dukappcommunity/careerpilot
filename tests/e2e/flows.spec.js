// The three journeys the spec requires: onboarding, approving + sending an email application, completing a manual one.
import { expect, test } from '@playwright/test';
import { USERS } from './global-setup.js';

// Diagnostics: when a step fails, the error message (visible in CI annotations) says what the page actually showed,
// plus browser errors and failed API calls.
test.beforeEach(async ({ page }, info) => {
  info.diag = { console: [], failed: [] };
  page.on('console', (m) => m.type() === 'error' && info.diag.console.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => info.diag.console.push(`pageerror: ${e.message.slice(0, 300)}`));
  page.on('response', async (r) => {
    if (r.status() >= 400 && /\/(rest|auth|functions)\/v1\//.test(r.url())) info.diag.failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, '')} ${(await r.text().catch(() => '')).slice(0, 200)}`);
  });
});

// After a failed test, report what the page showed and which API calls failed (shown as a CI annotation).
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500);
  console.log(`::warning title=${info.title.slice(0, 60)}::${`URL ${page.url()} | Page: ${text} | Browser errors: ${info.diag.console.join(' | ') || 'none'} | Failed API calls: ${info.diag.failed.join(' | ') || 'none'}`.replace(/%/g, '%25').replace(/\r?\n/g, ' ')}`);
});

async function see(page, locator, what) {
  try {
    await locator.first().waitFor({ timeout: 20_000 });
  } catch {
    const info = test.info();
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
    throw new Error(`Expected to see ${what} at ${page.url()}\nPage shows: ${text}\nBrowser errors: ${info.diag.console.join(' | ') || 'none'}\nFailed API calls: ${info.diag.failed.join(' | ') || 'none'}`);
  }
  return locator.first();
}

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 });
}

test('onboarding: consent, manual profile, preferences, finish', async ({ page }) => {
  await signIn(page, USERS.fresh);
  await expect(page).toHaveURL(/\/app\/welcome/);
  await (await see(page, page.getByText('Match me with listings'), 'the consent step')).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: "I'll fill in my profile manually" }).click();
  await page.getByRole('textbox', { name: 'Full name' }).fill(USERS.fresh.full_name);
  await page.getByRole('textbox', { name: 'Headline' }).fill('Data analyst');
  await page.locator('#skills-input').fill('SQL');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click(); // links
  await page.getByRole('button', { name: 'Save and continue' }).click(); // preferences
  await page.getByRole('button', { name: 'Save and continue' }).click(); // notifications
  await expect(page.getByText('Ask me before every action')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Ask me before every action/ })).toBeChecked();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Aline');
});

test('email application: review, approve, fallback to send manually, confirm', async ({ page }) => {
  await signIn(page, USERS.ready);
  await page.goto('/app/jobs?q=Contoso');
  await (await see(page, page.getByRole('link', { name: 'Frontend Engineer (React)' }), 'the Contoso demo job in search results')).click();
  await page.getByRole('button', { name: /Review email/ }).click();
  await expect(page).toHaveURL(/\/applications\/[0-9a-f-]{36}/);
  // No email drafted yet, so the application is "Incomplete"; open the review page to draft it.
  const appUrl = page.url().match(/(\/app\/applications\/[0-9a-f-]{36})/)[1];
  await page.goto(`${appUrl}/review`);
  await page.getByRole('button', { name: /Draft the email|Redraft email/ }).click();
  await expect(page.getByText('Email that will be sent')).toBeVisible();
  await expect(page.getByText('jobs@example.com').first()).toBeVisible();
  await page.getByRole('button', { name: 'Approve and send' }).click();
  await page.getByRole('button', { name: 'Yes, send it' }).click();
  // No mailbox connected: the system must not send, and must hand over a ready-to-send copy.
  await expect(page.getByRole('heading', { name: 'Send this yourself' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in my email app' })).toHaveAttribute('href', /^mailto:jobs%40example\.com/);
  await page.getByRole('button', { name: 'I sent it' }).click();
  await expect(page.getByText(/Submitted/).first()).toBeVisible();
  await page.goto('/app/activity');
  await expect(page.getByText('You approved an application')).toBeVisible();
});

test('manual application: guided page, mark as submitted', async ({ page }) => {
  await signIn(page, USERS.ready);
  await page.goto('/app/jobs?q=Northwind');
  await (await see(page, page.getByRole('link', { name: 'Senior Data Analyst' }), 'the Northwind demo job in search results')).click();
  await page.getByRole('button', { name: 'Start guided application' }).click();
  await expect(page).toHaveURL(/\/guided$/);
  await expect(page.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expect(page.getByText('You do this').first()).toBeVisible();
  await page.getByRole('checkbox').first().check();
  await page.getByLabel('Confirmation number').fill('NW-123');
  await page.getByRole('button', { name: 'Mark as submitted' }).click();
  await expect(page.getByText(/Submitted .* NW-123/)).toBeVisible();
});

test('public listing pages are readable without JavaScript', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/faq');
  await expect(page.getByRole('heading', { name: 'Frequently asked questions' })).toBeVisible();
  await ctx.close();
});
