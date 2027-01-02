import { StepEntryProvider } from '@/pages/payment-requests/steps/stepEntry';
/**
 * #910 (FR-VPAY-010, AC-VPAY-006) — on a flipped org the payment capture asks only for what PMO
 * owns: the bill (REQUIRED — DD-VPAY-3), the amount (defaulting to the bill's mirrored ERP
 * outstanding — DD-VPAY-10), the date and the optional PMO-side reference. It never offers a status
 * select (DD-VPAY-8: `{Pending,Processed,Cleared}` are illegal against the `('Scheduled','Paid')`
 * CHECK — every native form capture from this form fails today, 0178) and never asks for facts the
 * dispatch drops. On a PMO-native org the form is unchanged except that it submits `status: null`
 * (the native RPC coalesces `Scheduled`).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

// The real dispatch client runs; only the transport is stubbed (the edge function's 409 body).
const h = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/src/lib/supabase/client', async (orig) => {
  const actual = (await orig()) as { supabase: { functions: unknown } };
  return { ...actual, supabase: { ...actual.supabase, functions: { invoke: h.invoke } } };
});

// The org-tax read is unrelated to this kind; stub it like the groupRef/taxTemplate specs do.
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => undefined };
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

import { render as rtlRender, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { RecordCaptureForm, type CreatePaymentInput } from '../RecordCaptureForm';
import type { ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import { clearOwnershipCache, setTaskOwnership } from '@/src/lib/adapterSeam/ownershipCache';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import { formatMoneyInputValue } from '@/src/lib/format';
import { dispatchDomainCommand } from '@/src/lib/adapterSeam/dispatchClient';
import { pickCombobox } from '@/src/test/pickCombobox';

afterEach(() => clearOwnershipCache());

const BILL: ProcurementInvoiceRow = {
  id: 'inv-1',
  vi_number: 'ACC-PINV-2026-00910',
  erp_outstanding_amount: 1090000,
} as unknown as ProcurementInvoiceRow;

function renderPayment(
  invoices: ProcurementInvoiceRow[] = [BILL],
  invoiceIdentityContext = { state: 'ready' as const, caseTitle: 'Harbor bridge', projectName: 'North pier', pmoProjectNumber: 'PMO-26-0042' },
) {
  const onCreate = vi.fn().mockResolvedValue(undefined);
  render(
    <FinanceI18nTestProvider>
      <ToastProvider>
        <RecordCaptureForm kind="payment" invoices={invoices} invoiceIdentityContext={invoiceIdentityContext} onCreate={onCreate} onClose={vi.fn()} />
      </ToastProvider>
    </FinanceI18nTestProvider>,
  );
  return onCreate;
}

describe('RecordCaptureForm — payment capture on a FLIPPED org (#910)', () => {
  beforeEach(async () => {
    await financeTestI18nReady;
    await financeTestI18n.changeLanguage('en');
    setTaskOwnership([{ domain: 'procurement', externalTier: 'erpnext' }]);
  });

  it('no status select is offered (DD-VPAY-8)', () => {
    renderPayment();
    expect(screen.queryByTestId('payment-status-select')).not.toBeInTheDocument();
  });

  it('selecting the bill prefills the amount with its ERP outstanding 1,090,000 (DD-VPAY-10)', async () => {
    renderPayment();
    expect((screen.getByTestId('payment-amount-input') as HTMLInputElement).value).toBe('');
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    expect((screen.getByTestId('payment-amount-input') as HTMLInputElement).value).toBe(formatMoneyInputValue(1090000));
  });

  it('shows the required-bill error in Indonesian', async () => {
    await financeTestI18n.changeLanguage('id');
    renderPayment();
    await userEvent.type(screen.getByTestId('payment-amount-input'), '1090000');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    expect(await screen.findByText('Pilih invoice supplier yang ditutup oleh pembayaran ini.')).toBeInTheDocument();
  });

  it('prefills and submits the exact outstanding amount in Indonesian number format', async () => {
    await financeTestI18n.changeLanguage('id');
    const onCreate = renderPayment();
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    expect(screen.getByTestId('payment-amount-input')).toHaveValue(formatMoneyInputValue(1090000));
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 1090000 })));
  });

  it('submitting without a bill is refused locally — no dispatch call (DD-VPAY-3)', async () => {
    const onCreate = renderPayment();
    await userEvent.type(screen.getByTestId('payment-amount-input'), '1090000');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('submitting with the bill dispatches the defaulted amount (the user accepts the prefill)', async () => {
    const onCreate = renderPayment();
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    const input = onCreate.mock.calls[0][0] as CreatePaymentInput;
    expect(input).toMatchObject({ invoiceId: 'inv-1', amount: 1090000, status: null });
  });

  it.each([
    ['en', 'A payment for this bill is already in progress. Wait for it to finish before paying again.'],
    ['id', 'Pembayaran untuk tagihan ini sedang berlangsung. Tunggu hingga selesai sebelum membayar lagi.'],
  ] as const)('explains a per-bill payment conflict in %s', async (locale, message) => {
    await financeTestI18n.changeLanguage(locale);
    const onCreate = renderPayment();
    h.invoke.mockResolvedValueOnce({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { clone: () => ({ json: async () => ({ error: 'payment-in-flight-for-bill', message: 'A payment for this bill is already in progress. Wait for it to finish' }) }) },
      },
    });
    onCreate.mockImplementationOnce(() => dispatchDomainCommand('procurement', 'create', { id: 'pay-1' }, { idempotencyKey: 'k1' }));
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    expect(await within(await screen.findByTestId('record-capture-error')).getByText(locale === 'en' ? 'Payment already in progress' : 'Pembayaran sedang berlangsung')).toBeInTheDocument();
    expect(await within(screen.getByTestId('record-capture-error')).getByText(message)).toBeInTheDocument();
  });

  it('the optional PMO-side reference still rides along (OQ-VPAY-4: PMO-side only, the dispatch drops it)', async () => {
    const onCreate = renderPayment();
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    await userEvent.type(screen.getByTestId('payment-ref-input'), 'BANK-MEMO-1');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).toMatchObject({ referenceNumber: 'BANK-MEMO-1' });
  });

  it.each(['en', 'id'] as const)('AC-UXT-003 payment invoice options carry recognizable context in %s and submit the immutable id', async (locale) => {
    await financeTestI18n.changeLanguage(locale);
    const invoices = [
      { ...BILL, id: 'inv-alpha', reference_number: 'SUP-INV-A', vi_number: 'VI-910', invoice_date: '2026-10-02', erp_outstanding_amount: 1090000 },
      { ...BILL, id: 'inv-beta', reference_number: 'SUP-INV-B', vi_number: 'VI-911', invoice_date: '2026-10-03', erp_outstanding_amount: 720000 },
    ] as ProcurementInvoiceRow[];
    const onCreate = renderPayment(invoices);
    const trigger = screen.getAllByRole('combobox')[0];
    await userEvent.click(trigger);
    const options = await screen.findAllByRole('option');
    expect(options[0].textContent).toMatch(/SUP-INV-A/);
    expect(options[0].textContent).toMatch(/VI-910/);
    expect(options[0].textContent).toMatch(/Harbor bridge/);
    expect(options[0].textContent).toMatch(/North pier/);
    expect(options[0].textContent).toMatch(/PMO-26-0042/);
    expect(options[1].textContent).toMatch(/SUP-INV-B/);
    await userEvent.click(options[0]);
    if (locale === 'id') {
      expect(screen.getByLabelText('Tanggal')).toBeInTheDocument();
    }
    const selectedIdentity = screen.getByTestId('payment-selected-invoice-identity');
    expect(selectedIdentity).toHaveTextContent('SUP-INV-A');
    expect(selectedIdentity).toHaveTextContent('VI-910');
    expect(selectedIdentity).toHaveTextContent('Harbor bridge');
    expect(selectedIdentity).toHaveTextContent('North pier');
    expect(selectedIdentity).toHaveTextContent('PMO-26-0042');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: 'inv-alpha', amount: 1090000 })));
  });
});

describe('RecordCaptureForm — payment capture on a PMO-NATIVE org (#910 DD-VPAY-8)', () => {
  it('the form renders as today (minus the illegal status select) and submits status: null — never Pending', async () => {
    // Cold ownership map: PMO-owned.
    const onCreate = renderPayment();
    expect(screen.queryByTestId('payment-status-select')).not.toBeInTheDocument();
    await pickCombobox(userEvent, document.querySelector<HTMLElement>('[role="combobox"][id$="-invoice"]')!);
    await userEvent.type(screen.getByTestId('payment-amount-input'), '500');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    const input = onCreate.mock.calls[0][0] as CreatePaymentInput;
    expect(input.status).toBeNull();
    expect(input.amount).toBe(500);
  });

  it('a native org still treats the bill as OPTIONAL (nullable invoice_id settlement predecessor)', async () => {
    const onCreate = renderPayment();
    await userEvent.type(screen.getByTestId('payment-amount-input'), '500');
    await userEvent.click(screen.getByTestId('payment-save-btn'));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).toMatchObject({ invoiceId: null, amount: 500 });
  });
});

const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(ui, { ...options, wrapper: StepEntryProvider })) as typeof rtlRender;
