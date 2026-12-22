import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { openingFocusDone } from '@/test/openingFocus';
import { describe, expect, it, vi } from 'vitest';
import { SalesInvoiceDialogs } from './SalesInvoiceDialogs';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';

vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const invoice = { id: 'si1', si_number: 'SI-1', invoice_date: '2026-10-10', received_date: null, customer_name: 'Acme' } as unknown as SalesInvoiceRow;

function renderDialog(mutateAsync = vi.fn().mockResolvedValue(undefined)) {
  const idle = { isPending: false };
  const actions = {
    receiptTarget: invoice, setReceiptTarget: vi.fn(), setReceivedDate: { isPending: false, mutateAsync },
    cancelTarget: null, setCancelTarget: vi.fn(), cancelInvoice: idle, onCancelConfirm: vi.fn(),
    submitTarget: null, setSubmitTarget: vi.fn(), submitInvoice: idle, onSubmitConfirm: vi.fn(),
  } as unknown as Parameters<typeof SalesInvoiceDialogs>[0]['actions'];
  render(<SalesInvoiceDialogs actions={actions} submitFallback={() => 'x'} />);
  return mutateAsync;
}

describe('delivery date before the invoice date', () => {
  it('keeps Save on; a press shows the message at the field, focuses it and sends nothing', async () => {
    const send = renderDialog();
    await openingFocusDone();
    const field = screen.getByLabelText('Delivered');
    fireEvent.change(field, { target: { value: '2026-10-01' } });
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(send).not.toHaveBeenCalled();
    expect(field).toHaveAccessibleDescription(expect.stringContaining('Cannot be before the invoice date'));
    await waitFor(() => expect(field).toHaveFocus());
  });
});
