import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { homeNeedsSnapshot } from '@/src/test/homeNeedsSnapshot';

const h = vi.hoisted(() => ({
  facts: vi.fn(), home: vi.fn(), dashboard: vi.fn(), pack: vi.fn(),
  createInvoice: vi.fn(), createPayment: vi.fn(), setEfaktur: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-05', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: () => 'pmo' }));
vi.mock('@/src/lib/db/homeNeeds', () => ({ readHomeNeeds: h.home }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  dashboard: { executive: h.dashboard },
  reports: { managementPack: h.pack },
  revenue: { listOverdueInvoiceFacts: h.facts, createInvoice: h.createInvoice, createPayment: h.createPayment, setEfaktur: h.setEfaktur },
} }));

import { useDashboard } from './useDashboard';
import { useHomeNeedsSnapshot } from './useHomeNeedsSnapshot';
import { useManagementPack } from './useManagementPack';
import { useOverdueInvoiceCount } from './useOverdueInvoiceCount';
import { useRevenueMutations } from './useRevenue';

const overdue = (count: number) => Array.from({ length: count }, (_, i) => ({ id: String(i), status: 'Unpaid', invoice_date: '2026-01-01', erp_due_date: '2026-11-01', received_date: null, erp_outstanding_amount: 10, retention_held: 0, erp_payment_terms_days: 30, currency: 'USD' }));
const serverHas = (count: number) => {
  h.facts.mockResolvedValue(overdue(count));
  h.home.mockResolvedValue(homeNeedsSnapshot({ salesInvoices: overdue(count) }));
};
const reads = () => [h.facts, h.home, h.dashboard, h.pack].map((read) => read.mock.calls.length);

/** The menu's overdue number beside the reads that Home takes its invoice figures from. */
async function mountMenuAndHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => {
    const menu = useOverdueInvoiceCount();
    const home = useHomeNeedsSnapshot('Finance').read<unknown[]>('salesInvoices');
    useDashboard();
    useManagementPack({ from: '2026-01-01', to: '2026-11-01' });
    return { menu: menu.data, home: home.data?.length, save: useRevenueMutations() };
  }, { wrapper });
  await waitFor(() => expect(result.current).toMatchObject({ menu: 1, home: 1 }));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(reads()).toEqual([1, 1, 1, 1]);
  return { result, client };
}

describe('a saved invoice or payment refreshes the menu and Home together (#2981)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    serverHas(1);
    h.dashboard.mockResolvedValue({});
    h.pack.mockRejectedValue(new Error('not needed here'));
  });

  it('reads both again, once each, after an invoice is saved', async () => {
    const { result } = await mountMenuAndHome();
    h.createInvoice.mockResolvedValue({ id: 'si-1' });
    serverHas(2);
    await act(async () => { await result.current.save.create.mutateAsync({ customerId: 'c-1', items: [{ item_code: 'SVC', qty: 1, rate: 10 }] }); });
    await waitFor(() => expect(result.current).toMatchObject({ menu: 2, home: 2 }));
    expect(reads()).toEqual([2, 2, 2, 2]);
  });

  it('reads both again, once each, after a payment is saved', async () => {
    const { result } = await mountMenuAndHome();
    h.createPayment.mockResolvedValue({ id: 'ip-1' });
    serverHas(0);
    await act(async () => { await result.current.save.createPayment.mutateAsync({ customerId: 'c-1', salesInvoiceId: '0', paidAmount: 10, receivedAmount: 10, date: '2026-11-05' }); });
    await waitFor(() => expect(result.current).toMatchObject({ menu: 0, home: 0 }));
    expect(reads()).toEqual([2, 2, 2, 2]);
  });

  it('reads nothing again when the invoice is not saved', async () => {
    const { result, client } = await mountMenuAndHome();
    h.createInvoice.mockRejectedValue(new Error('refused'));
    await act(async () => { await expect(result.current.save.create.mutateAsync({ customerId: 'c-1', items: [] })).rejects.toThrow('refused'); });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(reads()).toEqual([1, 1, 1, 1]);
  });

  it('does not read Home again when an e-Faktur number is refused', async () => {
    const { result, client } = await mountMenuAndHome();
    h.setEfaktur.mockRejectedValue({ code: '23514', details: 'efaktur-cancelled' });
    await act(async () => { await result.current.save.setEfaktur.mutateAsync({ siId: '0', efakturNumber: '1', efakturDate: null }).catch(() => undefined); });
    await waitFor(() => expect(h.facts).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(reads()).toEqual([2, 1, 1, 1]);
  });
});
