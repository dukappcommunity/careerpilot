// Regression: saved preferences have null test scores; Number(null) is 0, which failed GRE >= 260 and silently blocked saving.
import { expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { preferencesSchema } from '@core/schemas.js';

const mutateAsync = vi.fn(async () => ({}));
const data = { wants_jobs: true, wants_scholarships: true, job: {}, scholarship: {}, work_authorization: {}, interests: [], match_threshold: 70 };
vi.mock('@/hooks/useProfile', () => ({
  usePreferences: () => ({ isLoading: false, data }),
  useSavePreferences: () => ({ mutateAsync, isPending: false }),
}));
const { default: PreferencesForm } = await import('@/features/settings/PreferencesForm');

it('saves fresh preferences with empty optional numbers as null', async () => {
  const onSaved = vi.fn();
  render(<PreferencesForm onSaved={onSaved} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
  });
  await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
  const saved = mutateAsync.mock.calls[0][0];
  expect(saved.scholarship.test_scores).toEqual({ ielts: null, toefl: null, gre: null, gmat: null });
  expect(saved.job.min_salary).toBeNull();
  expect(screen.queryByText(/Some answers need fixing/)).toBeNull();
});

it('treats empty values as not given, but still validates real numbers', () => {
  const base = preferencesSchema.parse({ wants_jobs: true, wants_scholarships: true, job: {}, scholarship: {}, work_authorization: {} });
  const withGre = (gre) => preferencesSchema.safeParse({ ...base, scholarship: { ...base.scholarship, test_scores: { ...base.scholarship.test_scores, gre } } });
  for (const v of [null, '', undefined, Number.NaN]) expect(withGre(v).data?.scholarship.test_scores.gre).toBeNull();
  expect(withGre('310').data.scholarship.test_scores.gre).toBe(310);
  expect(withGre(0).success).toBe(false);
});
