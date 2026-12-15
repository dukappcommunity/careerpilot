import { expect, it } from 'vitest';
import { signInMessage } from '@/features/auth/AuthPages';

it('explains why a password sign-in failed', () => {
  expect(signInMessage({ code: 'email_not_confirmed', message: 'Email not confirmed' })).toMatch(/Confirm your email/);
  expect(signInMessage({ code: 'invalid_credentials', message: 'Invalid login credentials' })).toBe('Email or password is not right.');
  expect(signInMessage({ message: 'Request rate limit reached' })).toMatch(/Too many attempts/);
  expect(signInMessage(new TypeError('Failed to fetch'))).toMatch(/Could not reach the server/);
  expect(signInMessage({ message: 'Database error querying schema' })).toBe('Sign-in failed: Database error querying schema');
});
