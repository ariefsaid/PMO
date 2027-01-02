import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, line, mutationSpies, noReply, refusal, rereads, shownAlert } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, fast: [] as object[], fastReads: 0, refetch: null as never as ReturnType<typeof import('./paymentLists.testkit').rereads>, other: {} as Record<string, object> }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentList: (id: string) => ({ data: calls.other[id], refetch: calls.refetch }), usePaymentListMutations: () => calls.m, useFastTrackBills: () => { calls.fastReads += 1; return { data: calls.fast }; }, paymentListKeys: { all: () => ['payment-lists'] },
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-12' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'maya', org_id: 'org-1' } }) }));
vi.mock('../slots/TaxChooser', () => ({ TaxChooser: ({ invoiceId }: { invoiceId: string }) => <div>Tax of {invoiceId}</div> }));
import type { PaymentListLine } from '@/src/lib/paymentRequests/contract';
import { ListPay } from './ListPay';

const pay = { decision: 'pay' } as const;
const ready = (lines = [line(1, pay), line(2, pay), line(3, { decision: 'not_now', comment: 'Next week', active: false })], over = {}) => detail('ready', lines, over);
const tree = (d: ReturnType<typeof ready>) => <QueryClientProvider client={new QueryClient()}><MemoryRouter><ToastProvider><ListPay detail={d} /></ToastProvider></MemoryRouter></QueryClientProvider>;
const show = (d = ready()) => render(tree(d));
const open = (bill: string) => userEvent.click(screen.getByRole('button', { name: `Record payment of ${bill}` }));
beforeEach(() => { calls.m = mutationSpies(); calls.fast = []; calls.fastReads = 0; calls.other = {}; calls.refetch = rereads(() => undefined); });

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
    expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalledWith({ lineId: 'l2', date: '2026-11-12', reference: 'TRF-1', amount: 2000, openAmount: 2000 });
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
    expect(row.getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Actions for Bill 1']);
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
    expect(screen.getByRole('button', { name: 'Save payment' })).toHaveAccessibleDescription('Choose the tax withheld');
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

  it('reads the fast track bills once', () => {
    show();
    expect(calls.fastReads).toBe(1);
  });

  it('shows a line whose rest moved as partly paid, with the amount and the name of the other list', () => {
    calls.other = { next: detail('draft', [], {}, { title: '19 Nov' }) };
    show(ready([line(1, { ...pay, active: false, open_amount: 0, paid_amount: 600, reference: 'TRF-7' }), line(2, pay)], { events: [{ id: 'e', kind: 'line_removed', line_id: 'l1', at: '2026-11-13T03:00:00Z', data: { moved_to: 'next' } }] as never }));
    const row = within(screen.getByTestId('list-line-l1'));
    expect(row.getByText('Partly paid')).toBeInTheDocument();
    expect(row.getByText('IDR 600 paid from this list')).toBeInTheDocument();
    expect(row.getByText('The rest is on list 19 Nov')).toBeInTheDocument();
    expect(row.queryByText(/^Paid/)).not.toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByTestId('total-to-pay')).toHaveTextContent('1 bill');
    expect(screen.getByText('0 already paid')).toBeInTheDocument();
  });

  it('records a claim on the day of the action, and shows that day without a date field', async () => {
    show(ready([line(1, { ...pay, source_kind: 'claim', procurement_id: null })]));
    await open('Bill 1');
    expect(screen.queryByLabelText(/Payment date/)).not.toBeInTheDocument();
    expect(screen.getByTestId('claim-day')).toHaveTextContent(/12 Nov/);
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(calls.m.recordPayment.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ lineId: 'l1', date: '2026-11-12', amount: 1000 }));
  });

  describe('when the answer of a payment is lost', () => {
    /** The page that holds the list: it draws the line again when the read answers. */
    const showLive = (first: PaymentListLine, after: PaymentListLine) => {
      const view = show(ready([first]));
      calls.m.recordPayment.mutateAsync.mockRejectedValueOnce(noReply());
      calls.refetch.mockImplementation(async () => { const now = ready([after]); view.rerender(tree(now)); return { data: now }; });
    };
    const pay1 = async () => {
      await open('Bill 1');
      await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
      await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    };

    it('says that nothing is recorded, keeps what was typed and offers Save again', async () => {
      showLive(line(1, pay), line(1, pay));
      await pay1();
      expect(await shownAlert()).toHaveTextContent('No payment is recorded for this line.');
      expect(screen.getByRole('textbox', { name: /Bank reference/ })).toHaveValue('TRF-1');
      expect(screen.getByRole('button', { name: 'Save payment' })).toBeEnabled();
    });

    it('says what is recorded now and starts a new payment for the rest', async () => {
      showLive(line(1, pay), line(1, { ...pay, open_amount: 400, paid_amount: 600 }));
      await pay1();
      expect(await shownAlert()).toHaveTextContent('Recorded now: IDR 600 paid, IDR 400 left.');
      expect(screen.getByRole('textbox', { name: /Bank reference/ })).toHaveValue('');
      expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('400');
    });

    it('closes the form when the line is paid', async () => {
      showLive(line(1, pay), line(1, { ...pay, active: false, open_amount: 0, paid_amount: 1000, paid_at: '2026-11-12T03:00:00Z', reference: 'TRF-1' }));
      await pay1();
      await waitFor(() => expect(screen.queryByTestId('pay-form')).not.toBeInTheDocument());
      expect(within(screen.getByTestId('list-line-l1')).getByText('Reference TRF-1')).toBeInTheDocument();
      expect(screen.getAllByText('The payment of Bill 1 is recorded')[0]).toBeInTheDocument();
    });

    it('offers no Save before the line could be read, also after the form opens again', async () => {
      showLive(line(1, pay), line(1, pay));
      calls.refetch.mockRejectedValueOnce(noReply());
      await pay1();
      expect(await shownAlert()).toHaveTextContent('It is not known whether the payment is recorded.');
      expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled();
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await open('Bill 1');
      expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled();
      await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Save payment' })).toBeEnabled());
      expect(await shownAlert()).toHaveTextContent('No payment is recorded for this line.');
    });
  });

  /** The payment is refused, and the page draws the line again when the read answers. */
  const refusedThen = (after: PaymentListLine) => {
    calls.m.recordPayment.mutateAsync.mockRejectedValueOnce(refusal('PR_LIST_CHANGED', { open_amount: String(after.open_amount) }));
    const view = show(ready([line(1, pay), line(2, pay)]));
    calls.refetch.mockImplementation(async () => { const now = ready([after, line(2, pay)]); view.rerender(tree(now)); return { data: now }; });
  };

  it('reads a changed line again, keeps the form with the new amount and sends that open amount', async () => {
    refusedThen(line(1, { ...pay, open_amount: 400, paid_amount: 600 }));
    await open('Bill 1');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(await shownAlert()).toHaveTextContent('The open amount of this line changed, so nothing was paid.');
    expect(calls.m.recordPayment.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ openAmount: 1000 }));
    expect(screen.getByRole('textbox', { name: /Amount/ })).toHaveValue('400');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(calls.m.recordPayment.mutateAsync).toHaveBeenLastCalledWith(expect.objectContaining({ lineId: 'l1', reference: 'TRF-1', amount: 400, openAmount: 400 }));
  });

  it('closes the form of a line that takes no more payment, and says why', async () => {
    refusedThen(line(1, { ...pay, active: false, open_amount: 0 }));
    await open('Bill 1');
    await userEvent.type(screen.getByRole('textbox', { name: /Bank reference/ }), 'TRF-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    await waitFor(() => expect(screen.queryByTestId('pay-form')).not.toBeInTheDocument());
    expect(screen.getAllByText('The payment is not recorded')[0]).toBeInTheDocument();
  });

  it('says that nothing is left to pay on a line that ended, and offers nothing', () => {
    show(ready([line(1, { ...pay, active: false, open_amount: 0 }), line(2, pay)]));
    const row = within(screen.getByTestId('list-line-l1'));
    expect(row.getByText('Nothing is left to pay on this list')).toBeInTheDocument();
    expect(row.queryByRole('button')).not.toBeInTheDocument();
  });

  it('takes an unpaid line off the list with a comment', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Actions for Bill 1' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Take off the list' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Bill 1' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Take off the list' }));
    expect(dialog.getByText('Write why it leaves the list')).toBeInTheDocument();
    expect(calls.m.remove.mutateAsync).not.toHaveBeenCalled();
    await userEvent.type(dialog.getByRole('textbox', { name: /Why does it leave the list/ }), ' Withdrawn ');
    await userEvent.click(dialog.getByRole('button', { name: 'Take off the list' }));
    expect(calls.m.remove.mutateAsync).toHaveBeenCalledWith({ lineId: 'l1', comment: 'Withdrawn' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps a line with a payment, and offers the action to Finance only', () => {
    const d = ready([line(1, { ...pay, open_amount: 400, paid_amount: 600 }), line(2, pay)]);
    const view = show(d);
    expect(screen.queryByRole('button', { name: 'Actions for Bill 1' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actions for Bill 2' })).toBeInTheDocument();
    view.rerender(tree({ ...d, may: { ...d.may, remove_line: false } }));
    expect(screen.queryByRole('button', { name: /^Actions for/ })).not.toBeInTheDocument();
  });

  it('only shows the lines to a person who may not pay', () => {
    const d = ready();
    show({ ...d, may: { ...d.may, pay: false } });
    expect(screen.queryByRole('button', { name: /Record payment/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Not paid yet')).toHaveLength(2);
  });
});
