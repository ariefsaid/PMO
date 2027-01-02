import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MonthlyCostRow } from '@/src/lib/dailyProfit/contract';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';

/** REQ-05, REQ-06: the monthly cost of a machine. An owned machine has its own; a rented machine reads its rental terms. */
const h = vi.hoisted(() => ({
  q: {} as Record<string, unknown>, terms: {} as Record<string, unknown>, save: vi.fn(), end: vi.fn(), role: 'Admin', viewAs: null as string | null, jobRole: null as string | null,
  weekdays: [1, 2, 3, 4, 5, 6] as number[] | null, off: [] as Array<{ date: string }>, costReads: 0,
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useAssetMonthlyCosts: () => { h.costReads += 1; return h.q; },
  useSaveAssetMonthlyCost: () => ({ mutateAsync: h.save, isPending: false }),
  useEndAssetMonthlyCost: () => ({ mutateAsync: h.end, isPending: false }),
}));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useRentalTermHistory: () => h.terms }));
vi.mock('@/src/hooks/useWorkOrderRevenuePlan', () => ({ useRevenuePlanSettings: () => ({ data: h.weekdays ? { enabled: false, workingWeekdays: h.weekdays } : undefined }) }));
vi.mock('@/src/hooks/useWorkOrderDailyTarget', () => ({ useNonWorkingDates: () => ({ data: h.off }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-10-14' }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.viewAs ?? h.role }) }));
vi.mock('@/src/auth/AuthContext', async () => {
  const { createContext } = await import('react');
  return { AuthContext: createContext({ get currentUser() { return { id: 'me', org_id: 'o1', built_in_role: h.jobRole }; } }) };
});

import { MonthlyCostSection } from './MonthlyCostSection';

const cost = (over: Partial<MonthlyCostRow>): MonthlyCostRow => ({ id: 'c1', startsOn: '2026-07-01', endsOn: null, amount: 23_760_000, currency: 'IDR', ...over });
const ready = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
const owned = { id: 'a1', name: 'Excavator EX-03', code: 'EX-03', ownership: 'owned' };
const draw = (asset: typeof owned = owned) => render(<ToastProvider><MonthlyCostSection asset={asset} /></ToastProvider>);
const section = () => screen.getByRole('region', { name: 'Monthly cost' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-14T05:00:00Z'));
  Object.assign(h, { role: 'Admin', viewAs: null, jobRole: null, weekdays: [1, 2, 3, 4, 5, 6], off: [], costReads: 0 });
  h.save.mockReset().mockResolvedValue(undefined);
  h.end.mockReset().mockResolvedValue(undefined);
  h.q = ready([cost({}), cost({ id: 'c0', startsOn: '2026-01-01', endsOn: '2026-06-30', amount: 22_000_000 })]);
  h.terms = ready([]);
});
afterEach(() => vi.useRealTimers());

const openForm = async (amount: string, date: string) => {
  await userEvent.click(within(section()).getByRole('button', { name: 'New cost' }));
  const dialog = screen.getByRole('dialog', { name: 'New monthly cost' });
  await userEvent.type(within(dialog).getByLabelText(/Amount per month/), amount);
  await userEvent.type(within(dialog).getByLabelText(/Starts on/), date);
  await userEvent.tab();
  return dialog;
};

describe('monthly cost of an owned machine', () => {
  it('shows the amount, its start, what one working day carries and the history', () => {
    draw();
    expect(section()).toHaveTextContent(/IDR\s?23,760,000 per month|Rp\s?23,760,000 per month/);
    expect(section()).toHaveTextContent('Since 1 Jul');
    // October 2026 has 27 days from Monday to Saturday.
    expect(section()).toHaveTextContent(/Each working day in October 2026 carries 1\/27: .*880,000/);
    const earlier = within(section()).getByRole('row', { name: /22,000,000/ });
    expect(earlier).toHaveTextContent('30 Jun');
    expect(earlier).toHaveTextContent('Used for 6 months');
    expect(within(section()).getByRole('row', { name: /23,760,000/ })).toHaveTextContent('Used for 3 months');
  });
  it('a non-working date takes one day off the month', () => {
    h.off = [{ date: '2026-10-02' }, { date: '2026-10-04' }, { date: '2026-11-02' }]; // a Friday, a Sunday that is off already, and another month
    draw();
    expect(section()).toHaveTextContent('1/26');
  });
  it('names no day amount while the calendar is not known', () => {
    h.weekdays = null;
    draw();
    expect(section()).not.toHaveTextContent('1/');
  });
  it('saves a new cost at once as exact text, and says what a day of that month carries', async () => {
    draw();
    const dialog = await openForm('24500000.25', '1 Nov 2026');
    expect(dialog).toHaveTextContent('Each working day in November 2026 carries 1/25 of this amount');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    expect(h.save).toHaveBeenCalledWith({ assetId: 'a1', amount: '24500000.25', startsOn: '2026-11-01', currency: 'IDR' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
  it('a start that would overwrite the current cost is refused, and the first allowed date is one tap', async () => {
    draw();
    const dialog = await openForm('24000000', '1 Jul 2026');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The monthly cost started 1 Jul. Earliest 2 Jul.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    expect(h.save).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use 2 Jul' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ startsOn: '2026-07-02' }));
  });
  it('an amount of 0 is refused at the field', async () => {
    draw();
    const dialog = await openForm('0', '1 Nov 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    expect(dialog).toHaveTextContent('Enter an amount above 0 with at most 2 decimals');
    expect(h.save).not.toHaveBeenCalled();
  });
  it('a refused save keeps the window open and says why', async () => {
    h.save.mockRejectedValue(new AppError('DP_ROLE: you have no right to change this', '42501'));
    draw();
    const dialog = await openForm('24000000', '1 Nov 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    expect(await within(dialog).findByText(/Your role cannot do this/)).toBeInTheDocument();
  });
  it('a planned cost is named and stays out of the amount that is in force', () => {
    h.q = ready([cost({ id: 'c2', startsOn: '2026-11-01', amount: 25_000_000 }), cost({ endsOn: '2026-10-31' })]);
    draw();
    expect(section()).toHaveTextContent(/25,000,000 per month from 1 Nov/);
    expect(within(section()).getByRole('row', { name: /25,000,000/ })).toHaveTextContent('Not used yet');
  });
  it('a start before a planned cost names that cost', async () => {
    h.q = ready([cost({ id: 'c2', startsOn: '2026-11-01', amount: 25_000_000 }), cost({ endsOn: '2026-10-31' })]);
    draw();
    const dialog = await openForm('24000000', '20 Oct 2026');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A monthly cost is planned from 1 Nov. Earliest 2 Nov.');
  });
  it('focus goes to the new cost button after the first cost is saved', async () => {
    h.q = ready([]);
    h.save.mockImplementation(async () => { h.q = ready([cost({})]); });
    draw();
    const dialog = await openForm('24000000', '1 Jul 2026');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save cost' }));
    await waitFor(() => expect(within(section()).getByRole('button', { name: 'New cost' })).toHaveFocus());
  });
  it('without a cost it says what that means and offers the form', async () => {
    h.q = ready([]);
    draw();
    expect(within(section()).getByText('No monthly cost yet')).toBeInTheDocument();
    await userEvent.click(within(section()).getByRole('button', { name: 'New cost' }));
    expect(screen.getByRole('dialog', { name: 'New monthly cost' })).toBeInTheDocument();
  });
  it('ends the current cost from its row action and keeps focus in the section when the row is no longer current', async () => {
    h.end.mockImplementation(async () => { h.q = ready([cost({ endsOn: '2026-10-10' }), cost({ id: 'c0', startsOn: '2026-01-01', endsOn: '2026-06-30', amount: 22_000_000 })]); });
    draw();
    const currentRow = within(section()).getByRole('row', { name: /23,760,000/ });
    const earlierRow = within(section()).getByRole('row', { name: /22,000,000/ });
    expect(within(earlierRow).queryByRole('button', { name: 'End cost' })).toBeNull();
    await userEvent.click(within(currentRow).getByRole('button', { name: 'End cost' }));
    const dialog = screen.getByRole('dialog', { name: 'End monthly cost' });
    expect(within(dialog).getByRole('button', { name: 'End cost' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Last day/), '10 Oct 2026');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'End cost' }));
    expect(h.end).toHaveBeenCalledWith({ id: 'c1', endsOn: '2026-10-10' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(within(section()).getByRole('button', { name: 'New cost' })).toHaveFocus());
  });
  it('refuses an end date before the start of the cost or after the day before the next cost', async () => {
    h.q = ready([cost({ id: 'c2', startsOn: '2026-11-01', amount: 25_000_000 }), cost({ endsOn: '2026-10-31' })]);
    draw();
    const currentRow = within(section()).getByRole('row', { name: /23,760,000/ });
    await userEvent.click(within(currentRow).getByRole('button', { name: 'End cost' }));
    const dialog = screen.getByRole('dialog', { name: 'End monthly cost' });
    const field = within(dialog).getByLabelText(/Last day/);
    await userEvent.type(field, '30 Jun 2026');
    await userEvent.tab();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The last day cannot be before 1 Jul.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'End cost' }));
    expect(h.end).not.toHaveBeenCalled();
    await userEvent.clear(field);
    await userEvent.type(field, '1 Nov 2026');
    await userEvent.tab();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The next monthly cost starts 1 Nov. Latest 31 Oct.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'End cost' }));
    expect(h.end).not.toHaveBeenCalled();
    await userEvent.clear(field);
    await userEvent.type(field, '20 Oct 2026');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'End cost' }));
    expect(h.end).toHaveBeenCalledWith({ id: 'c1', endsOn: '2026-10-20' });
  });
  it('shows a refused end save in words and keeps the window open', async () => {
    h.end.mockRejectedValue(new AppError('DP_BAD_DATE: a cost ends on or after its start and before the next cost of the machine', '23514'));
    draw();
    await userEvent.click(within(within(section()).getByRole('row', { name: /23,760,000/ })).getByRole('button', { name: 'End cost' }));
    const dialog = screen.getByRole('dialog', { name: 'End monthly cost' });
    await userEvent.type(within(dialog).getByLabelText(/Last day/), '31 Oct 2026');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'End cost' }));
    expect(await within(dialog).findByText(/Enter a date between 2000 and 2100/)).toBeInTheDocument();
  });
  it('a reader cannot end a cost', () => {
    h.role = 'Executive'; draw();
    expect(screen.queryByRole('button', { name: 'End cost' })).toBeNull();
  });
});

describe('who sees and writes the monthly cost', () => {
  it.each([['Finance', null], ['Engineer', 'equipment_manager'], ['Engineer', 'equipment_officer'], ['Project Manager', null]])('%s with job role %s adds a cost', (role, job) => {
    Object.assign(h, { role, jobRole: job }); draw();
    expect(within(section()).getByRole('button', { name: 'New cost' })).toBeInTheDocument();
  });
  it('an Executive reads it and adds nothing', () => {
    h.role = 'Executive'; draw();
    expect(section()).toHaveTextContent('23,760,000');
    expect(screen.queryByRole('button', { name: 'New cost' })).toBeNull();
  });
  it('an Engineer sees no section and no read starts', () => {
    h.role = 'Engineer'; draw();
    expect(screen.queryByRole('region', { name: 'Monthly cost' })).toBeNull();
    expect(h.costReads).toBe(0);
  });
});

describe('a rented machine', () => {
  const rented = { ...owned, ownership: 'rented' };
  const term = (over: object) => ({ id: 't1', vendor_id: 'v1', rate: 31_500_000, basis: 'month', currency: 'IDR', rented_from: '2026-09-01', rented_to: null, ...over });
  it('reads the monthly cost from the rental terms in force, with a link to them, and reads no own cost', () => {
    h.terms = ready([term({ id: 't2', rented_from: '2026-11-01', rate: 1 }), term({}), term({ id: 't0', rented_from: '2026-01-01', rented_to: '2026-08-31', rate: 2 })]);
    draw(rented);
    expect(section()).toHaveTextContent('31,500,000 per month');
    expect(section()).toHaveTextContent('Since 1 Sep');
    expect(within(section()).getByRole('link', { name: 'Open rental terms' })).toHaveAttribute('href', '#rental-terms');
    expect(screen.queryByRole('button', { name: 'New cost' })).toBeNull();
    expect(h.costReads).toBe(0);
  });
  it('a machine rented by the day names the day rate', () => {
    h.terms = ready([term({ basis: 'day', rate: 1_500_000 })]);
    draw(rented);
    expect(section()).toHaveTextContent('1,500,000 per day');
  });
  it('says when no terms are in force', () => {
    draw(rented);
    expect(section()).toHaveTextContent('No rental terms are in force today.');
  });
  it('a reader who cannot open the rental terms gets no link to them', () => {
    h.role = 'Executive'; h.terms = ready([term({})]);
    draw(rented);
    expect(section()).toHaveTextContent('31,500,000 per month');
    expect(screen.queryByRole('link', { name: 'Open rental terms' })).toBeNull();
  });
});
