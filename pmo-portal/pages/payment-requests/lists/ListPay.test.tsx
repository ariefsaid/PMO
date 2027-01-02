import React, { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, line, mutationSpies, pages, refusal, shownAlert } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, fast: [] as object[], saveTax: vi.fn() }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentListMutations: () => calls.m, useFastTrackBills: () => ({ data: calls.fast }), usePaymentRequests: () => pages([]), paymentListKeys: { all: () => ['payment-lists'] },
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-12' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'maya', org_id: 'org-1' } }) }));
// The real chooser reads the purchase. This one keeps its choice with the payment form in the same way: a reason first, then an amount and a save.
vi.mock('../slots/TaxChooser', () => ({
  TaxChooser: ({ procurementId, invoiceId }: { procurementId: string; invoiceId: string }) => {
    const [tax, setTax] = useState<number | null>(null);
    useShareChosenTax(invoiceId, tax);
    useStepEntry(paymentTaxKey(procurementId), invoiceId, { reason: tax === null ? 'Choose the withheld tax' : null, before: () => calls.saveTax(invoiceId, tax) });
    return <div>Tax of {invoiceId}<button type="button" onClick={() => setTax(20)}>Withhold 20</button></div>;
  },
}));
import { paymentTaxKey, useShareChosenTax, useStepEntry } from '../steps/stepEntry';
import { ListPay } from './ListPay';

const pay = { decision: 'pay' } as const;
const ready = (lines = [line(1, pay), line(2, pay), line(3, { decision: 'not_now', comment: 'Next week', active: false })], over = {}) => detail('ready', lines, over);
const tree = (d: ReturnType<typeof ready>) => <QueryClientProvider client={new QueryClient()}><MemoryRouter><ToastProvider><ListPay detail={d} /></ToastProvider></MemoryRouter></QueryClientProvider>;
const show = (d = ready()) => render(tree(d));
const open = (bill: string) => userEvent.click(screen.getByRole('button', { name: `Record payment of ${bill}` }));
beforeEach(() => { calls.m = mutationSpies(); calls.fast = []; calls.saveTax.mockReset().mockResolvedValue(undefined); });

describe('paying a payment list', () => {
  it('keeps a paid line with its date and reference', () => {
    show(ready([line(1, { ...pay, open_amount: 0, paid_amount: 1000, paid_at: '2026-11-12T03:00:00Z', reference: 'TRF-88213' }), line(2, pay)]));
    const row = within(screen.getByTestId('list-line-l1'));
    expect(row.getByText(/^Paid 12 Nov/)).toBeInTheDocument();
    expect(row.getByText('Reference TRF-88213')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('total-paid')).toHaveTextContent('IDR 1,000');
    expect(screen.getByTestId('total-to-pay')).toHaveTextContent('IDR 2,000');
  });

  it('puts the postponed lines in their own group with the comment', () => {
    show();
    expect(screen.getByRole('button', { name: /Not now 1 bill/ })).toHaveAttribute('aria-expanded', 'true');
    expect(within(screen.getByTestId('list-line-l3')).getByText('Next week')).toBeInTheDocument();
  });

  it('records the payment with the open amount, today and the reference', async () => {
    show();
    await open('Bill 2');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalledWith({ lineId: 'l2', date: '2026-11-12', reference: 'TRF-1', amount: 2000 });
  });

  it('gives the next Record payment the focus after a save', async () => {
    show();
    await open('Bill 1');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Record payment of Bill 2' })).toHaveFocus());
  });

  it('gives the first wrong field the focus and sends nothing', async () => {
    show();
    await open('Bill 1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(screen.getByRole('textbox', { name: /Bank reference/ })).toHaveFocus();
    expect(screen.getByText('Enter the bank reference')).toBeInTheDocument();
    expect(calls.m.recordPayment.mutateAsync).not.toHaveBeenCalled();
  });

  it('refuses an amount above what is open on the bill', async () => {
    show();
    await open('Bill 1');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    const amount = screen.getByRole('textbox', { name: /Amount/ });
    await userEvent.clear(amount);
    await userEvent.type(amount, '1001');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(screen.getByText('At most IDR 1,000 is left on this bill')).toBeInTheDocument();
    expect(calls.m.recordPayment.mutateAsync).not.toHaveBeenCalled();
  });

  it('shows the reason of the day in the row and keeps what was typed', async () => {
    calls.m.recordPayment.mutateAsync.mockRejectedValue(refusal('PR_BILL_OVER_OPEN'));
    show();
    await open('Bill 1');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    const alert = await shownAlert();
    expect(alert).toHaveTextContent('The payment is not recorded');
    expect(alert).toHaveTextContent('What you typed is still here.');
    expect(screen.getByRole('textbox', { name: /Bank reference/ })).toHaveValue('TRF-1');
  });

  it('offers no payment to the person who approved the request, and says why', () => {
    show(ready([line(1, { ...pay, pay_refusal: 'PR_PAYER_APPROVER' })]));
    const row = within(screen.getByTestId('list-line-l1'));
    expect(row.getByText('You approved this request. Another Finance user records it.')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the paid and the remaining amount of a part payment', () => {
    show(ready([line(1, { ...pay, open_amount: 400, paid_amount: 600 })]));
    expect(within(screen.getByTestId('list-line-l1')).getByText('IDR 600 paid, IDR 400 left')).toBeInTheDocument();
  });

  it('asks the tax of a fast track bill before the payment', async () => {
    calls.fast = [{ invoice_id: 'b1', tax_confirmed: false }];
    show(ready([line(1, { ...pay, pay_refusal: 'PR_TAX_NOT_CHOSEN' })]));
    await open('Bill 1');
    expect(screen.getByText('Tax of b1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save payment' })).toHaveAccessibleDescription('Choose the withheld tax');
    expect(screen.queryByRole('textbox', { name: /Amount/ })).not.toBeInTheDocument();
  });

  it('after the choice fills the amount with what the supplier receives, and saves the tax before the payment', async () => {
    calls.fast = [{ invoice_id: 'b1', tax_confirmed: false }];
    show(ready([line(1, { ...pay, pay_refusal: 'PR_TAX_NOT_CHOSEN' })]));
    await open('Bill 1');
    await userEvent.click(screen.getByRole('button', { name: 'Withhold 20' }));
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('980');
    expect(screen.getByText('Paid to supplier IDR 980')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    await waitFor(() => expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalledWith({ lineId: 'l1', date: '2026-11-12', reference: 'TRF-1', amount: 980 }));
    expect(calls.saveTax).toHaveBeenCalledWith('b1', 20);
    expect(calls.saveTax.mock.invocationCallOrder[0]).toBeLessThan(calls.m.recordPayment.mutateAsync.mock.invocationCallOrder[0]);
  });

  it('a refused tax records no payment, and a refused payment leaves the tax open to correct', async () => {
    calls.fast = [{ invoice_id: 'b1', tax_confirmed: false }];
    calls.saveTax.mockRejectedValueOnce(refusal('PR_PAYER_APPROVER'));
    calls.m.recordPayment.mutateAsync.mockRejectedValue(refusal('PR_BILL_OVER_OPEN'));
    const taxed = (over = {}) => ready([line(1, { ...pay, ...over })]);
    const view = show(taxed({ pay_refusal: 'PR_TAX_NOT_CHOSEN' }));
    await open('Bill 1');
    await userEvent.click(screen.getByRole('button', { name: 'Withhold 20' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    await shownAlert();
    expect(calls.m.recordPayment.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    await waitFor(() => expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalled());
    // The tax is saved now, so the next read of the list has the smaller open amount and no refusal.
    view.rerender(tree(taxed({ open_amount: 980 })));
    expect(screen.getByText('Tax of b1')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('980');
  });

  it('names the held bill when its purchase refuses the payment, with a link to the match', async () => {
    calls.m.recordPayment.mutateAsync.mockRejectedValue(Object.assign(new Error('a vendor bill on this purchase is held'), { code: '42501' }));
    show(ready([line(1, { ...pay, procurement_id: 'p', hold: 'held', invoice_number: 'KA/1187' }), line(2, { ...pay, procurement_id: 'p', hold: 'sibling_held' })]));
    await open('Bill 2');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(await shownAlert()).toHaveTextContent('Bill KA/1187 of this purchase is held by the three-way match.');
    expect(screen.getByRole('link', { name: 'Review the match' })).toHaveAttribute('href', '/procurement/p/files');
  });

  it('only shows the lines to a person who may not pay', () => {
    const d = ready();
    show({ ...d, may: { ...d.may, pay: false } });
    expect(screen.queryByRole('button', { name: /Record payment/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Not paid yet')).toHaveLength(2);
  });
});
