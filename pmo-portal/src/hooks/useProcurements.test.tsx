import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { ownershipState, ledgerSignal } = vi.hoisted(() => ({ ownershipState: { data: [] as { id: string; orgId: string; externalTier: string; domain: string }[] | undefined, isPending: false, isError: false }, ledgerSignal: vi.fn().mockResolvedValue(false) }));
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ownershipState }));
vi.mock('@/src/lib/db/procurements', () => ({ 
  listProcurements: vi.fn().mockResolvedValue([
    { id: 'pc1', title: 'Workstations & AV', project: null, vendor: null, requested_by: null },
  ]),
  listProcurementsByProject: vi.fn().mockResolvedValue([{ id: 'pc9', project_id: 'proj-1' }]),
  getProjectCommittedSpend: vi.fn().mockResolvedValue({ amount: 200000, otherCurrencies: [{ currency: 'EUR', amount: 900 }] }),
  getProjectReservedSpend: vi.fn().mockResolvedValue({ amount: 100, projectCurrency: 'USD', budgetCurrency: 'USD', otherCurrencies: [{ currency: 'EUR', amount: 20 }] }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Project Manager' }),
}));

// The procurement repository methods delegate to the mocked DAL, so every assertion below stays on the DAL calls.
vi.mock('@/src/lib/repositories', async () => {
  const dal = await import('@/src/lib/db/procurements');
  return {
    repositories: {
      revenue: { getOrgReadsErpLedger: () => ledgerSignal() },
      procurement: {
        list: (opts?: Parameters<typeof dal.listProcurements>[0]) => dal.listProcurements(opts),
        listByProject: dal.listProcurementsByProject,
        getProjectCommittedSpend: (id: string) => dal.getProjectCommittedSpend(id),
        getProjectReservedSpend: (id: string) => dal.getProjectReservedSpend(id),
      },
    },
  };
});

import { procurementsKey, useProcurements, useProjectProcurements, useProjectCommittedSpend, useProjectReservedSpend } from './useProcurements';
import { listProcurements, listProcurementsByProject, getProjectCommittedSpend, getProjectReservedSpend } from '@/src/lib/db/procurements';

const wrap = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useProcurements', () => {
  it('S14: isolates the home read from the full lists and shares it between observers', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => [useProcurements({ homeReadyToPay: true }), useProcurements({ homeReadyToPay: true })], { wrapper });
    await waitFor(() => expect(result.current.every((query) => query.isSuccess)).toBe(true));
    expect(listProcurements).toHaveBeenCalledExactlyOnceWith({ signal: expect.any(AbortSignal), homeReadyToPay: true });
    expect(client.getQueryData(['procurements', 'org-1', 'home-ready-to-pay'])).toBe(result.current[0].data);
    expect(client.getQueryData(['procurements', 'org-1', 'lean-list'])).toBeUndefined();
  });
  it('narrow reads have their own key under the procurements prefix', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => [useProcurements({ narrow: 'search' }), useProcurements({ narrow: 'link' }), useProcurements({ narrow: 'search', enabled: false })], { wrapper });
    await waitFor(() => expect(result.current[0].isSuccess && result.current[1].isSuccess).toBe(true));
    expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), narrow: 'search' });
    expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), narrow: 'link' });
    expect(client.getQueryData(['procurements', 'org-1', 'narrow', 'search'])).toBeDefined();
    expect(client.getQueryData(['procurements', 'org-1', 'narrow', 'link'])).toBeDefined();
  });
  it("keys by ['procurements', orgId] and returns rows (AC-501, FR-QRY-PROC-001)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProcurements(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].title).toBe('Workstations & AV');
    expect(listProcurements).toHaveBeenCalled();
    expect(client.getQueryData(procurementsKey('org-1'))).toBe(result.current.data);
  });

  it('keeps the shared list shape in its own cache entry and requests its batch detail inputs', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProcurements({ withRefs: true, withSharedDetails: true }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), withRefs: true, withSharedDetails: true });
    expect(client.getQueryData(procurementsKey('org-1', true, true))).toBe(result.current.data);
  });
});

describe('useProcurements lean', () => {
  it('PERF-DASH-1: the lean list has its own cache entry and asks the DAL for the lean select', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProcurements({ lean: true }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), lean: true });
    expect(client.getQueryData(['procurements', 'org-1', 'lean-list'])).toBe(result.current.data);
  });
});

describe('useProcurements requested-only (approvals queue)', () => {
  it('PERF-APPR-1: reads only Requested rows under its own key inside the list prefix, so an approve refetches the queue', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProcurements({ status: 'Requested' }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), status: 'Requested' });
    expect(client.getQueryData(['procurements', 'org-1', 'requested'])).toBe(result.current.data);
    expect(client.getQueryData(procurementsKey('org-1'))).toBeUndefined();

    // The transition's own invalidation (prefix ['procurements', orgId]) must reach the queue key.
    vi.mocked(listProcurements).mockClear();
    await client.invalidateQueries({ queryKey: ['procurements', 'org-1'] });
    await waitFor(() => expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), status: 'Requested' }));
  });
  it('Payables reads the lean rows of vendor-invoiced purchases only, in its own entry inside the list prefix', async () => {
    vi.mocked(listProcurements).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useProcurements({ lean: true, status: 'Vendor Invoiced' }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurements).toHaveBeenCalledExactlyOnceWith({ signal: expect.any(AbortSignal), lean: true, status: 'Vendor Invoiced' });
    expect(client.getQueryData(['procurements', 'org-1', 'lean-list', 'Vendor Invoiced'])).toBe(result.current.data);
    expect(client.getQueryData(['procurements', 'org-1', 'lean-list'])).toBeUndefined();
    vi.mocked(listProcurements).mockClear();
    await client.invalidateQueries({ queryKey: ['procurements', 'org-1'] });
    await waitFor(() => expect(listProcurements).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), lean: true, status: 'Vendor Invoiced' }));
  });
});

describe('useProjectCommittedSpend (AC-IXD-PROC-W5-2, DD-MONEY-3)', () => {
  beforeEach(() => {
    ownershipState.data = [];
    ledgerSignal.mockReset().mockResolvedValue(false);
    ownershipState.isPending = false;
    ownershipState.isError = false;
  });

  it('returns the PMO purchase-order total for a PMO-owned project', async () => {
    const { result } = renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper: wrap });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(200000);
    // 0373: other currencies travel beside the project-currency figure, never inside it.
    expect(result.current.otherCurrencies).toEqual([{ currency: 'EUR', amount: 900 }]);
    expect(result.current.commitmentSource).toBe('pmo');
    expect(getProjectCommittedSpend).toHaveBeenCalledWith('proj-1');
  });

  it.each([[undefined, false], [{ unknown: false }, true], [{ unknown: true }, false]])('says that spending includes labour only from finances this session already holds (%o)', (labour, expected) => {
    const client = new QueryClient();
    client.setQueryData(['project-finances', 'org-1', 'proj-1'], { actuals: { labour } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    expect(renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper }).result.current.spendingIncludesLabour).toBe(expected);
  });

  it('says that spending includes labour as soon as the finances arrive', async () => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper });
    expect(result.current.spendingIncludesLabour).toBe(false);
    act(() => { client.setQueryData(['project-finances', 'org-1', 'proj-1'], { actuals: { labour: { unknown: false } } }); });
    await waitFor(() => expect(result.current.spendingIncludesLabour).toBe(true));
  });

  it('marks ERP-owned procurement as not tracked in PMO rather than treating zero as all commitments', async () => {
    ownershipState.data = [{ id: 'own-1', orgId: 'org-1', externalTier: 'ERPNext', domain: 'procurement' }];
    const { result } = renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper: wrap });
    await waitFor(() => expect(result.current.commitmentSource).toBe('not-tracked'));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(200000);
  });

  it('does not present a commitment total before ownership is known', () => {
    ownershipState.data = undefined;
    ownershipState.isPending = true;
    const { result } = renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper: wrap });
    expect(result.current.commitmentSource).toBe('unavailable');
  });

  it('uses the active ERP ledger signal independently of procurement ownership', async () => {
    ownershipState.data = [{ id: 'own-1', orgId: 'org-1', externalTier: 'ERPNext', domain: 'procurement' }];
    ledgerSignal.mockResolvedValue(true);
    const { result } = renderHook(() => useProjectCommittedSpend('proj-1', true), { wrapper: wrap });
    await waitFor(() => expect(result.current.ledgerBasis).toBe('erp'));
    expect(result.current.commitmentSource).toBe('not-tracked');
  });

  it('withholds Actual basis while the ledger helper is pending or errors', async () => {
    ledgerSignal.mockImplementation(() => new Promise(() => {}));
    const pending = renderHook(() => useProjectCommittedSpend('proj-pending', true), { wrapper: wrap });
    expect(pending.result.current.ledgerBasis).toBe('unavailable');
    pending.unmount();

    ledgerSignal.mockReset().mockRejectedValue(new Error('unavailable'));
    const failed = renderHook(() => useProjectCommittedSpend('proj-error', true), { wrapper: wrap });
    await waitFor(() => expect(ledgerSignal).toHaveBeenCalled());
    await waitFor(() => expect(failed.result.current.ledgerBasis).toBe('unavailable'));
  });

  it('is disabled (no fetch) when projectId is null', () => {
    vi.mocked(getProjectCommittedSpend).mockClear();
    const { result } = renderHook(() => useProjectCommittedSpend(null), { wrapper: wrap });
    expect(result.current.fetchStatus).toBe('idle');
    expect(getProjectCommittedSpend).not.toHaveBeenCalled();
  });
});

describe('useProjectProcurements (AC-OVERFETCH-002)', () => {
  it('reads procurement for ONE project server-side — never the org-wide list', async () => {
    vi.mocked(listProcurements).mockClear();
    const { result } = renderHook(() => useProjectProcurements('proj-1'), { wrapper: wrap });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurementsByProject).toHaveBeenCalledWith('proj-1', expect.any(AbortSignal));
    expect(listProcurements).not.toHaveBeenCalled();
  });

  it('the list rows read leaves out the open commitments, so the rows do not wait for them', async () => {
    vi.mocked(listProcurementsByProject).mockClear();
    const { result } = renderHook(() => useProjectProcurements('proj-1', { openCommitments: false }), { wrapper: wrap });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listProcurementsByProject).toHaveBeenCalledExactlyOnceWith('proj-1', expect.any(AbortSignal), { openCommitments: false });
  });

  it('is disabled (no fetch) without a project id', () => {
    vi.mocked(listProcurementsByProject).mockClear();
    const { result } = renderHook(() => useProjectProcurements(undefined), { wrapper: wrap });
    expect(result.current.fetchStatus).toBe('idle');
    expect(listProcurementsByProject).not.toHaveBeenCalled();
  });
});


describe('useProjectReservedSpend', () => {
  it('carries the project and budget currencies alongside separate positions', async () => {
    const { result } = renderHook(() => useProjectReservedSpend('proj-1'), { wrapper: wrap });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(100);
    expect(result.current.projectCurrency).toBe('USD');
    expect(result.current.budgetCurrency).toBe('USD');
    expect(result.current.otherCurrencies).toEqual([{ currency: 'EUR', amount: 20 }]);
    expect(getProjectReservedSpend).toHaveBeenCalledWith('proj-1');
  });
  it('does not fetch without a project', () => {
    vi.mocked(getProjectReservedSpend).mockClear();
    const { result } = renderHook(() => useProjectReservedSpend(null), { wrapper: wrap });
    expect(result.current.fetchStatus).toBe('idle');
    expect(getProjectReservedSpend).not.toHaveBeenCalled();
  });
});
