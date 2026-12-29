import React from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

const h = vi.hoisted(() => ({ reset: vi.fn(), mutate: vi.fn(), proofUrl: vi.fn(), unproven: false, diff: '500.00', searchScope: vi.fn(), searchPages: {} as Record<string, Array<{ id: string; code: string; name: string }>>,
  userId: 'u1', metrics: vi.fn(), metricsState: { data: undefined as unknown, isError: false, isFetching: false }, refetchMetrics: vi.fn() }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useRentalCheck: () => ({
  data: { rental_amount: '30000.00', deduction: '3000.00', expected_amount: '27000.00', difference: h.diff, currency: 'IDR', unproven_days: h.unproven ? ['2026-09-22'] : [], included_unproven_reason: null,
    days: [{ date: '2026-09-21', status: 'broken', proven: true, deducted: true, proofs: [{ id: 'p1', file_name: 'ticket.pdf', file_path: 'org/a/p/ticket.pdf' }] }] },
  mutateAsync: h.mutate, reset: h.reset, isPending: false,
}), useEquipmentMetrics: (...args: unknown[]) => { h.metrics(...args); return { ...h.metricsState, refetch: h.refetchMetrics }; } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { equipmentAvailability: { proofUrl: h.proofUrl } } }));
vi.mock('@/src/hooks/useEquipmentAssetSearch', async () => {
  const React = await import('react');
  return {
    useEquipmentAssetSearch: (scope: { rentedOnly?: boolean }) => {
      h.searchScope(scope);
      const [query, setQuery] = React.useState('');
      return {
        rows: h.searchPages[query] ?? h.searchPages[''] ?? [], status: 'ready',
        onQueryChange: (q: string) => setQuery(q), onOpenChange: () => undefined,
        onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined,
      };
    },
  };
});
vi.mock('@/src/hooks/useEquipmentAssetIdentities', () => ({
  useEquipmentAssetIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'org1' } }) }));
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
vi.mock('./HourlyRentalCheck', () => ({ default: ({ from, to, onChecked }: { from: string; to: string; onChecked: () => void }) => <button type="button" onClick={onChecked}>{`hourly ${from} ${to}`}</button> }));
import RentalInvoiceCheck from './RentalInvoiceCheck';

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); h.userId = 'u1'; h.metricsState = { data: [], isError: false, isFetching: false }; h.unproven = false; h.diff = '500.00'; h.proofUrl.mockResolvedValue('https://example.test/proof'); h.mutate.mockResolvedValue(undefined);
  h.searchPages = { '': [{ id: 'a', code: 'EQU-1', name: 'Machine' }] };
});
const renderCheck = () => render(<RentalInvoiceCheck assets={[{ id: 'a', code: 'EQU-1', name: 'Machine' }]} today="2026-09-30" monthFrom="2026-09-01" statusLabel={() => 'Broken'} />);
const pickMachine = async (option: RegExp | string) => {
  await userEvent.click(screen.getByRole('combobox', { name: 'Rented machine' }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('rental invoice check', () => {
  it('shows read-only currency amounts in whole units', () => {
    h.diff = '500.33';
    renderCheck();
    expect(screen.getByText('Over-billed by IDR 500')).toBeInTheDocument();
  });
  it('AC-EQM-008 says under-billed in words when the invoice is below the expected amount', () => {
    h.diff = '-1250.00';
    renderCheck();
    expect(screen.getByText('Under-billed by IDR 1,250')).toBeInTheDocument();
    expect(screen.queryByText(/Invoice minus expected/)).not.toBeInTheDocument();
  });
  it('AC-EQM-008 says the invoice matches when the difference is zero', () => {
    h.diff = '0.00';
    renderCheck();
    expect(screen.getByText('The invoice matches the expected amount')).toBeInTheDocument();
  });
  it('AC-EQM-005 a reader who may not include unproven days is told who can, and gets no reason box', () => {
    h.unproven = true;
    render(<RentalInvoiceCheck assets={[{ id: 'a', code: 'EQU-1', name: 'Machine' }]} today="2026-09-30" monthFrom="2026-09-01" statusLabel={() => 'Broken'} canIncludeUnproven={false} />);
    expect(screen.getByText(/Only an Admin or Finance user can include them/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Reason to include unproven days')).not.toBeInTheDocument();
  });
  it('finds and checks a later rented machine when the loaded asset pages contain no rentals', async () => {
    const later = { id: 'a-far', code: 'EQU-FAR', name: 'Far machine' };
    h.searchPages = { '': [], far: [later] };
    const user = userEvent.setup();
    const props = { today: '2026-09-30', monthFrom: '2026-09-01', statusLabel: () => 'Broken' };
    const view = render(<RentalInvoiceCheck {...props} assets={[]} />);

    const machine = screen.getByRole('combobox', { name: 'Rented machine' });
    const checkInvoice = screen.getByRole('button', { name: 'Check invoice' });
    const invoiceAmount = screen.getByLabelText('Vendor invoice amount');
    expect(screen.getByText('0 machines on the loaded pages. The search lists every rented machine.')).toBeInTheDocument();
    expect(checkInvoice).toBeDisabled();
    expect(h.searchScope).toHaveBeenCalledWith(expect.objectContaining({ rentedOnly: true }));
    await user.type(invoiceAmount, '42');
    await user.click(machine);
    const picker = within(await screen.findByRole('dialog', { name: 'Rented machine' }));
    await user.type(picker.getByRole('combobox', { name: /^search /i }), 'far');
    await user.click(await picker.findByRole('option', { name: /Far machine · EQU-FAR/ }));

    expect(machine).toHaveTextContent('Far machine · EQU-FAR');
    h.reset.mockClear();
    view.rerender(<RentalInvoiceCheck {...props} assets={[later]} />);
    view.rerender(<RentalInvoiceCheck {...props} assets={[]} />);
    expect(machine).toHaveTextContent('Far machine · EQU-FAR');
    expect(invoiceAmount).toHaveValue('42');
    expect(h.reset).not.toHaveBeenCalled();
    await user.click(checkInvoice);
    expect(h.mutate).toHaveBeenCalledWith({ assetId: later.id, from: '2026-09-01', to: '2026-09-30', invoice: '42', reason: undefined });
  });
  it('AC-EAV-014 displays the actual RPC amounts and lets Finance open the supporting proof', async () => {
    renderCheck();
    expect(screen.getByText('IDR 30,000')).toBeInTheDocument();
    expect(screen.getByText('IDR 3,000')).toBeInTheDocument();
    expect(screen.getByText('IDR 27,000')).toBeInTheDocument();
    expect(screen.getByText('Over-billed by IDR 500')).toBeInTheDocument(); // invoice minus expected, said in words
    expect(screen.getByText(/counted as rented/)).toBeInTheDocument();
    expect(screen.getByText(/21 Sep 2026/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open ticket.pdf' }));
    expect(await screen.findByRole('link', { name: 'ticket.pdf' })).toHaveAttribute('href', 'https://example.test/proof');
    expect(h.proofUrl).toHaveBeenCalledWith('org/a/p/ticket.pdf');
  });
  it('clears the old comparison when a user changes its inputs', async () => {
    renderCheck();
    await userEvent.type(screen.getByLabelText('Vendor invoice amount'), '42');
    expect(h.reset).toHaveBeenCalled();
  });
  it('requires a reason before including unproven downtime', async () => {
    h.unproven = true; renderCheck();
    await pickMachine(/Machine · EQU-1/);
    const include = screen.getByRole('button', { name: 'Include unproven days' });
    expect(include).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Reason to include unproven days'), 'Vendor confirmed');
    await userEvent.click(include);
    expect(h.mutate).toHaveBeenCalledWith({ assetId: 'a', from: '2026-09-01', to: '2026-09-30', invoice: '', reason: 'Vendor confirmed' });
  });
  it('reports failure to open a proof', async () => {
    h.proofUrl.mockRejectedValueOnce(new Error('Proof unavailable'));
    renderCheck();
    await userEvent.click(screen.getByRole('button', { name: 'Open ticket.pdf' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('ux3551 a rented machine past the loaded pages stays chosen, named and keeps its check state', async () => {
    h.searchPages = { '': [{ id: 'a', code: 'EQU-1', name: 'Machine' }], far: [{ id: 'a-far', code: 'EQU-FAR', name: 'Far machine' }] };
    const view = renderCheck();
    await userEvent.click(screen.getByRole('combobox', { name: 'Rented machine' }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^search /i }), 'far');
    await userEvent.click(await screen.findByRole('option', { name: /Far machine · EQU-FAR/ }));
    expect(screen.getByRole('combobox', { name: 'Rented machine' })).toHaveTextContent('Far machine · EQU-FAR');
    h.reset.mockClear();
    // The loaded pages change (the parent re-reads its register) — the chosen machine is not on either of them.
    view.rerender(<RentalInvoiceCheck assets={[{ id: 'b', code: 'EQU-2', name: 'Other' }]} today="2026-09-30" monthFrom="2026-09-01" statusLabel={() => 'Broken'} />);
    expect(h.reset).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Rented machine' })).toHaveTextContent('Far machine · EQU-FAR');
    expect(screen.getByRole('button', { name: 'Check invoice' })).toBeEnabled();
  });


  describe('#2618 invoice amount is read in the viewer\'s number convention', () => {
    const run = async (typed: string) => {
      renderCheck();
      await pickMachine(/Machine · EQU-1/);
      await userEvent.type(screen.getByLabelText('Vendor invoice amount'), typed);
      await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    };
    afterEach(() => resetActiveLocale());
    it('Bahasa: 15.000 is sent as 15000', async () => {
      setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
      await run('15.000');
      expect(h.mutate).toHaveBeenCalledWith(expect.objectContaining({ invoice: '15000' }));
    });
    it('Bahasa: 1.500.000,50 is sent as 1500000.5', async () => {
      setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
      await run('1.500.000,50');
      expect(h.mutate).toHaveBeenCalledWith(expect.objectContaining({ invoice: '1500000.5' }));
    });
    it('English: 12,500.75 is sent as 12500.75', async () => {
      setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
      await run('12,500.75');
      expect(h.mutate).toHaveBeenCalledWith(expect.objectContaining({ invoice: '12500.75' }));
    });
    it('a malformed amount is refused with a message, nothing is sent', async () => {
      setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
      await run('1.234');
      expect(await screen.findByRole('alert')).toHaveTextContent('at most 2 decimals');
      expect(h.mutate).not.toHaveBeenCalled();
    });
  });
});

it('ux3551 says how many machines are loaded and that the search reaches past them', () => { renderCheck(); expect(screen.getByText(/1 machines on the loaded pages/)).toBeInTheDocument(); expect(screen.getByText(/search lists every rented machine/)).toBeInTheDocument(); });

describe('E13 CF-EQ-3 job events', () => {
  beforeEach(() => resetJobTap());

  it('starts once at the first machine pick, and finishes when the check resolves', async () => {
    renderCheck();
    expect(jobTap()).toEqual([]);
    await pickMachine(/EQU-1/);
    expect(jobTap()).toEqual(['started:CF-EQ-3']);
    await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    await vi.waitFor(() => expect(h.mutate).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(jobTap()).toEqual(['started:CF-EQ-3', 'done:CF-EQ-3']));
  });

  it('sends no done when the check rejects', async () => {
    h.mutate.mockRejectedValueOnce(new Error('refused'));
    renderCheck();
    await pickMachine(/EQU-1/);
    await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    await vi.waitFor(() => expect(h.mutate).toHaveBeenCalledTimes(1));
    expect(jobTap()).toEqual(['started:CF-EQ-3']);
  });
});

describe('#3862 the check opens on the whole month', () => {
  const at = (today: string, monthFrom: string) => render(<RentalInvoiceCheck assets={[]} today={today} monthFrom={monthFrom} statusLabel={() => 'Broken'} />);
  const from = () => screen.getByLabelText('Invoice period from');
  const to = () => screen.getByLabelText('Invoice period to');
  const type = async (field: HTMLElement, text: string) => { await userEvent.clear(field); await userEvent.type(field, `${text}{Enter}`); };

  it.each([['2026-12-18', '2026-12-01', '31 Dec 2026'], ['2026-02-10', '2026-02-01', '28 Feb 2026'], ['2028-02-10', '2028-02-01', '29 Feb 2028']])(
    'on %s the period ends on the last day of the month', (today, monthFrom, end) => {
      at(today, monthFrom);
      expect(to()).toHaveValue(end);
    });

  it('the month switcher sets the first and the last day, across a year', async () => {
    at('2026-12-18', '2026-12-01');
    const month = screen.getByRole('group', { name: 'Invoice month' });
    expect(month).toHaveTextContent('Dec 2026');
    await userEvent.click(within(month).getByRole('button', { name: 'Next month' }));
    expect(month).toHaveTextContent('Jan 2027');
    expect(from()).toHaveValue('1 Jan 2027');
    expect(to()).toHaveValue('31 Jan 2027');
    await userEvent.click(within(month).getByRole('button', { name: 'Previous month' }));
    await userEvent.click(within(month).getByRole('button', { name: 'Previous month' }));
    expect(from()).toHaveValue('1 Nov 2026');
    expect(to()).toHaveValue('30 Nov 2026');
    expect(h.reset).toHaveBeenCalled(); // an old result never stands beside a new period
  });

  it('a typed end date is kept until the month changes', async () => {
    at('2026-12-18', '2026-12-01');
    await type(to(), '20 Dec 2026');
    await type(from(), '5 Dec 2026');
    expect(to()).toHaveValue('20 Dec 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(to()).toHaveValue('30 Nov 2026');
  });

  it('a typed start date moves the default end to the end of its month', async () => {
    at('2026-12-18', '2026-12-01');
    await type(from(), '3 Feb 2026');
    expect(to()).toHaveValue('28 Feb 2026');
    expect(screen.getByRole('group', { name: 'Invoice month' })).toHaveTextContent('Feb 2026');
  });

  it('a full-month bill checked mid-month sends the same arguments as the typed full month and shows the same amounts', async () => {
    h.diff = '0.00';
    at('2026-09-18', '2026-09-01');
    await pickMachine(/Machine · EQU-1/);
    await userEvent.type(screen.getByLabelText('Vendor invoice amount'), '27000');
    await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    expect(h.mutate).toHaveBeenCalledTimes(1);
    expect(h.mutate).toHaveBeenCalledWith({ assetId: 'a', from: '2026-09-01', to: '2026-09-30', invoice: '27000', reason: undefined });
    for (const amount of ['IDR 30,000', 'IDR 3,000', 'IDR 27,000']) expect(screen.getByText(amount)).toBeInTheDocument();
    expect(screen.getByText('The invoice matches the expected amount')).toBeInTheDocument();
  });

  it('the hourly check gets the whole month too, and no list of days without a status', async () => {
    h.metricsState.data = [{ asset_id: 'a', bucket_start: '2026-12-05', unrecorded_days: 1 }];
    at('2026-12-18', '2026-12-01');
    await userEvent.click(screen.getByLabelText('Hourly rental'));
    expect(screen.getByRole('button', { name: 'hourly 2026-12-01 2026-12-31' })).toBeInTheDocument();
    expect(screen.queryByText(/with no status, counted as/)).not.toBeInTheDocument();
  });
});

describe('#3862 the days without a status', () => {
  const day = (date: string, unrecorded: number) => ({ asset_id: 'a', bucket_start: date, unrecorded_days: unrecorded });
  const open = async (props: { from?: string; onOpenStatus?: (id: string) => void } = {}) => {
    render(<RentalInvoiceCheck assets={[]} today="2026-09-30" monthFrom={props.from ?? '2026-09-01'} statusLabel={() => 'Broken'} onOpenStatus={props.onOpenStatus} />);
    await pickMachine(/Machine · EQU-1/);
  };

  it('lists only the days with no status, and opens the status view for the machine', async () => {
    h.metricsState.data = [day('2026-09-04', 0), day('2026-09-05', 1), day('2026-09-06', 1), day('2026-09-07', 0)];
    const onOpenStatus = vi.fn();
    await open({ onOpenStatus });
    expect(h.metrics).toHaveBeenLastCalledWith(['a'], '2026-09-01', '2026-09-30', 'day', true);
    const list = screen.getByRole('list', { name: '2 days with no status, counted as rented days' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringMatching(/^Sat 5 Sep/), expect.stringMatching(/^Sun 6 Sep/)]);
    expect(screen.getByText(/Days with no status recorded are counted as rented/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Record status for this machine' }));
    expect(onOpenStatus).toHaveBeenCalledWith('a');
  });

  it('leaves out the days still to come: nobody can record them yet', async () => {
    h.metricsState.data = [day('2026-09-29', 1), day('2026-09-30', 1), day('2026-10-01', 1), day('2026-10-02', 1)];
    await open();
    expect(within(screen.getByRole('list', { name: /2 days with no status/ })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows nothing when every day has a status', async () => {
    h.metricsState.data = [day('2026-09-04', 0)];
    await open();
    expect(screen.queryByText(/with no status, counted as/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record status for this machine' })).not.toBeInTheDocument();
  });

  it('asks for 93 days, and says why there is no list above that', async () => {
    h.metricsState.data = [day('2026-07-05', 1)];
    await open({ from: '2026-07-01' });
    const to = screen.getByLabelText('Invoice period to');
    await userEvent.clear(to); await userEvent.type(to, '1 Oct 2026{Enter}'); // 1 Jul to 1 Oct = 93 days
    expect(h.metrics).toHaveBeenLastCalledWith(['a'], '2026-07-01', '2026-10-01', 'day', true);
    expect(screen.getByRole('list', { name: /1 day with no status/ })).toBeInTheDocument();
    await userEvent.clear(to); await userEvent.type(to, '2 Oct 2026{Enter}');
    expect(h.metrics.mock.lastCall?.[4]).toBe(false);
    expect(screen.queryByText(/with no status, counted as/)).not.toBeInTheDocument();
    expect(screen.getByText('The list of days without a status is shown for periods up to 93 days')).toBeInTheDocument();
  });

  it('keeps the result and offers Retry when the list cannot load', async () => {
    h.metricsState = { data: undefined, isError: true, isFetching: false };
    await open();
    expect(screen.getByText('Over-billed by IDR 500')).toBeInTheDocument();
    expect(screen.getByText('IDR 27,000')).toBeInTheDocument();
    expect(screen.getByText('The days without a status could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(h.refetchMetrics).toHaveBeenCalled();
  });
});

describe("#3862 last month's machines", () => {
  const at = (today: string) => render(<RentalInvoiceCheck assets={[]} today={today} monthFrom={`${today.slice(0, 7)}-01`} statusLabel={() => 'Broken'} />);
  const checked = async (today: string) => {
    const view = at(today);
    await pickMachine(/Machine · EQU-1/);
    await userEvent.type(screen.getByLabelText('Vendor invoice amount'), '43210');
    await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    await vi.waitFor(() => expect(h.mutate).toHaveBeenCalled());
    view.unmount();
  };
  const chips = () => screen.queryByRole('group', { name: 'You checked these last month' });

  it('a machine checked last month is a chip this month, and a tap picks it', async () => {
    await checked('2026-11-18');
    at('2026-12-18');
    await userEvent.click(within(chips()!).getByRole('button', { name: 'EQU-1 Machine' }));
    expect(screen.getByRole('combobox', { name: 'Rented machine' })).toHaveTextContent('Machine · EQU-1');
    expect(screen.getByLabelText('Vendor invoice amount')).toHaveValue('');
    h.mutate.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Check invoice' }));
    expect(h.mutate).toHaveBeenCalledWith({ assetId: 'a', from: '2026-12-01', to: '2026-12-31', invoice: '', reason: undefined });
  });

  it('never stores the amount', async () => {
    await checked('2026-11-18');
    expect(localStorage).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(localStorage.key(0)!)!)).toEqual({ '2026-11': [{ id: 'a', code: 'EQU-1', name: 'Machine' }] });
  });

  it('shows no chips in the same month, two months later, or to another person in the same browser', async () => {
    await checked('2026-11-18');
    for (const today of ['2026-11-19', '2027-01-04']) { const view = at(today); expect(chips()).toBeNull(); view.unmount(); }
    h.userId = 'u2';
    at('2026-12-18');
    expect(chips()).toBeNull();
  });

  it('a refused check is not remembered; an hourly check is', async () => {
    h.mutate.mockRejectedValueOnce(new Error('refused'));
    await checked('2026-11-18');
    expect(localStorage).toHaveLength(0);
    const view = at('2026-11-18');
    await pickMachine(/Machine · EQU-1/);
    await userEvent.click(screen.getByLabelText('Hourly rental'));
    await userEvent.click(screen.getByRole('button', { name: /^hourly / }));
    view.unmount();
    at('2026-12-18');
    expect(chips()).not.toBeNull();
  });

  it('unreadable stored text shows no chips and does not break the form', async () => {
    await checked('2026-11-18');
    localStorage.setItem(localStorage.key(0)!, '{"2026-11":"x"');
    at('2026-12-18');
    expect(chips()).toBeNull();
    expect(screen.getByRole('button', { name: 'Check invoice' })).toBeInTheDocument();
  });
});
