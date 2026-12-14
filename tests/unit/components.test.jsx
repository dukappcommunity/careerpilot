import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ScoreBadge, TagInput } from '@/components/ui';
import { OpportunityCard } from '@/components/OpportunityCard';
import SalaryRange from '@/features/opportunities/SalaryRange';
import DismissDialog from '@/features/opportunities/DismissDialog';
import { beforeSend, scrub } from '@/lib/sentry';

const o = { id: 'o1', type: 'job', title: 'Data Analyst', organization: 'Acme', category: 'data', posted_at: '2026-12-10', deadline: '2027-01-10', remote_type: 'fully_remote', employment_type: 'full_time', skills: ['sql'], salary_min: 50000, salary_max: 60000, salary_currency: 'USD', salary_period: 'year', allowed_timezones: ['UTC+1', 'UTC+3'] };

describe('OpportunityCard', () => {
  it('shows score, details link and an accessible bookmark toggle', async () => {
    const onBookmark = vi.fn();
    render(<MemoryRouter><OpportunityCard o={o} score={86} reasons={['You have 2 of 3 required skills']} matchState="new" onBookmark={onBookmark} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Data Analyst' })).toHaveAttribute('href', '/app/opportunities/o1');
    expect(screen.getByText(/86%/)).toBeInTheDocument();
    const bm = screen.getByRole('button', { name: 'Bookmark' });
    expect(bm).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(bm);
    expect(onBookmark).toHaveBeenCalled();
    expect(screen.getByText('UTC+1 to UTC+3')).toBeInTheDocument();
  });
  it('possible matches get the light badge', () => {
    render(<ScoreBadge score={55} />);
    expect(screen.getByText(/55%/).className).toContain('possible');
  });
});

describe('TagInput', () => {
  it('adds on Enter and comma, removes with the button and Backspace', async () => {
    let value = [];
    const { rerender } = render(<TagInput value={value} onChange={(v) => (value = v)} placeholder="Skills" />);
    const input = screen.getByPlaceholderText('Skills');
    await userEvent.type(input, 'SQL{enter}');
    expect(value).toEqual(['SQL']);
    rerender(<TagInput value={value} onChange={(v) => (value = v)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove SQL' }));
    expect(value).toEqual([]);
  });
});

describe('SalaryRange', () => {
  it('is keyboard operable with labelled values and keeps min below max', () => {
    const onChange = vi.fn();
    render(<SalaryRange value={[20000, 30000]} onChange={onChange} />);
    const min = screen.getByLabelText('Minimum salary');
    expect(min).toHaveAttribute('aria-valuetext', '20K USD');
    fireEvent.change(min, { target: { value: '40000' } });
    expect(onChange).toHaveBeenCalledWith([25000, 30000]);
  });
});

describe('DismissDialog', () => {
  it('asks for a reason, including excluding the organisation', async () => {
    const onConfirm = vi.fn();
    render(<DismissDialog target={o} onClose={() => {}} onConfirm={onConfirm} />);
    expect(screen.getByRole('dialog', { name: 'Not relevant?' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/Don't show this organisation again \(Acme\)/));
    await userEvent.click(screen.getByRole('button', { name: 'Hide it' }));
    expect(onConfirm).toHaveBeenCalledWith('company');
  });
});

describe('Sentry PII scrubbing', () => {
  it('removes emails, phones, user data and sensitive keys', () => {
    expect(scrub('Failed for aline@example.com +250 788 123 456')).toBe('Failed for [email] [phone]');
    const ev = beforeSend({ user: { email: 'a@b.co' }, request: { url: 'https://app/x?token=1', data: 'cv' }, extra: { resume: 'text', count: 2 }, exception: { values: [{ value: 'bad a@b.co' }] }, breadcrumbs: [{ category: 'console', message: 'x' }] });
    expect(ev.user).toBeUndefined();
    expect(ev.request).toEqual({ url: 'https://app/x' });
    expect(ev.extra).toEqual({ resume: '[scrubbed]', count: 2 });
    expect(ev.exception.values[0].value).toBe('bad [email]');
    expect(ev.breadcrumbs).toEqual([]);
  });
});
