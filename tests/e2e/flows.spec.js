// The three journeys the spec requires: onboarding, approving + sending an email application, completing a manual one.
import { expect, test } from '@playwright/test';
import { USERS } from './global-setup.js';

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('onboarding: consent, manual profile, preferences, finish', async ({ page }) => {
  await signIn(page, USERS.fresh);
  await expect(page).toHaveURL(/\/app\/welcome/);
  await page.getByText('Match me with listings').click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: "I'll fill in my profile manually" }).click();
  await page.getByLabel('Full name').fill(USERS.fresh.full_name);
  await page.getByLabel('Headline').fill('Data analyst');
  await page.locator('#skills-input').fill('SQL');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByRole('button', { name: 'Continue' }).click(); // links
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByRole('button', { name: 'Save notification settings' }).click();
  await expect(page.getByText('Ask me before every action (recommended)')).toBeVisible();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Aline');
});

test('email application: review, approve, fallback to send manually, confirm', async ({ page }) => {
  await signIn(page, USERS.ready);
  await page.goto('/app/jobs?q=Contoso');
  await page.getByRole('link', { name: 'Frontend Engineer (React)' }).first().click();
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
  await page.getByRole('link', { name: 'Senior Data Analyst' }).first().click();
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
