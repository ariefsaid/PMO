import React from 'react';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

const h = vi.hoisted(() => ({ reset: vi.fn(), mutate: vi.fn(), proofUrl: vi.fn(), unproven: false, diff: '500.00', searchScope: vi.fn(), searchPages: {} as Record<string, Array<{ id: string; code: string; name: string }>> }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useRentalCheck: () => ({
  data: { rental_amount: '30000.00', deduction: '3000.00', expected_amount: '27000.00', difference: h.diff, currency: 'IDR', unproven_days: h.unproven ? ['2026-09-22'] : [], included_unproven_reason: null,
    days: [{ date: '2026-09-21', status: 'broken', proven: true, deducted: true, proofs: [{ id: 'p1', file_name: 'ticket.pdf', file_path: 'org/a/p/ticket.pdf' }] }] },
  mutateAsync: h.mutate, reset: h.reset, isPending: false,
}) }));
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
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import RentalInvoiceCheck from './RentalInvoiceCheck';

beforeEach(() => {
  vi.clearAllMocks(); h.unproven = false; h.diff = '500.00'; h.proofUrl.mockResolvedValue('https://example.test/proof'); h.mutate.mockResolvedValue(undefined);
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
    await user.click(await picker.findByRole('option', { name: /EQU-FAR · Far machine/ }));

    expect(machine).toHaveTextContent('EQU-FAR · Far machine');
    h.reset.mockClear();
    view.rerender(<RentalInvoiceCheck {...props} assets={[later]} />);
    view.rerender(<RentalInvoiceCheck {...props} assets={[]} />);
    expect(machine).toHaveTextContent('EQU-FAR · Far machine');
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
    await pickMachine(/EQU-1 · Machine/);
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
    await userEvent.click(await screen.findByRole('option', { name: /EQU-FAR · Far machine/ }));
    expect(screen.getByRole('combobox', { name: 'Rented machine' })).toHaveTextContent('EQU-FAR · Far machine');
    h.reset.mockClear();
    // The loaded pages change (the parent re-reads its register) — the chosen machine is not on either of them.
    view.rerender(<RentalInvoiceCheck assets={[{ id: 'b', code: 'EQU-2', name: 'Other' }]} today="2026-09-30" monthFrom="2026-09-01" statusLabel={() => 'Broken'} />);
    expect(h.reset).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Rented machine' })).toHaveTextContent('EQU-FAR · Far machine');
    expect(screen.getByRole('button', { name: 'Check invoice' })).toBeEnabled();
  });


  describe('#2618 invoice amount is read in the viewer\'s number convention', () => {
    const run = async (typed: string) => {
      renderCheck();
      await pickMachine(/EQU-1 · Machine/);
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
