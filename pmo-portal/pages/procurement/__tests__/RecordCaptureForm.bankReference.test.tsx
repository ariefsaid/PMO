import { StepEntryProvider } from '@/pages/payment-requests/steps/stepEntry';
/**
 * #3864: the supplier payment form calls its reference a bank reference, and a picked PMO bill starts the amount at what
 * it still owes with its tax. The saved reference is the one typed: nothing about how it is stored changes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => undefined };
});
vi.mock('@/src/hooks/useOrgFeatures', () => ({
  useOrgFeatures: () => ({ data: { procurement: true, procurement_full: true }, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
}));

import { render as rtlRender, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { RecordCaptureForm } from '../RecordCaptureForm';
import type { ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import { pickCombobox } from '@/src/test/pickCombobox';

const BILL = {
  id: 'inv-1', vi_number: 'VI-0231', reference_number: 'B-231', invoice_date: '2026-12-28',
  amount: 2_100_000, tax_treatment: 'exclusive', tax_amount: 231_000, voided_at: null, erp_outstanding_amount: null,
} as unknown as ProcurementInvoiceRow;

function renderPayment(payments?: { invoice_id: string | null; amount: number; status: string }[]) {
  const onCreate = vi.fn().mockResolvedValue(undefined);
  render(
    <FinanceI18nTestProvider>
      <ToastProvider>
        <RecordCaptureForm kind="payment" invoices={[BILL]} payments={payments} onCreate={onCreate} onClose={vi.fn()} />
      </ToastProvider>
    </FinanceI18nTestProvider>,
  );
  return onCreate;
}

describe('RecordCaptureForm: supplier payment (#3864)', () => {
  beforeEach(async () => {
    await financeTestI18nReady;
    await financeTestI18n.changeLanguage('en');
  });

  it('labels the reference a bank reference and hints a transfer number', () => {
    renderPayment();
    expect(screen.getByLabelText(/Bank reference/)).toHaveAttribute('maxlength', '64');
    expect(screen.getByLabelText(/Bank reference/)).toHaveAttribute('placeholder', 'e.g. transfer number 20261229-0457');
    expect(screen.queryByText(/External ref/)).not.toBeInTheDocument();
  });

  it('starts the amount at the picked bill with its tax', async () => {
    renderPayment([]);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    expect(screen.getByTestId('payment-amount-input')).toHaveValue('2,331,000');
  });

  it('starts the amount after a part payment at what is still owed with tax', async () => {
    renderPayment([{ invoice_id: 'inv-1', amount: 1_000_000, status: 'Paid' }]);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    expect(screen.getByTestId('payment-amount-input')).toHaveValue('1,331,000');
  });

  it('the person can still change the amount', async () => {
    renderPayment([]);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    const amount = screen.getByTestId('payment-amount-input');
    await userEvent.clear(amount);
    await userEvent.type(amount, '500000');
    expect(amount).toHaveValue('500,000');
  });
});

const render = ((ui: Parameters<typeof rtlRender>[0], options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(ui, { ...options, wrapper: StepEntryProvider })) as typeof rtlRender;
