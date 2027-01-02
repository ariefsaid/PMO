import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ role: 'Finance', fast: [] as unknown[], detail: {} as Record<string, unknown>, rate: { pphType: 'pph23', pphRate: 2 } as unknown, save: vi.fn(), asked: vi.fn(), pending: false, error: false }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.role !== 'Engineer' }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: h.detail }) }));
vi.mock('@/src/hooks/useVendorTaxDefault', () => ({ useVendorTaxDefault: () => h.rate }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  useFastTrackBills: (enabled: boolean) => { h.asked(enabled); return { data: enabled && !h.pending && !h.error ? h.fast : undefined, isPending: h.pending, isError: h.error, refetch: vi.fn() }; },
  usePaymentRequestMutations: () => ({ setFirstPaymentTax: { mutateAsync: h.save } }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
import { ToastProvider } from '@/src/components/blocks/Toast';
import { RecordCaptureForm } from '@/pages/procurement/RecordCaptureForm';
import { useStepStore, paidStepTaxKey, paymentTaxKey, useSharePaymentBill, useStepReason } from '../steps/stepEntry';
import { draw } from '../steps/testWrap';
import { FastTrackLabel } from './FastTrackLabel';
import { MarkPaidBody } from './MarkPaidBody';
import { TaxChooser } from './TaxChooser';

vi.mock('@/src/hooks/useOrgFeatures', () => ({ useOrgFeatures: () => ({ data: { procurement: true }, isLoading: false, isError: false, refetch: vi.fn() }) }));

const bill = (id: string, extra: object = {}) => ({ id, procurement_id: 'p', payment_request_id: `r-${id}`, reference_number: `N-${id}`, vi_number: `VI-${id}`, amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 110_000, withheld_amount: 0, withheld_pph_type: null, voided_at: null, invoice_date: '2026-01-02', ...extra });
const fastBill = (id: string, tax_confirmed = false) => ({ invoice_id: id, procurement_id: 'p', request_id: `r-${id}`, number: `N-${id}`, tax_confirmed, estimated_withheld: 20_000, estimated_withheld_type: 'pph23' });
let collectStepEntries: ReturnType<typeof useStepStore>['collectStepEntries'];
const Collect = () => { collectStepEntries = useStepStore().collectStepEntries; return null; };
const create = vi.fn();
const use = (invoices: unknown[], payments: unknown[] = []) => { h.detail = { id: 'p', vendor_id: 'v', currency: 'IDR', invoices, payments }; };
const form = (invoiceId: string | null = 'b1') => draw(<ToastProvider>
  <TaxChooser procurementId="p" invoiceId={invoiceId} />
  <RecordCaptureForm kind="payment" currency="IDR" invoices={h.detail.invoices as never} payments={h.detail.payments as never} onCreate={create} onClose={vi.fn()} />
</ToastProvider>);
const saveButton = () => screen.getByTestId('payment-save-btn') as HTMLButtonElement;
const amountNow = () => screen.getByLabelText(/Amount paid now/) as HTMLInputElement;

beforeEach(() => { vi.clearAllMocks(); h.role = 'Finance'; h.pending = false; h.error = false; h.rate = { pphType: 'pph23', pphRate: 2 }; h.fast = [fastBill('b1')]; use([bill('b1')]); h.save.mockResolvedValue(undefined); create.mockResolvedValue(undefined); });

describe('the tax at the first payment of a fast track bill', () => {
  it('chooses nothing, shows the rate of the supplier, and keeps the save inactive with its reason', () => {
    form();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.getByText(/Supplier rate: PPh 23, 2%/)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
    expect(saveButton()).toHaveAccessibleDescription('Choose the withheld tax');
    expect(screen.queryByLabelText(/Amount paid now/)).not.toBeInTheDocument();
  });
  it('fills the amount with what the supplier receives, saves the tax first and then the payment', async () => {
    form();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(amountNow().value.replace(/\D/g, '')).toBe('1090000');
    await userEvent.type(screen.getByLabelText(/Bank reference/), 'TRF-1');
    await userEvent.click(saveButton());
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(h.save).toHaveBeenCalledWith({ invoiceId: 'b1', withheldType: 'pph23', withheldAmount: 20_000 });
    expect(h.save.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0]);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ invoiceId: 'b1', amount: 1_090_000, referenceNumber: 'TRF-1' }));
  });
  it('fills the withheld amount when the supplier rate arrives after the choice', async () => {
    h.rate = null;
    const Late = () => { const [, draw] = React.useReducer((n: number) => n + 1, 0); return <><button onClick={draw}>rate arrives</button><TaxChooser procurementId="p" invoiceId="b1" /></>; };
    draw(<Late />);
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(screen.getByLabelText(/Withheld amount/)).toHaveValue('');
    h.rate = { pphType: 'pph23', pphRate: 2 };
    await userEvent.click(screen.getByRole('button', { name: 'rate arrives' }));
    expect((screen.getByLabelText(/Withheld amount/) as HTMLInputElement).value.replace(/\D/g, '')).toBe('20000');
  });
  it('a lower amount that the person typed stays when the tax changes', async () => {
    form();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    fireEvent.change(amountNow(), { target: { value: '500000' } });
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(amountNow().value.replace(/\D/g, '')).toBe('500000');
  });
  it('a supplier without a rate starts with an empty tax amount, and a tax above the invoice is refused', async () => {
    h.rate = null;
    form();
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 4(2)' }));
    expect(screen.getByText(/This supplier has no rate for it yet/)).toBeInTheDocument();
    expect(saveButton()).toHaveAccessibleDescription('Fill in the withheld amount');
    fireEvent.change(screen.getByLabelText(/Withheld amount/), { target: { value: '2000000' } });
    expect(screen.getByText('The withheld tax cannot be more than the invoice.')).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });
  it('a refused tax records no payment', async () => {
    h.save.mockRejectedValue(Object.assign(new Error('PR_PAYER_APPROVER: refused'), { code: '42501' }));
    form();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await userEvent.type(screen.getByLabelText(/Bank reference/), 'TRF-1');
    await userEvent.click(saveButton());
    await screen.findByTestId('record-capture-error');
    expect(create).not.toHaveBeenCalled();
  });
  it('the amount and the bank reference are required', async () => {
    form();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await userEvent.click(saveButton());
    expect(screen.getByText('Fill in the bank reference.')).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
  });
  it('waits while it is not known whether the bill came by the fast track', () => {
    h.pending = true;
    form();
    expect(saveButton()).toBeDisabled();
  });
});

describe('a bill whose tax is decided', () => {
  it('from the normal steps shows the tax as text and no choice', () => {
    h.fast = [];
    use([bill('b1', { withheld_amount: 20_000, withheld_pph_type: 'pph23' })]);
    form();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByText('Tax withheld, PPh 23')).toBeInTheDocument();
    expect(amountNow().value.replace(/\D/g, '')).toBe('1090000');
    expect(saveButton()).toBeEnabled();
  });
  it('with an earlier payment shows what was paid and what remains for the supplier', () => {
    h.fast = [fastBill('b1', true)];
    use([bill('b1', { withheld_amount: 20_000, withheld_pph_type: 'pph23' })], [{ id: 'y', invoice_id: 'b1', amount: 300_000, status: 'Paid', date: '2026-01-09' }]);
    form();
    expect(screen.getByText('Already paid')).toBeInTheDocument();
    expect(screen.getByText(/^recorded .*Jan/)).toBeInTheDocument();
    expect(screen.getByText('Left for the supplier')).toBeInTheDocument();
    expect(amountNow().value.replace(/\D/g, '')).toBe('790000');
  });
});

describe('a purchase with more bills', () => {
  it('follows the bill that the payment form names', async () => {
    h.fast = [fastBill('b2')];
    use([bill('b1', { payment_request_id: null }), bill('b2')]);
    form(null);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: /Links to invoice/i }));
    await userEvent.click(await screen.findByRole('option', { name: /N-b2/ }));
    expect(screen.getByRole('radio', { name: 'PPh 23' })).toBeInTheDocument();
  });
  it('without a form asks the tax of every fast track bill that has none, and saves each', async () => {
    h.fast = [fastBill('b1'), fastBill('b2')];
    use([bill('b1'), bill('b2')]);
    const Reason = () => <p data-testid="reason">{useStepReason(paymentTaxKey('p')) ?? 'none'}</p>;
    draw(<><Collect /><TaxChooser procurementId="p" invoiceId={null} /><Reason /></>);
    const none = screen.getAllByRole('radio', { name: 'None' });
    expect(none).toHaveLength(2);
    await userEvent.click(none[0]);
    expect(screen.getByTestId('reason')).toHaveTextContent('Choose the withheld tax');
    await userEvent.click(none[1]);
    expect(screen.getByTestId('reason')).toHaveTextContent('none');
    await act(async () => { await collectStepEntries(paymentTaxKey('p')); });
    expect(h.save.mock.calls.map(([input]) => input.invoiceId)).toEqual(['b1', 'b2']);
  });
});

describe('the Paid step of a purchase', () => {
  const payment = (invoice_id: string | null, status: string) => ({ id: `y-${invoice_id}-${status}`, invoice_id, amount: 500_000, status });
  const Reason = () => <p data-testid="reason">{useStepReason(paidStepTaxKey('p')) ?? 'none'}</p>;
  const paidStep = (invoiceId: string | null = null) => draw(<><Collect /><TaxChooser procurementId="p" invoiceId={invoiceId} paidStep /><Reason /></>);
  beforeEach(() => use([bill('b1', { payment_request_id: null }), bill('b2')]));

  it('asks no tax of a bill that this person may not pay, so the direct bill can be paid', () => {
    h.fast = [{ ...fastBill('b2'), may_choose_tax: false }];
    paidStep();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByTestId('reason')).toHaveTextContent('none');
  });
  it('asks the tax of a bill that it pays and that this person may pay, and saves it', async () => {
    h.fast = [{ ...fastBill('b2'), may_choose_tax: true }];
    paidStep();
    expect(screen.getByTestId('reason')).toHaveTextContent('Choose the withheld tax');
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await act(async () => { await collectStepEntries(paidStepTaxKey('p')); });
    expect(h.save).toHaveBeenCalledWith({ invoiceId: 'b2', withheldType: null, withheldAmount: 0 });
  });
  it.each([
    ['only the direct bill has a planned payment', [payment('b1', 'Scheduled')], 0],
    ['the planned payment covers the whole purchase', [payment(null, 'Scheduled')], 1],
    ['every payment is made', [payment('b1', 'Paid')], 0],
  ])('pays the planned payments when the purchase has payments: %s', (_name, payments, groups) => {
    h.fast = [fastBill('b2')];
    use([bill('b1', { payment_request_id: null }), bill('b2')], payments);
    paidStep();
    expect(screen.queryAllByRole('radiogroup')).toHaveLength(groups);
  });
  it('does not wait for the tax of the bill that an open payment form names', () => {
    use([bill('b1', { payment_request_id: null }), bill('b2')], [payment('b1', 'Scheduled')]);
    h.fast = [fastBill('b2')];
    const Form = () => { useSharePaymentBill('p', 'b2'); return <TaxChooser procurementId="p" invoiceId={null} />; };
    draw(<><Form /><TaxChooser procurementId="p" invoiceId={null} paidStep /><Reason /></>);
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1);
    expect(screen.getByTestId('reason')).toHaveTextContent('none');
  });
});

describe('the payment form of a bill that this person may not pay', () => {
  it('asks no tax and shows none as decided', () => {
    h.fast = [{ ...fastBill('b1'), may_choose_tax: false }];
    form();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByText('Withheld tax')).not.toBeInTheDocument();
  });
});

describe('a payment without a request', () => {
  it('stays as it is, and a role that may not read the fast track does not ask for it', () => {
    h.role = 'Engineer';
    use([bill('b1', { payment_request_id: null })]);
    form();
    expect(screen.getByLabelText(/Amount \(optional\)/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(h.asked).not.toHaveBeenCalledWith(true);
  });
});

describe('FastTrackLabel', () => {
  it('marks the purchase, leaves the estimate to the row, and marks nothing on another purchase', () => {
    const { unmount } = draw(<FastTrackLabel procurementId="p" />);
    expect(screen.getByText('Fast track')).toBeInTheDocument();
    expect(screen.queryByText('Estimated')).not.toBeInTheDocument();
    unmount();
    draw(<FastTrackLabel procurementId="other" />);
    expect(screen.queryByText('Fast track')).not.toBeInTheDocument();
  });
  it('stays when the tax is chosen', () => {
    h.fast = [fastBill('b1', true)];
    draw(<FastTrackLabel procurementId="p" />);
    expect(screen.getByText('Fast track')).toBeInTheDocument();
  });
});

describe('the text of Mark as Paid', () => {
  const confirm = (invoiceId: string | null = 'b1') => draw(<><div data-testid="body"><MarkPaidBody purchase={h.detail as never} /></div><TaxChooser procurementId="p" invoiceId={invoiceId} paidStep /></>);
  const body = () => screen.getByTestId('body').textContent?.replace(/\u00a0/g, ' ');
  it('names no amount before the tax is chosen, and then what the supplier receives', async () => {
    confirm();
    expect(body()).toBe('Choose the withheld tax. It decides the amount that the supplier receives.');
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(body()).toBe('Record IDR 1,090,000 as paid? This records payment evidence; it does not transfer funds.');
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(body()).toContain('Record IDR 1,110,000 as paid?');
  });
  it('adds the bills of one purchase, each with its own tax', async () => {
    h.fast = [fastBill('b1'), fastBill('b2', true)];
    use([bill('b1'), bill('b2', { withheld_amount: 15_000 })]);
    confirm(null);
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(body()).toContain('Record IDR 2,185,000 as paid?');
  });
  it('a purchase without a payment request names the amount at once', () => {
    use([bill('b1', { payment_request_id: null, withheld_amount: 20_000 })]);
    confirm();
    expect(body()).toContain('Record IDR 1,090,000 as paid?');
  });
});
