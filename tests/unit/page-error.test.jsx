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
