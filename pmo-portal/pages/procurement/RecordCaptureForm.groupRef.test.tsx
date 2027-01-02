import { StepEntryProvider } from '@/pages/payment-requests/steps/stepEntry';
/**
 * AC-EXT-001 (#769) — the capture form carries the parent group's number for PR / PO / vendor
 * invoice only, trimmed, and hands it to the create path as `externalRef`.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

// The VI branch of the form reads the org tax default; stub only that READ (as the grvi spec does).
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => 'exclusive' };
});
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({
    data: { procurement: true, procurement_full: true },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

import { render as rtlRender, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { RecordCaptureForm } from './RecordCaptureForm';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';

afterEach(() => clearOwnershipCache());

function renderForm(kind: React.ComponentProps<typeof RecordCaptureForm>['kind'], onStage?: () => void) {
  const onCreate = vi.fn().mockResolvedValue(undefined);
  render(
    <ToastProvider>
      <RecordCaptureForm kind={kind} onCreate={onCreate} onClose={vi.fn()} onStage={onStage} />
    </ToastProvider>,
  );
  return onCreate;
}

describe('AC-EXT-001 RecordCaptureForm group reference', () => {
  it('a purchase order passes the trimmed group ref as externalRef', async () => {
    const onCreate = renderForm('purchase_order');
    await userEvent.type(screen.getByTestId('purchase_order-group-ref-input'), '  PRO-0026100002 ');
    await userEvent.click(screen.getByTestId('purchase_order-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).toMatchObject({ externalRef: 'PRO-0026100002' });
  });

  it('an empty group ref sends no externalRef', async () => {
    const onCreate = renderForm('purchase_request');
    await userEvent.click(screen.getByTestId('purchase_request-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('externalRef');
  });

  it('RFQ and payment forms do not offer the field', () => {
    renderForm('rfq');
    expect(screen.queryByTestId('rfq-group-ref-input')).not.toBeInTheDocument();
  });

  it('the vendor-invoice branch stages the trimmed group ref as externalRef', async () => {
    const onStage = vi.fn();
    renderForm('vendor_invoice', onStage);
    await userEvent.type(screen.getByTestId('vendor_invoice-group-ref-input'), ' PRO-0026100002 ');
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'createVI', externalRef: 'PRO-0026100002' }),
    );
  });

  it('the vendor-invoice branch stages no externalRef when the field is empty', async () => {
    const onStage = vi.fn();
    renderForm('vendor_invoice', onStage);
    await userEvent.selectOptions(screen.getByTestId('vi-tax-treatment-select'), 'exclusive');
    await userEvent.type(screen.getByTestId('vi-tax-amount-input'), '0');
    await userEvent.click(screen.getByTestId('btn-save-vi'));
    expect(onStage).toHaveBeenCalledTimes(1);
    expect(onStage.mock.calls[0][0]).not.toHaveProperty('externalRef');
  });

  it.each(['purchase_request', 'purchase_order', 'vendor_invoice'] as const)(
    'an ERP-owned org is not asked for it on %s (the dispatched create would drop it)',
    (kind) => {
      setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
      renderForm(kind);
      expect(screen.queryByTestId(`${kind}-group-ref-input`)).not.toBeInTheDocument();
    },
  );

  it('a PMO-owned org is asked for it on each of the three kinds', () => {
    for (const kind of ['purchase_request', 'purchase_order', 'vendor_invoice'] as const) {
      const { unmount } = render(
        <ToastProvider>
          <RecordCaptureForm kind={kind} onCreate={vi.fn()} onClose={vi.fn()} />
        </ToastProvider>,
      );
      expect(screen.getByTestId(`${kind}-group-ref-input`)).toBeInTheDocument();
      unmount();
    }
  });
});

const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(ui, { ...options, wrapper: StepEntryProvider })) as typeof rtlRender;
