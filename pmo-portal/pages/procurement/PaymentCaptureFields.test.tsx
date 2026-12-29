import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PaymentCaptureFields } from './PaymentCaptureFields';
import { pickCombobox } from '@/src/test/pickCombobox';

const invoices = [
  { id: 'inv-1', reference_number: 'B-1', vi_number: 'VI-1', invoice_date: '2026-01-02', erp_outstanding_amount: '1090000' },
  { id: 'inv-2', reference_number: 'B-2', vi_number: 'VI-2', invoice_date: '2026-01-03', erp_outstanding_amount: null },
] as never;

const setup = (paymentBillRequired: boolean) => {
  const onSelect = vi.fn();
  const onOutstandingAmount = vi.fn();
  render(<PaymentCaptureFields formId="f" invoices={invoices} paymentBillRequired={paymentBillRequired} odooProcurement={false}
    invoiceId="" billError={undefined} onSelect={onSelect} onOutstandingAmount={onOutstandingAmount} />);
  return { onSelect, onOutstandingAmount };
};

describe('PaymentCaptureFields', () => {
  it('defaults the amount to the bill outstanding when the bill is required (flipped org)', async () => {
    const { onSelect, onOutstandingAmount } = setup(true);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    expect(onSelect).toHaveBeenCalledWith('inv-1');
    expect(onOutstandingAmount).toHaveBeenCalledTimes(1);
    expect(onOutstandingAmount.mock.calls[0][0]).toMatch(/1.?090.?000/);
  });

  it('#3864 starts the amount at the bill\'s unpaid amount with tax when the screen gives one', async () => {
    const onSelect = vi.fn();
    const onOutstandingAmount = vi.fn();
    render(<PaymentCaptureFields formId="f" invoices={invoices} paymentBillRequired={false} odooProcurement={false}
      invoiceId="" billError={undefined} onSelect={onSelect} onOutstandingAmount={onOutstandingAmount}
      billUnpaid={(id) => (id === 'inv-2' ? 2_331_000 : null)} />);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }), /B-2/);
    expect(onOutstandingAmount).toHaveBeenCalledTimes(1);
    expect(onOutstandingAmount.mock.calls[0][0]).toMatch(/2.?331.?000/);
  });

  it('#3864 leaves the amount alone when the bill\'s unpaid amount is not known', async () => {
    const onOutstandingAmount = vi.fn();
    render(<PaymentCaptureFields formId="f" invoices={invoices} paymentBillRequired={false} odooProcurement={false}
      invoiceId="" billError={undefined} onSelect={vi.fn()} onOutstandingAmount={onOutstandingAmount} billUnpaid={() => null} />);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    expect(onOutstandingAmount).not.toHaveBeenCalled();
  });

  it('does not touch the amount on a native org, and when the bill has no outstanding', async () => {
    const native = setup(false);
    await pickCombobox(userEvent, screen.getByRole('combobox', { name: /Links to invoice/i }));
    expect(native.onSelect).toHaveBeenCalledWith('inv-1');
    expect(native.onOutstandingAmount).not.toHaveBeenCalled();
  });
});
