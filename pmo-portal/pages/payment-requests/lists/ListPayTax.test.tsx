import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, line, mutationSpies, refusal, shownAlert } from './paymentLists.testkit';

// The real tax chooser inside the payment form of a list line: only the server is replaced.
const calls = vi.hoisted(() => ({
  m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, confirmed: false, purchase: undefined as object | undefined, saveTax: vi.fn(), refetch: vi.fn(),
}));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentListMutations: () => calls.m, usePaymentList: () => ({ refetch: calls.refetch }), paymentListKeys: { all: () => ['payment-lists'] },
  useFastTrackBills: () => ({ data: [{ invoice_id: 'b1', procurement_id: 'p1', request_id: 'r', number: 'PP-1', tax_confirmed: calls.confirmed, estimated_withheld: null, estimated_withheld_type: null }], isPending: false, isError: false }),
  usePaymentRequestMutations: () => ({ setFirstPaymentTax: { mutateAsync: calls.saveTax } }),
}));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: calls.purchase }) }));
vi.mock('@/src/hooks/useVendorTaxDefault', () => ({ useVendorTaxDefault: () => ({ pphType: 'pph23', pphRate: 2 }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'maya', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-12' }));
import { ListPay } from './ListPay';

const purchase = { id: 'p1', vendor_id: 'v', currency: 'IDR', payments: [], invoices: [{ id: 'b1', procurement_id: 'p1', payment_request_id: 'r', reference_number: 'N-1', vi_number: 'VI-1', amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 110_000, withheld_amount: 0, withheld_pph_type: null, voided_at: null, invoice_date: '2026-11-01' }] };
const unchosen = () => detail('ready', [line(1, { decision: 'pay', open_amount: 1_110_000, pay_refusal: 'PR_TAX_NOT_CHOSEN' })]);
const tree = (d: ReturnType<typeof detail>) => <QueryClientProvider client={new QueryClient()}><MemoryRouter><ToastProvider><ListPay detail={d} /></ToastProvider></MemoryRouter></QueryClientProvider>;
const save = () => screen.getByRole('button', { name: 'Save payment' });
const amount = () => (screen.getByRole('textbox', { name: /^Amount/ }) as HTMLInputElement).value.replace(/\D/g, '');
const show = async () => { const view = render(tree(unchosen())); await userEvent.click(screen.getByRole('button', { name: 'Record payment of Bill 1' })); return view; };
beforeEach(() => { vi.clearAllMocks(); calls.m = mutationSpies(); calls.confirmed = false; calls.purchase = purchase; calls.saveTax.mockResolvedValue(undefined); calls.refetch.mockResolvedValue({ data: undefined }); });

describe('the payment of a fast track line', () => {
  it('saves the chosen tax first and then the payment, with one Save', async () => {
    await show();
    expect(save()).toBeDisabled();
    expect(save()).toHaveAccessibleDescription('Choose the withheld tax');
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    expect(amount()).toBe('1090000');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(save());
    await waitFor(() => expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'l1', date: '2026-11-12', reference: 'TRF-1', amount: 1_090_000, openAmount: 1_090_000 })));
    expect(calls.saveTax).toHaveBeenCalledWith({ invoiceId: 'b1', withheldType: 'pph23', withheldAmount: 20_000 });
    expect(calls.saveTax.mock.invocationCallOrder[0]).toBeLessThan(calls.m.recordPayment.mutateAsync.mock.invocationCallOrder[0]);
  });

  it('offers no Save while the purchase is not read yet', async () => {
    calls.purchase = undefined;
    await show();
    expect(save()).toBeDisabled();
  });

  it('records no payment when the tax is refused', async () => {
    calls.saveTax.mockRejectedValue(refusal('PR_PAYER_APPROVER'));
    await show();
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(save());
    expect(await shownAlert()).toHaveTextContent('The payment is not recorded');
    expect(calls.m.recordPayment.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps the choice open after a refused payment, and takes the tax off the amount once', async () => {
    const view = await show();
    calls.m.recordPayment.mutateAsync.mockRejectedValueOnce(refusal('PR_ABOVE_APPROVED'));
    // The tax is stored now, so the read answers the open amount without it.
    calls.refetch.mockImplementation(async () => { calls.confirmed = true; const now = detail('ready', [line(1, { decision: 'pay', open_amount: 1_090_000 })]); view.rerender(tree(now)); return { data: now }; });
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(save());
    await shownAlert();
    expect(amount()).toBe('1090000');
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(amount()).toBe('1110000');
    await userEvent.click(save());
    await waitFor(() => expect(calls.m.recordPayment.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1_110_000, openAmount: 1_110_000 })));
    expect(calls.saveTax).toHaveBeenLastCalledWith({ invoiceId: 'b1', withheldType: null, withheldAmount: 0 });
  });

  it('follows the stored line when the decided amount is lower than the bill', async () => {
    const view = await show();
    calls.m.recordPayment.mutateAsync.mockRejectedValueOnce(refusal('PR_LIST_CHANGED', { open_amount: '1110000' }));
    // The bill grew after the decision: also with the tax taken off, the whole decided amount is open.
    calls.refetch.mockImplementation(async () => { calls.confirmed = true; const now = detail('ready', [line(1, { decision: 'pay', open_amount: 1_110_000 })]); view.rerender(tree(now)); return { data: now }; });
    await userEvent.click(screen.getByRole('radio', { name: 'PPh 23' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(save());
    await shownAlert();
    expect(amount()).toBe('1110000');
    await userEvent.click(save());
    await waitFor(() => expect(calls.m.recordPayment.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ amount: 1_110_000, openAmount: 1_110_000 })));
  });
});
