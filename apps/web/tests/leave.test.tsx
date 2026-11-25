import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplyForm } from '@/components/leave/apply-form';
import { monthRange, previewWorkingDays } from '@/lib/leave';
import { envelope, errorEnvelope, renderWithProviders, routeFetch } from './utils';

vi.mock('@/lib/session', () => ({
  useSession: () => ({ can: (p: string) => p !== 'leave.manage', canAny: () => true, profile: { user: { id: 'u1' }, permissions: [] } }),
  ME_KEY: ['me'],
}));

const types = [
  { id: 't1', code: 'ANNUAL', name: 'Annual', isPaid: true, annualDays: '14.00', accrualMethod: 'upfront', carryForwardMax: '0.00', allowHalfDay: true, maxConsecutiveDays: null, requiresApproval: true, isActive: true, version: 1 },
  { id: 't2', code: 'NOHALF', name: 'No half days', isPaid: true, annualDays: '7.00', accrualMethod: 'upfront', carryForwardMax: '0.00', allowHalfDay: false, maxConsecutiveDays: null, requiresApproval: true, isActive: true, version: 1 },
];
const routes = {
  'GET /api/v1/leave-types': () => envelope(types),
  'GET /api/v1/holidays': () => envelope([{ id: 'h1', date: '2030-01-16', name: 'Test holiday', kind: 'public' }]),
  'GET /api/v1/settings': () => envelope([{ key: 'leave.weekendDays', value: ['saturday', 'sunday'], default: ['saturday', 'sunday'], customized: false, description: '' }]),
};

describe('previewWorkingDays', () => {
  const weekend = ['saturday', 'sunday'];
  it('does not count weekends or holidays', () => {
    // Mon 2030-01-14 .. Sun 2030-01-20, holiday on Wednesday the 16th
    const r = previewWorkingDays('2030-01-14', '2030-01-20', weekend, ['2030-01-16']);
    expect(r.days).toBe(4);
    expect(r.calendarDays).toBe(7);
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(['holiday', 'weekend', 'weekend']);
  });
  it('a half day costs 0.5 and needs a single date', () => {
    expect(previewWorkingDays('2030-01-14', '2030-01-14', weekend, [], 'morning').days).toBe(0.5);
    expect(previewWorkingDays('2030-01-14', '2030-01-15', weekend, [], 'morning').error).toMatch(/single day/);
  });
  it('refuses ranges with no working days, reversed ranges and year spans', () => {
    expect(previewWorkingDays('2030-01-19', '2030-01-20', weekend, []).error).toMatch(/no working days/);
    expect(previewWorkingDays('2030-01-20', '2030-01-19', weekend, []).error).toMatch(/before the start/);
    expect(previewWorkingDays('2030-12-30', '2031-01-02', weekend, []).error).toMatch(/two calendar years/);
  });
  it('respects a different weekend configuration', () => {
    expect(previewWorkingDays('2030-01-18', '2030-01-20', ['friday', 'saturday'], []).days).toBe(1);
  });
  it('monthRange handles month lengths', () => {
    expect(monthRange(2028, 2)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange(2030, 12).to).toBe('2030-12-31');
  });
});

describe('ApplyForm', () => {
  it('shows a live working-day estimate that follows the dates', async () => {
    vi.stubGlobal('fetch', routeFetch(routes).fn);
    renderWithProviders(<ApplyForm />);
    const from = screen.getByLabelText(/From/);
    const to = screen.getByLabelText(/To/);
    await userEvent.clear(from);
    await userEvent.type(from, '2030-01-14');
    await userEvent.clear(to);
    await userEvent.type(to, '2030-01-18');
    // Mon-Fri with a Wednesday holiday: 4 working days
    await waitFor(() => expect(screen.getByTestId('leave-preview')).toHaveTextContent('4 working days'));
    expect(screen.getByTestId('leave-preview')).toHaveTextContent('1 holiday');
  });

  it('requires a leave type and does not submit without one', async () => {
    const { fn, calls } = routeFetch(routes);
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<ApplyForm />);
    await userEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByText('Choose a leave type')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('submits the request and confirms with the request number', async () => {
    const onApplied = vi.fn();
    const { fn, calls } = routeFetch({ ...routes, 'POST /api/v1/leave/requests': () => envelope({ id: 'r1', requestNo: 'LV-00007' }, { status: 201 }) });
    vi.stubGlobal('fetch', fn);
    renderWithProviders(<ApplyForm onApplied={onApplied} />);
    await screen.findByRole('option', { name: 'Annual' });
    await userEvent.selectOptions(screen.getByLabelText(/Leave type/), 't1');
    const from = screen.getByLabelText(/From/);
    const to = screen.getByLabelText(/To/);
    await userEvent.clear(from);
    await userEvent.type(from, '2030-02-04');
    await userEvent.clear(to);
    await userEvent.type(to, '2030-02-05');
    await userEvent.type(screen.getByLabelText(/Reason/), 'Family event');
    await userEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    expect(await screen.findByText(/LV-00007 submitted/)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST')!;
    expect(JSON.parse(String(post.init.body))).toEqual({ leaveTypeId: 't1', startDate: '2030-02-04', endDate: '2030-02-05', reason: 'Family event' });
  });

  it('surfaces a business-rule error from the server', async () => {
    vi.stubGlobal('fetch', routeFetch({ ...routes, 'POST /api/v1/leave/requests': () => errorEnvelope(422, 'INSUFFICIENT_BALANCE', 'Not enough leave balance: 1 day(s) available') }).fn);
    renderWithProviders(<ApplyForm />);
    await screen.findByRole('option', { name: 'Annual' });
    await userEvent.selectOptions(screen.getByLabelText(/Leave type/), 't1');
    await userEvent.click(screen.getByRole('button', { name: 'Submit request' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough leave balance');
  });

  it('offers half days only for types that allow them', async () => {
    vi.stubGlobal('fetch', routeFetch(routes).fn);
    renderWithProviders(<ApplyForm />);
    await screen.findByRole('option', { name: 'Annual' });
    await userEvent.selectOptions(screen.getByLabelText(/Leave type/), 't2');
    expect(screen.queryByRole('option', { name: 'Morning' })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/Leave type/), 't1');
    expect(screen.getByRole('option', { name: 'Morning' })).toBeInTheDocument();
  });
});
