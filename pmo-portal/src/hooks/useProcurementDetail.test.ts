import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// ---------------------------------------------------------------------------
// Mock the read DAL (the read hook still calls it directly — reads never route
// externally, FR-ENA-172) + the write repository seam (task FIX-1, Discover
// CRITICAL 1: the mutation hook now calls `repositories.procurement.*` instead
// of the DAL directly, so `routeDomainWrite('procurement')` genuinely governs
// where a write lands instead of always local-writing with a false success).
// ---------------------------------------------------------------------------
vi.mock('@/src/lib/db/procurementLifecycle', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/db/procurementLifecycle')>();
  return {
    ...actual,
    getProcurementDetail: vi.fn().mockResolvedValue({
      id: 'proc-1',
      title: 'Test Procurement',
      status: 'Draft',
      quotations: [],
      receipts: [],
      invoices: [],
      approved_by: null,
      project: { name: 'Test Project', code: 'PRJ-001' },
      vendor: null,
      requested_by: { full_name: 'Alice' },
    }),
    captureVendorInvoice: vi.fn().mockResolvedValue({ id: 'invoice-vi-1' }),
  };
});

const { procurement, subcontractsRepo } = vi.hoisted(() => ({
  procurement: {
    transition: vi.fn().mockResolvedValue(undefined),
    createQuotation: vi.fn().mockResolvedValue({ id: 'quote-1' }),
    createReceipt: vi.fn().mockResolvedValue({ id: 'receipt-1' }),
    createInvoice: vi.fn().mockResolvedValue({ id: 'invoice-1' }),
    approveAmount: vi.fn().mockResolvedValue(undefined),
  },
  subcontractsRepo: {
    captureSubcontractVendorInvoice: vi.fn().mockResolvedValue({ id: 'invoice-sub-1' }),
  },
}));
// `get` and `captureVendorInvoice` delegate to the mocked DAL so the read/capture assertions below stay on the DAL calls.
vi.mock('@/src/lib/repositories', async () => {
  const dal = await import('@/src/lib/db/procurementLifecycle');
  return {
    repositories: {
      procurement: {
        ...procurement,
        get: (id: string) => dal.getProcurementDetail(id),
        captureVendorInvoice: (input: Parameters<typeof dal.captureVendorInvoice>[0]) => dal.captureVendorInvoice(input),
      },
      subcontracts: subcontractsRepo,
    },
  };
});

const actor = vi.hoisted(() => ({ id: 'u1', role: 'Finance' }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: actor.id, org_id: 'org-1', role: actor.role }, role: actor.role }),
}));

import { useProcurementBulkTransition, useProcurementDetail, useProcurementMutations } from './useProcurementDetail';
import { getProcurementDetail, captureVendorInvoice } from '@/src/lib/db/procurementLifecycle';
import { repositories } from '@/src/lib/repositories';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import { retryUnlessRefused } from '@/src/lib/queryClient';

// ---------------------------------------------------------------------------
// Wrapper factory — each test gets a fresh QueryClient (mirrors useBudget.test.ts)
// ---------------------------------------------------------------------------
function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
  return { qc, Wrapper };
}

// ---------------------------------------------------------------------------
// C1 — read hook: org-scoped queryKey + enabled + calls DAL (AC-816 hook)
// ---------------------------------------------------------------------------

describe('useProcurementDetail', () => {
  beforeEach(() => { vi.clearAllMocks(); actor.id = 'u1'; actor.role = 'Finance'; });

  it('does not repeat a missing or inaccessible purchase read, but retries transient failures', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: retryUnlessRefused, retryDelay: 0 } } });
    const Wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(QueryClientProvider, { client: qc }, children);
    vi.mocked(getProcurementDetail).mockRejectedValueOnce({ code: 'PGRST116' });
    const denied = renderHook(() => useProcurementDetail('denied'), { wrapper: Wrapper });
    await waitFor(() => expect(denied.result.current.isError).toBe(true));
    expect(getProcurementDetail).toHaveBeenCalledTimes(1);
    expect(denied.result.current.error).toMatchObject({ code: 'PGRST116' });

    vi.mocked(getProcurementDetail).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const transient = renderHook(() => useProcurementDetail('transient'), { wrapper: Wrapper });
    await waitFor(() => expect(transient.result.current.isSuccess).toBe(true));
    expect(getProcurementDetail).toHaveBeenCalledTimes(3);
  });

  it("AC-816 (hook): useProcurementDetail keys cache by ['procurement', orgId, id] and calls getProcurementDetail", async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementDetail('proc-1'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getProcurementDetail).toHaveBeenCalledWith('proc-1');
    expect(result.current.data).toMatchObject({ id: 'proc-1', title: 'Test Procurement' });
  });

  it('refreshes the actor-specific decision when the role changes', async () => {
    vi.mocked(getProcurementDetail).mockImplementation(async () => ({ id: 'proc-1', paymentEligibility: actor.role === 'Finance' ? 'allowed' : 'routing' }) as never);
    const { Wrapper } = makeWrapper();
    const { result, rerender } = renderHook(() => useProcurementDetail('proc-1'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.paymentEligibility).toBe('allowed'));
    actor.role = 'Project Manager';
    rerender();
    await waitFor(() => expect(result.current.data?.paymentEligibility).toBe('routing'));
    expect(getProcurementDetail).toHaveBeenCalledTimes(2);
  });

  it('does not reuse another actor’s approval decision', async () => {
    vi.mocked(getProcurementDetail).mockImplementation(async () => ({ id: 'proc-1', paymentEligibility: actor.id === 'u1' ? 'allowed' : 'bill_recorder' }) as never);
    const { Wrapper } = makeWrapper();
    const { result, rerender } = renderHook(() => useProcurementDetail('proc-1'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.data?.paymentEligibility).toBe('allowed'));
    actor.id = 'u2';
    rerender();
    await waitFor(() => expect(result.current.data?.paymentEligibility).toBe('bill_recorder'));
  });

  it('is disabled when id is empty string', () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementDetail(''), { wrapper: Wrapper });
    expect(result.current.fetchStatus).toBe('idle');
  });

  it('is disabled when id is undefined', () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(
      () => useProcurementDetail(undefined as unknown as string),
      { wrapper: Wrapper },
    );
    expect(result.current.fetchStatus).toBe('idle');
  });
});

// ---------------------------------------------------------------------------
// C2 — mutation hook: invalidates detail key on success (AC-816 hook)
// ---------------------------------------------------------------------------

describe('useProcurementMutations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOwnershipCache();
  });

  it('holds and refreshes line eligibility around an external receipt', async () => {
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
    let resolveReceipt!: (value: unknown) => void;
    procurement.createReceipt.mockReturnValueOnce(new Promise((resolve) => { resolveReceipt = resolve; }));
    const { qc, Wrapper } = makeWrapper();
    const key = ['procurement-item-eligibility', 'org-1', 'proc-1'];
    qc.setQueryData(key, true);
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    let pending!: Promise<unknown>;
    act(() => { pending = result.current.createReceipt.mutateAsync({ status: 'Partial', receiptDate: '2026-06-04' }); });
    await waitFor(() => expect(qc.getQueryData(key)).toBe(false));
    await act(async () => { resolveReceipt({ id: 'receipt-1' }); await pending; });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
  });

  it('AC-SEC-220 (hook): approveAmount sends the billed amount through the repository and refreshes the detail', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    await act(async () => {
      await result.current.approveAmount.mutateAsync(1200);
    });
    expect(procurement.approveAmount).toHaveBeenCalledWith('proc-1', 1200);
    expect(invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0])).some((c) => c.includes('"proc-1"'))).toBe(true);
  });

  it('AC-816 (hook): useProcurementMutations.transition calls repositories.procurement.transition and invalidates the detail key on success', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.transition.mutateAsync({ to: 'Requested', notes: undefined });
    });

    expect(procurement.transition).toHaveBeenCalledWith('proc-1', 'Requested', undefined);
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(
      calls.some(
        (c) =>
          c.includes('"procurement"') && c.includes('"org-1"') && c.includes('"proc-1"'),
      ),
    ).toBe(true);
  });

  it('AC-1578: bulk procurement transitions call the same repository transition once per selected row', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProcurementBulkTransition(), { wrapper: Wrapper });

    await act(async () => {
      await result.current.mutateAsync({ id: 'pr-1', to: 'Approved' });
      await result.current.mutateAsync({ id: 'pr-2', to: 'Approved' });
    });

    expect(repositories.procurement.transition).toHaveBeenNthCalledWith(1, 'pr-1', 'Approved', undefined);
    expect(repositories.procurement.transition).toHaveBeenNthCalledWith(2, 'pr-2', 'Approved', undefined);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['procurements', 'org-1'] });
  });

  it('T-11: transition refreshes the list family and the case project spend', async () => {
    const { qc, Wrapper } = makeWrapper();
    qc.setQueryData(['procurement', 'org-1', 'proc-1', 'u', 'r'], { project_id: 'proj-9' });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    await act(async () => {
      await result.current.transition.mutateAsync({ to: 'Requested', notes: undefined });
    });
    const keys = invalidateSpy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toContainEqual(['procurements', 'org-1']);
    expect(keys).toContainEqual(['project-committed-spend', 'org-1', 'proj-9']);
    expect(keys).toContainEqual(['project-reserved-spend', 'org-1', 'proj-9']);
  });

  it('AC-816 (hook): createReceipt mutation calls repositories.procurement.createReceipt and invalidates the detail key on success', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.createReceipt.mutateAsync({
        status: 'Partial',
        receiptDate: '2026-06-04',
      });
    });

    expect(procurement.createReceipt).toHaveBeenCalledWith('proc-1', 'Partial', '2026-06-04', undefined, undefined);
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(
      calls.some(
        (c) =>
          c.includes('"procurement"') && c.includes('"org-1"') && c.includes('"proc-1"'),
      ),
    ).toBe(true);
  });

  it('#3358 (hook): a recorded receipt marks the Finance hub list of orders to receive stale', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    await act(async () => { await result.current.createReceipt.mutateAsync({ status: 'Complete', receiptDate: '2026-06-04' }); });
    expect(invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]))).toContain(JSON.stringify({ queryKey: ['orders-to-receive', 'org-1'] }));
  });

  it('AC-OPP-030 (hook): entered receipt quantities reach the repository; without them the call keeps its exact shape', async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    await act(async () => {
      await result.current.createReceipt.mutateAsync({ status: 'Partial', receiptDate: '2026-06-04', receiptLines: [{ itemRef: 'Pump', quantity: 6 }] });
    });
    expect(procurement.createReceipt).toHaveBeenLastCalledWith('proc-1', 'Partial', '2026-06-04', undefined, undefined, [{ itemRef: 'Pump', quantity: 6 }]);
  });

  it('AC-816 (hook): createInvoice mutation calls repositories.procurement.createInvoice and invalidates the detail key on success', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.createInvoice.mutateAsync({
        status: 'Received',
        invoiceDate: '2026-06-04',
        // #505: required mutation variables — omitting either is a compile error, not a P0001.
        taxTreatment: 'inclusive',
        taxAmount: 1100,
      });
    });

    // The hook supplies procurementId from its own `id`; the tax facts thread through untouched.
    expect(procurement.createInvoice).toHaveBeenCalledWith(
      {
        procurementId: 'proc-1',
        status: 'Received',
        invoiceDate: '2026-06-04',
        taxTreatment: 'inclusive',
        taxAmount: 1100,
      },
      undefined,
    );
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(
      calls.some((c) => c.includes('"procurement"') && c.includes('"org-1"')),
    ).toBe(true);
  });

  it('AC-816 (hook): createQuotation mutation calls repositories.procurement.createQuotation and invalidates the detail key on success', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.createQuotation.mutateAsync({
        vendorId: 'vendor-1',
        totalAmount: 50000,
        receivedDate: '2026-06-04',
      });
    });

    expect(procurement.createQuotation).toHaveBeenCalledWith('proc-1', 'vendor-1', 50000, '2026-06-04', undefined);
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(
      calls.some((c) => c.includes('"procurement"') && c.includes('"org-1"')),
    ).toBe(true);
  });

  it('harden #2 (hook): captureVendorInvoice mutation calls the atomic RPC through the PMO-only repository method (case-aggregate write, never dispatched external) + invalidates the detail key', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.captureVendorInvoice.mutateAsync({
        status: 'Received',
        invoiceDate: '2026-06-04',
        referenceNumber: 'INV-9',
        amount: 950,
        notes: 'captured',
        taxTreatment: 'exclusive',
        taxAmount: 0,
      });
    });

    // The whole VI capture goes through the ONE atomic RPC (transition + invoice + event),
    // never the two separate transition + createInvoice writes, and it never routes external
    // (the case aggregate stays PMO-derived, FR-ENA-101/073).
    expect(captureVendorInvoice).toHaveBeenCalledWith({
      procurementId: 'proc-1',
      status: 'Received',
      invoiceDate: '2026-06-04',
      referenceNumber: 'INV-9',
      amount: 950,
      notes: 'captured',
      // #505: 0 is a real answer ("no tax"), so it must arrive as 0 — never be dropped en route.
      taxTreatment: 'exclusive',
      taxAmount: 0,
    });
    expect(procurement.transition).not.toHaveBeenCalled();
    expect(procurement.createInvoice).not.toHaveBeenCalled();
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(calls.some((c) => c.includes('"procurement"') && c.includes('"org-1"'))).toBe(true);
  });

  it('harden #2 mirror: captureSubcontractVendorInvoice mutation routes through the repository seam (#1632, ADR-0017) and invalidates detail key and subcontract queries', async () => {
    const { qc, Wrapper } = makeWrapper();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.captureSubcontractVendorInvoice.mutateAsync({
        status: 'Received',
        invoiceDate: '2026-06-04',
        referenceNumber: 'INV-SUB-1',
        amount: 12000000,
        notes: 'captured',
        taxTreatment: 'exclusive',
        taxAmount: 1320000,
        lines: [{ boqItemId: 'b1', quantity: 100, rate: 120000 }],
      });
    });

    expect(vi.mocked(repositories.subcontracts.captureSubcontractVendorInvoice)).toHaveBeenCalledWith({
      procurementId: 'proc-1',
      status: 'Received',
      invoiceDate: '2026-06-04',
      referenceNumber: 'INV-SUB-1',
      amount: 12000000,
      notes: 'captured',
      taxTreatment: 'exclusive',
      taxAmount: 1320000,
      lines: [{ boqItemId: 'b1', quantity: 100, rate: 120000 }],
    });
    const calls = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]));
    expect(calls.some((c) => c.includes('"procurement"') && c.includes('"org-1"'))).toBe(true);
    expect(calls.some((c) => c.includes('"subcontract"') && c.includes('"org-1"'))).toBe(true);
  });

  it('mutations are exposed: transition, createQuotation, createReceipt, createInvoice, captureVendorInvoice, pendingPush', () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });
    expect(typeof result.current.transition.mutateAsync).toBe('function');
    expect(typeof result.current.createQuotation.mutateAsync).toBe('function');
    expect(typeof result.current.createReceipt.mutateAsync).toBe('function');
    expect(typeof result.current.createInvoice.mutateAsync).toBe('function');
    expect(typeof result.current.captureVendorInvoice.mutateAsync).toBe('function');
    expect(typeof result.current.captureSubcontractVendorInvoice.mutateAsync).toBe('function');
    expect(result.current.pendingPush).toEqual({ status: 'idle', error: null });
  });
});

// ---------------------------------------------------------------------------
// task FIX-1 graduation (Discover CRITICAL 1) — a flipped ownership map routes
// createReceipt through `repositories.procurement.createReceipt` and the hook's
// `pendingPush` state cycles idle -> pushing -> pushed / push-failed. `transition`
// stays byte-for-byte on the direct write path (task 4.9's ruling) and never
// touches `pendingPush`, even when `procurement` is flipped.
// ---------------------------------------------------------------------------
describe('task FIX-1 — flipped ownership map routes createReceipt externally + drives pendingPush', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
  });
  afterEach(() => clearOwnershipCache());

  it('createReceipt calls repositories.procurement.createReceipt and cycles pendingPush idle -> pushing -> pushed', async () => {
    let resolveCreate!: (v: unknown) => void;
    procurement.createReceipt.mockReturnValue(new Promise((res) => (resolveCreate = res)));

    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    expect(result.current.pendingPush).toEqual({ status: 'idle', error: null });

    let mutatePromise!: Promise<unknown>;
    act(() => {
      mutatePromise = result.current.createReceipt.mutateAsync({
        status: 'Complete',
        receiptDate: '2026-07-13',
      });
    });

    await waitFor(() => expect(result.current.pendingPush.status).toBe('pushing'));

    await act(async () => {
      resolveCreate({ id: 'gr-ext-1' });
      await mutatePromise;
    });

    expect(result.current.pendingPush.status).toBe('pushed');
    expect(procurement.createReceipt).toHaveBeenCalledWith('proc-1', 'Complete', '2026-07-13', undefined, undefined);
  });

  it('a failed external createReceipt sets pendingPush to push-failed', async () => {
    procurement.createReceipt.mockRejectedValue(Object.assign(new Error('site unreachable'), { code: 'external-unreachable' }));

    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.createReceipt
        .mutateAsync({ status: 'Complete', receiptDate: '2026-07-13' })
        .catch(() => undefined);
    });

    expect(result.current.pendingPush.status).toBe('push-failed');
  });

  it('transition stays on the direct write path (never dispatched) and never touches pendingPush, even flipped', async () => {
    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => useProcurementMutations('proc-1'), { wrapper: Wrapper });

    await act(async () => {
      await result.current.transition.mutateAsync({ to: 'Requested' });
    });

    expect(procurement.transition).toHaveBeenCalledWith('proc-1', 'Requested', undefined);
    expect(result.current.pendingPush).toEqual({ status: 'idle', error: null });
  });
});

describe('FR-ECA-030 a pre-cut-over purchase is recorded in PMO, so no push state is shown for it', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
  });
  afterEach(() => clearOwnershipCache());

  it('createReceipt on a purchase whose loaded detail says pre_cutover never leaves idle', async () => {
    const dal = await import('@/src/lib/db/procurementLifecycle');
    vi.mocked(dal.getProcurementDetail).mockResolvedValueOnce({ id: 'proc-1', status: 'Ordered', pre_cutover: true } as never);
    let resolveCreate!: (v: unknown) => void;
    procurement.createReceipt.mockReturnValue(new Promise((res) => (resolveCreate = res)));

    const { Wrapper } = makeWrapper();
    const { result } = renderHook(() => ({ detail: useProcurementDetail('proc-1'), m: useProcurementMutations('proc-1') }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.detail.data?.pre_cutover).toBe(true));

    let mutatePromise!: Promise<unknown>;
    act(() => {
      mutatePromise = result.current.m.createReceipt.mutateAsync({ status: 'Complete', receiptDate: '2026-07-13' });
    });
    await waitFor(() => expect(result.current.m.createReceipt.isPending).toBe(true));
    expect(result.current.m.pendingPush.status).toBe('idle');
    await act(async () => {
      resolveCreate({ id: 'gr-1' });
      await mutatePromise;
    });
    expect(result.current.m.pendingPush.status).toBe('idle');
  });
});
