// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { render, renderHook, act, fireEvent, screen, waitFor, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/pages/procurement/VendorWithholdingSlipModal', () => ({ VendorWithholdingSlipModal: ({ onSave }: { onSave: (input: object) => Promise<void> }) => <button onClick={() => { void onSave({}).catch(() => {}); }}>Save slip</button> }));
vi.mock('@/src/hooks/useVendorWithholdingSlips', () => ({ useVendorWithholdingSlipMutations: () => ({ record: { mutateAsync: h.recordSlip, isPending: false } }), useVendorWithholdingRegister: vi.fn() }));
vi.mock('@/pages/procurement/RecordCaptureForm', () => ({ RecordCaptureForm: () => <div>Payment form</div> }));

const h = vi.hoisted(() => ({ recordSlip: vi.fn(), createPayment: vi.fn(), transition: vi.fn(), expenseTransition: vi.fn(), efaktur: vi.fn(), approveException: vi.fn(), supplierPayment: vi.fn(), saveTerm: vi.fn(), applyReceipt: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { revenue: { createPayment: h.createPayment, setEfaktur: h.efaktur, applyReceipt: h.applyReceipt }, procurement: { transition: h.transition, createPayment: h.supplierPayment }, expenseClaim: { transition: h.expenseTransition } } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/lib/db/orgTerminology', async (original) => ({ ...(await original<typeof import('@/src/lib/db/orgTerminology')>()), listOrgTerminology: vi.fn().mockResolvedValue({}), saveOrgTerm: h.saveTerm }));
vi.mock('@/src/lib/db/orgRoleNames', async (original) => ({ ...(await original<typeof import('@/src/lib/db/orgRoleNames')>()), listOrgRoleNames: vi.fn().mockResolvedValue({}) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useOptionalRealRole: () => 'Finance' }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
import { analyticsClient } from '../client';
import { __resetJobsForTests, trackJobStarted } from './index';
import { useRevenueMutations } from '@/src/hooks/useRevenue';
import { useProcurementMutations } from '@/src/hooks/useProcurementDetail';
import { useProcurementRecordMutations } from '@/src/hooks/useProcurementRecords';
import { useExpenseClaimMutations } from '@/src/hooks/useExpenseClaims';
import { useApproveBillMatchException } from '@/src/hooks/useThreeWayMatch';
import AdministrationTerminology from '@/pages/AdministrationTerminology';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
vi.mock('@/src/lib/repositories/threeWayMatch', () => ({ threeWayMatchRepository: { approveException: h.approveException } }));
vi.unmock('@/src/hooks/useThreeWayMatch');
vi.mock('@/src/hooks/useStartRecordFolder', () => ({ useStartRecordFolder: () => vi.fn() }));

const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const payment = { customerId: 'private-customer', salesInvoiceId: 'private-invoice', paidAmount: 123, receivedAmount: 123, date: '2026-10-31' };

beforeEach(() => { __resetJobsForTests(); Object.values(h).forEach((fn) => fn.mockReset()); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('AR-4 payment outcome', () => {
  it.each([true, false])('emits a private done only after a successful save: %s', async (succeeds) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (succeeds) h.createPayment.mockResolvedValueOnce(undefined);
    else h.createPayment.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useRevenueMutations(), { wrapper });
    trackJobStarted('AR-4');
    await act(async () => { await result.current.createPayment.mutateAsync(payment).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_started' || name === 'user_job_done');
    expect(events[0]).toEqual(['user_job_started', { job_id: 'AR-4' }]);
    if (succeeds) {
      expect(events).toHaveLength(2);
      expect(events[1]).toEqual(['user_job_done', { job_id: 'AR-4', duration_ms: expect.any(Number) }]);
    } else expect(events).toHaveLength(1);
  });
});

describe('finance lane registry', () => {
  it('classifies every finance job without pending rows', async () => {
    const { FINANCE_JOBS } = await import('./finance');
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const guide = readFileSync(resolve(process.cwd(), '../docs/jtbd.md'), 'utf8');
    const ids = [...guide.matchAll(/^- \*\*((?:AP|AR|DIR|ADM|CF-FIN|CF-HR)-\d+)\*\*/gm)].map((match) => match[1]).sort();
    expect(Object.keys(FINANCE_JOBS).sort()).toEqual(ids);
    expect(Object.entries(FINANCE_JOBS).filter(([, row]) => (row as { status: string }).status === 'pending')).toEqual([]);
  });

  it.each(['CF-FIN-7', 'CF-FIN-8', 'CF-FIN-9', 'CF-FIN-10', 'CF-HR-4', 'CF-HR-7', 'CF-HR-8', 'CF-HR-9', 'CF-HR-10', 'CF-HR-11'] as const)('%s stays silent', async (id) => {
    const { FINANCE_JOBS } = await import('./finance');
    const { trackJobDone } = await import('./index');
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    expect(FINANCE_JOBS[id].status).toBe('waiting');
    trackJobStarted(id);
    trackJobDone(id);
    expect(capture).not.toHaveBeenCalled();
  });
});


describe('AP-2 payment outcome', () => {
  it.each([true, false])('only a successful Paid transition finishes the job: %s', async (succeeds) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (succeeds) h.transition.mockResolvedValueOnce(undefined);
    else h.transition.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useProcurementMutations('purchase'), { wrapper });
    trackJobStarted('AP-2');
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Paid' }).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_started' || name === 'user_job_done');
    expect(events[0]).toEqual(['user_job_started', { job_id: 'AP-2' }]);
    if (succeeds) expect(events[1]).toEqual(['user_job_done', { job_id: 'AP-2', duration_ms: expect.any(Number) }]);
    else expect(events).toHaveLength(1);
  });
});


describe('finance mutation boundaries', () => {
  it.each([true, false])('AR-3 only completes after tax invoice data saves: %s', async (ok) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (ok) h.efaktur.mockResolvedValueOnce(undefined); else h.efaktur.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useRevenueMutations(), { wrapper });
    trackJobStarted('AR-3');
    await act(async () => { await result.current.setEfaktur.mutateAsync({ siId: 'invoice', efakturNumber: 'private', efakturDate: null }).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_done');
    expect(events).toHaveLength(ok ? 1 : 0);
    if (ok) expect(events[0]).toEqual(['user_job_done', { job_id: 'AR-3', duration_ms: expect.any(Number) }]);
  });
  it.each([true, false])('AP-4 and CF-FIN-5 only complete after reimbursement saves: %s', async (ok) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (ok) h.expenseTransition.mockResolvedValueOnce(undefined); else h.expenseTransition.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useExpenseClaimMutations(), { wrapper });
    trackJobStarted('AP-4', 'CF-FIN-5');
    await act(async () => { await result.current.transition.mutateAsync({ id: 'claim', to: 'Paid' }).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_done');
    expect(events.map(([, props]) => (props as { job_id: string }).job_id)).toEqual(ok ? ['AP-4', 'CF-FIN-5'] : []);
  });
});

describe('finance job engine', () => {
  it('emits one start and done with only allowed properties for each wired row, and nothing for partly rows', async () => {
    const { FINANCE_JOBS } = await import('./finance');
    const { trackJobDone } = await import('./index');
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    for (const [id, row] of Object.entries(FINANCE_JOBS)) {
      __resetJobsForTests();
      capture.mockClear();
      trackJobStarted(id as keyof typeof FINANCE_JOBS);
      trackJobDone(id as keyof typeof FINANCE_JOBS);
      if (row.status === 'wired') {
        expect(capture.mock.calls, id).toEqual([
          ['user_job_started', { job_id: id }],
          ['user_job_done', { job_id: id, duration_ms: expect.any(Number) }],
        ]);
      } else expect(capture, id).not.toHaveBeenCalled();
    }
  });
});


describe('CF-FIN-4 bill match boundary', () => {
  it.each([true, false])('only completes on a saved approval: %s', async (ok) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (ok) h.approveException.mockResolvedValueOnce({ status: 'exception_approved' });
    else h.approveException.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useApproveBillMatchException(), { wrapper });
    trackJobStarted('CF-FIN-4');
    await act(async () => { await result.current.mutateAsync({ invoiceId: 'private', reason: 'private' }).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_done');
    expect(events).toHaveLength(ok ? 1 : 0);
    if (ok) expect(events[0]).toEqual(['user_job_done', { job_id: 'CF-FIN-4', duration_ms: expect.any(Number) }]);
  });
});


describe('AP-2 supplier payment creation', () => {
  it.each(['Draft', 'Scheduled'] as const)('does not complete when a %s payment is created', async (status) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    h.supplierPayment.mockResolvedValueOnce({ status });
    const { result } = renderHook(() => useProcurementRecordMutations('purchase'), { wrapper });
    trackJobStarted('AP-2');
    await act(async () => { await result.current.createPayment.mutateAsync({ invoiceId: 'private', referenceNumber: 'private', status, date: '2026-10-31', amount: 500 }); });
    expect(capture.mock.calls.filter(([name]) => name === 'user_job_done')).toEqual([]);
  });
});


describe('CF-HR-5 terminology boundary', () => {
  it.each([true, false])('emits done only when the edit saves: %s', async (ok) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (ok) h.saveTerm.mockResolvedValueOnce(undefined); else h.saveTerm.mockRejectedValueOnce(new Error('refused'));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><SettingsSaveProvider><SettingsSaveAction /><AdministrationTerminology /></SettingsSaveProvider></ToastProvider></QueryClientProvider>);
    const row = await screen.findByTestId('term-row-workOrder-en');
    fireEvent.change(within(row).getByRole('textbox', { name: 'Singular' }), { target: { value: 'Job sheet' } });
    expect(capture.mock.calls.filter(([name]) => name === 'user_job_started')).toEqual([['user_job_started', { job_id: 'CF-HR-5' }]]);
    fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }));
    await waitFor(() => expect(h.saveTerm).toHaveBeenCalled());
    if (ok) await waitFor(() => expect(capture.mock.calls.filter(([name]) => name === 'user_job_done')).toHaveLength(1));
    else await waitFor(() => expect(screen.getByRole('button', { name: 'Save', exact: true })).toBeDisabled());
    const done = capture.mock.calls.filter(([name]) => name === 'user_job_done');
    expect(done).toHaveLength(ok ? 1 : 0);
    if (ok) expect(done[0]).toEqual(['user_job_done', { job_id: 'CF-HR-5', duration_ms: expect.any(Number) }]);
  });
});


it('AR-4 does not complete a payment on account before allocation', async () => {
  const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
  h.createPayment.mockResolvedValueOnce(undefined);
  const { result } = renderHook(() => useRevenueMutations(), { wrapper });
  trackJobStarted('AR-4');
  await act(async () => { await result.current.createPayment.mutateAsync({ ...payment, salesInvoiceId: null }); });
  expect(capture.mock.calls.filter(([name]) => name === 'user_job_done')).toEqual([]);
});

it.each([true, false])('AR-4 allocation finishes only after successful save: %s', async (ok) => {
  const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
  if (ok) h.applyReceipt.mockResolvedValueOnce(undefined); else h.applyReceipt.mockRejectedValueOnce(new Error('refused'));
  const { result } = renderHook(() => useRevenueMutations(), { wrapper });
  trackJobStarted('AR-4');
  await act(async () => { await result.current.applyReceipt.mutateAsync({ receiptId: 'private', allocations: [{ invoiceId: 'private', amount: 123 }], requestId: 'private' }).catch(() => {}); });
  const done = capture.mock.calls.filter(([name]) => name === 'user_job_done');
  expect(done).toHaveLength(ok ? 1 : 0);
  if (ok) expect(done[0]).toEqual(['user_job_done', { job_id: 'AR-4', duration_ms: expect.any(Number) }]);
});

describe('AP-2 first payment step', () => {
  it('starts when the optional payment capture opens and does not start again at confirmation', async () => {
    const { LedgerCaptureRow } = await import('@/pages/procurement/LedgerCaptureRow');
    const { trackJobStartedOnce } = await import('./index');
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    render(<ToastProvider><LedgerCaptureRow status="Vendor Invoiced" existingTypes={new Set()} onCreate={async () => undefined} canWrite /></ToastProvider>);
    fireEvent.click(screen.getByTestId('ledger-capture-open'));
    await waitFor(() => expect(capture.mock.calls.filter(([name]) => name === 'user_job_started')).toEqual([['user_job_started', { job_id: 'AP-2' }]]));
    trackJobStartedOnce('AP-2');
    expect(capture.mock.calls.filter(([name]) => name === 'user_job_started')).toHaveLength(1);
  });
});


describe('AP-3 withholding slip boundary', () => {
  it.each([true, false])('starts when the form opens and finishes only when the save succeeds: %s', async (ok) => {
    const { VendorWithholdingSlipRecordForm } = await import('@/pages/procurement/ProcurementWithholding');
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (ok) h.recordSlip.mockResolvedValueOnce(undefined); else h.recordSlip.mockRejectedValueOnce(new Error('refused'));
    render(<VendorWithholdingSlipRecordForm invoice={{} as never} vendorId="private" onClose={() => {}} />);
    expect(capture.mock.calls.filter(([name]) => name === 'user_job_started')).toEqual([['user_job_started', { job_id: 'AP-3' }]]);
    fireEvent.click(screen.getByRole('button', { name: 'Save slip' }));
    await waitFor(() => expect(h.recordSlip).toHaveBeenCalled());
    if (ok) await waitFor(() => expect(capture.mock.calls.filter(([name]) => name === 'user_job_done')).toHaveLength(1));
    else await act(async () => { await Promise.resolve(); });
    expect(capture.mock.calls.filter(([name]) => name === 'user_job_done')).toHaveLength(ok ? 1 : 0);
  });
});
