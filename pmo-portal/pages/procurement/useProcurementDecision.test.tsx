/**
 * useProcurementDecision — the stage-then-commit decision workflow, tested at the hook seam.
 */
import type { ComponentType, ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const toast = vi.fn();
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/components/blocks/Toast')>()),
  useToast: () => ({ toast }),
}));

import { useProcurementDecision } from './useProcurementDecision';
import { allowedActions, stateMainAction } from '@/src/lib/procurement/mainAction';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import idCommon from '../../public/locales/id/common.json';
import idStatus from '../../public/locales/id/status.json';
import en from '../../public/locales/en/procurementRecord.json';
import id from '../../public/locales/id/procurementRecord.json';

const PROC = {
  id: 'pr-1', title: 'Inverters', status: 'Requested', total_value: 500, currency: 'USD',
  project_id: null, project: null, requested_by: null, invoices: [], payments: [],
} as never;

const setup = (proc: never = PROC, wrapper?: ComponentType<{ children: ReactNode }>) => {
  const idle = { mutateAsync: vi.fn(), isPending: false };
  const mutations = {
    transition: { mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false },
    createReceipt: idle, createInvoice: idle, captureVendorInvoice: idle, captureSubcontractVendorInvoice: idle,
  } as never;
  const ui = {
    setTab: vi.fn(), notesInput: 'looks fine', setNotesInput: vi.fn(), setMutationError: vi.fn(),
    setShowCreateGR: vi.fn(), setShowCreateVI: vi.fn(), setShowVICapture: vi.fn(), setCaptureKind: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined),
  };
  const hook = renderHook(() => useProcurementDecision(proc, mutations, ui), { wrapper });
  return { hook, ui, transition: (mutations as { transition: { mutateAsync: ReturnType<typeof vi.fn> } }).transition.mutateAsync };
};

beforeEach(() => toast.mockReset());

describe('useProcurementDecision', () => {
  it('stages a consequential transition and commits only on confirm, carrying the notes', async () => {
    const { hook, transition } = setup();
    act(() => hook.result.current.onActionClick({ to: 'Approved', label: 'Approve', variant: 'primary' } as never));
    expect(transition).not.toHaveBeenCalled();
    expect(hook.result.current.pendingConfirm).toMatchObject({ kind: 'transition', to: 'Approved', confirmLabel: 'Approve' });
    await act(() => hook.result.current.commitConfirm());
    expect(transition).toHaveBeenCalledWith({ to: 'Approved', notes: 'looks fine' });
    expect(hook.result.current.pendingConfirm).toBeNull();
  });

  it('commits a routine forward step directly with no staged confirm', async () => {
    const { hook, transition } = setup();
    await act(async () => hook.result.current.onActionClick({ to: 'Received', label: 'Confirm receipt', variant: 'primary' } as never));
    expect(transition).toHaveBeenCalledWith({ to: 'Received', notes: 'looks fine' });
    expect(hook.result.current.pendingConfirm).toBeNull();
  });

  it('#3090 says the step it moved to in the screen language', async () => {
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ lng: 'id', resources: { id: { common: idCommon, status: idStatus } }, defaultNS: 'common', initImmediate: false });
    const { hook } = setup(PROC, ({ children }) => <I18nextProvider i18n={i18n}>{children}</I18nextProvider>);
    await act(async () => hook.result.current.onActionClick({ to: 'Received', label: 'x', variant: 'primary' } as never));
    expect(toast).toHaveBeenCalledWith(expect.any(String), 'Dipindahkan ke Penerimaan barang', 'success');
  });

  it('sends the rejection comment, not the notes box, when rejecting', async () => {
    const { hook, transition } = setup();
    act(() => hook.result.current.onActionClick({ to: 'Rejected', label: 'Reject', variant: 'destructive' } as never));
    act(() => hook.result.current.setRejectionComment('  Revise quantities  '));
    await act(() => hook.result.current.commitConfirm());
    expect(transition).toHaveBeenCalledWith({ to: 'Rejected', notes: 'Revise quantities' });
  });

  it('keeps the confirm staged for retry and surfaces the error when the commit fails', async () => {
    const { hook, ui, transition } = setup();
    transition.mockRejectedValueOnce(new Error('boom'));
    act(() => hook.result.current.onActionClick({ to: 'Approved', label: 'Approve', variant: 'primary' } as never));
    await act(() => hook.result.current.commitConfirm());
    // A failed confirm keeps its dialog open with the staged payload inside (r2-f3c ruling:
    // the refusal stays visible; a retry repeats the exact, already-confirmed attempt).
    expect(hook.result.current.pendingConfirm).toMatchObject({ kind: 'transition', to: 'Approved', confirmLabel: 'Approve' });
    expect(ui.setMutationError).toHaveBeenLastCalledWith(expect.any(String));
    expect(toast).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'warning');
  });

  describe('JOB-PU1 recording an order', () => {
    const WITH_SUPPLIER = { ...(PROC as object), status: 'Approved', total_value: 45000000, currency: 'IDR', vendor_id: 'v-1', vendor: { name: 'Toko Baja' } } as never;
    const NO_SUPPLIER = { ...(PROC as object), status: 'Approved', total_value: 45000000, currency: 'IDR', vendor_id: null, vendor: null } as never;
    const order = { to: 'Ordered', label: 'Record order', variant: 'primary' } as never;

    it('does not record the order on one tap: it stages the order step', async () => {
      const { hook, transition } = setup(WITH_SUPPLIER);
      act(() => hook.result.current.onActionClick(order));
      expect(transition).not.toHaveBeenCalled();
      expect(hook.result.current.pendingConfirm).toMatchObject({ kind: 'transition', to: 'Ordered' });
      await act(() => hook.result.current.recordOrder());
      expect(transition).toHaveBeenCalledWith({ to: 'Ordered', notes: 'looks fine' });
      expect(hook.result.current.pendingConfirm).toBeNull();
    });

    it.each([{ language: 'en', resource: en, label: 'Record order' }, { language: 'id', resource: id, label: 'Catat pesanan' }])('uses the header wording in the confirmation in $language', async ({ language, resource, label }) => {
      const i18n = createInstance();
      await i18n.init({ lng: language, resources: { [language]: { procurementRecord: resource } }, initImmediate: false });
      for (const status of ['Approved', 'Quote Selected'] as const) {
        const actions = allowedActions(status, 'Admin', false, false, i18n.t.bind(i18n), true, false, true);
        const main = stateMainAction(status, actions, i18n.t.bind(i18n));
        expect(main?.label).toBe(label);
        const { hook, transition } = setup(WITH_SUPPLIER);
        act(() => hook.result.current.onActionClick(main!.transition));
        expect(transition).not.toHaveBeenCalled();
        expect(hook.result.current.pendingConfirm).toMatchObject({ to: 'Ordered', confirmLabel: label });
        await act(() => hook.result.current.recordOrder());
        expect(transition).toHaveBeenCalledWith({ to: 'Ordered', notes: 'looks fine' });
      }
    });

    it('#3859 without a supplier it opens the same order step, moves to no other tab and records nothing', () => {
      const { hook, ui, transition } = setup(NO_SUPPLIER);
      act(() => hook.result.current.onActionClick(order));
      expect(transition).not.toHaveBeenCalled();
      expect(hook.result.current.pendingConfirm).toMatchObject({ kind: 'transition', to: 'Ordered' });
      expect(ui.setTab).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
    });

    it('#3859 sets the supplier first, then records the order', async () => {
      const { hook, transition } = setup(NO_SUPPLIER);
      const setSupplier = vi.fn().mockResolvedValue(undefined);
      act(() => hook.result.current.onActionClick(order));
      await act(() => hook.result.current.recordOrder(setSupplier));
      expect(setSupplier.mock.invocationCallOrder[0]).toBeLessThan(transition.mock.invocationCallOrder[0]);
      expect(hook.result.current.pendingConfirm).toBeNull();
    });

    it('#3859 records no order when the supplier cannot be set', async () => {
      const { hook, ui, transition } = setup(NO_SUPPLIER);
      act(() => hook.result.current.onActionClick(order));
      await act(() => hook.result.current.recordOrder(vi.fn().mockRejectedValue(new Error('boom'))));
      expect(transition).not.toHaveBeenCalled();
      expect(hook.result.current).toMatchObject({ supplierSaved: false, confirmInFlight: false, pendingConfirm: { to: 'Ordered' } });
      expect(ui.setMutationError).toHaveBeenLastCalledWith(expect.any(String));
    });

    it('#3859 when another person set a supplier meanwhile, it records nothing, reads the purchase again and says so', async () => {
      const { hook, ui, transition } = setup(NO_SUPPLIER);
      act(() => hook.result.current.onActionClick(order));
      await act(() => hook.result.current.recordOrder(vi.fn().mockRejectedValue(Object.assign(new Error('x'), { code: 'VENDOR_ALREADY_SET' }))));
      expect(transition).not.toHaveBeenCalled();
      expect(ui.refresh).toHaveBeenCalledOnce();
      expect(ui.setMutationError).toHaveBeenLastCalledWith(expect.stringContaining('already'));
      expect(hook.result.current.pendingConfirm).toMatchObject({ to: 'Ordered' });
    });

    it('#3859 when the order fails after the supplier was set, the supplier counts as set and the step stays open with the reason', async () => {
      const { hook, ui, transition } = setup(NO_SUPPLIER);
      transition.mockRejectedValueOnce(new Error('boom'));
      act(() => hook.result.current.onActionClick(order));
      await act(() => hook.result.current.recordOrder(vi.fn().mockResolvedValue(undefined)));
      expect(hook.result.current).toMatchObject({ supplierSaved: true, confirmInFlight: false, pendingConfirm: { to: 'Ordered' } });
      expect(ui.setMutationError).toHaveBeenLastCalledWith(expect.any(String));
    });

    it('when the database refuses an order for a missing supplier, the step stays open, reads the purchase again and never shows the code', async () => {
      const { hook, ui, transition } = setup(WITH_SUPPLIER);
      transition.mockRejectedValueOnce(Object.assign(new Error('ORDER_NEEDS_SUPPLIER: choose the supplier before the order is recorded'), { code: '23514' }));
      act(() => hook.result.current.onActionClick(order));
      await act(() => hook.result.current.recordOrder());
      expect(hook.result.current).toMatchObject({ supplierSaved: false, pendingConfirm: { to: 'Ordered' } });
      expect(ui.refresh).toHaveBeenCalledOnce();
      expect(JSON.stringify([toast.mock.calls, ui.setMutationError.mock.calls])).not.toContain('ORDER_NEEDS_SUPPLIER');
    });
  });
});
