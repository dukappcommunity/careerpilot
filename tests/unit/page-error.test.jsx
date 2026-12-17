import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import PageErrorBoundary from '@/components/PageErrorBoundary';

function Boom() {
  throw new Error('render failed');
}

it('shows a friendly message instead of a blank app when a page fails to render', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<PageErrorBoundary resetKey="/app/x"><Boom /></PageErrorBoundary>);
  expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong on this page');
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  spy.mockRestore();
});

it('reloads once (not in a loop) when an app update removed the file a page needed', async () => {
  const { isStaleBuildError, reloadForNewBuild } = await import('@/lib/staleBuild');
  expect(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Markdown-abc.js'))).toBe(true);
  expect(isStaleBuildError(new Error('render failed'))).toBe(false);
  const store = new Map();
  const win = { sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, location: { reload: vi.fn() } };
  expect(reloadForNewBuild(win)).toBe(true);
  expect(reloadForNewBuild(win)).toBe(false); // second failure within a minute: show the error page instead
  expect(win.location.reload).toHaveBeenCalledTimes(1);
});
