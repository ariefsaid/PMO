import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, line, mutationSpies, noReply, refusal, rereads, shownAlert } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, refetch: null as never as ReturnType<typeof import('./paymentLists.testkit').rereads> }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ usePaymentListMutations: () => calls.m, useFastTrackBills: () => ({ data: [] }), usePaymentList: () => ({ refetch: calls.refetch }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'dewi', org_id: 'org-1' }, session: { user: { id: 'dewi', last_sign_in_at: 'now' } } }) }));
import { ListDecide } from './ListDecide';

const sent = (over = {}) => detail('sent', [line(1), line(2), line(3)], over, { decider_id: 'dewi', decider_name: 'Dewi Lestari' });
/** What the database holds. A test changes it when a call arrived and its answer did not. */
let stored: ReturnType<typeof detail>;
const show = (d = sent()) => { stored = d; return render(<MemoryRouter><ToastProvider><ListDecide detail={d} /></ToastProvider></MemoryRouter>); };
const choose = (bill: string, word: 'Pay' | 'Not now') => userEvent.click(within(screen.getByRole('radiogroup', { name: `Decision for ${bill}` })).getByRole('radio', { name: word }));
beforeEach(() => { calls.m = mutationSpies(); calls.refetch = rereads(() => stored); localStorage.clear(); });

describe('deciding a payment list', () => {
  it('starts with nothing chosen and does not send', () => {
    show();
    for (const radio of screen.getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Send the decision' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send the decision' })).toHaveAccessibleDescription('3 bills are not decided');
  });

  it('changes the running totals with each choice', async () => {
    show();
    await choose('Bill 3', 'Pay');
    await choose('Bill 1', 'Not now');
    expect(screen.getByTestId('total-pay')).toHaveTextContent('IDR 3,000');
    expect(screen.getByTestId('total-pay')).toHaveTextContent('1 of 3 bills');
    expect(screen.getByTestId('total-not-now')).toHaveTextContent('IDR 1,000');
    expect(screen.getByTestId('total-undecided')).toHaveTextContent('IDR 2,000');
    expect(calls.m.decide.mutateAsync).not.toHaveBeenCalled();
  });

  it('changes a choice with the arrow keys', async () => {
    show();
    await choose('Bill 1', 'Pay');
    await userEvent.keyboard('{ArrowRight}');
    expect(within(screen.getByRole('radiogroup', { name: 'Decision for Bill 1' })).getByRole('radio', { name: 'Not now' })).toBeChecked();
  });

  it('marks only the empty rows Pay, then sends Not now lines first and the rest in one call', async () => {
    show();
    await choose('Bill 2', 'Not now');
    await userEvent.click(screen.getByRole('button', { name: 'Mark the rest Pay' }));
    expect(screen.getByTestId('total-pay')).toHaveTextContent('2 of 3 bills');
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    await waitFor(() => expect(calls.m.markRestPay.mutateAsync).toHaveBeenCalledWith('list-1'));
    expect(calls.m.decide.mutateAsync.mock.calls).toEqual([[{ lineId: 'l2', decision: 'not_now', comment: null }]]);
    expect(calls.m.decide.mutateAsync.mock.invocationCallOrder[0]).toBeLessThan(calls.m.markRestPay.mutateAsync.mock.invocationCallOrder[0]);
  });

  it('sends a comment with its line', async () => {
    show(detail('sent', [line(1)], {}, { decider_id: 'dewi', decider_name: 'Dewi Lestari' }));
    await userEvent.click(screen.getByRole('button', { name: 'Comment on Bill 1' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Bill 1' }));
    await userEvent.click(dialog.getByRole('radio', { name: 'Not now' }));
    await userEvent.type(dialog.getByRole('textbox', { name: /Comment/ }), 'Next week');
    await userEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(within(screen.getByTestId('list-line-l1')).getByText('Next week')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    await waitFor(() => expect(calls.m.decide.mutateAsync).toHaveBeenCalledWith({ lineId: 'l1', decision: 'not_now', comment: 'Next week' }));
    expect(calls.m.markRestPay.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps the choices when the connection is lost, also after the page opens again, and sends again', async () => {
    calls.m.markRestPay.mutateAsync.mockRejectedValueOnce(noReply());
    const first = show();
    await userEvent.click(screen.getByRole('button', { name: 'Mark the rest Pay' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    expect(await shownAlert()).toHaveTextContent('The decision is not sentThe connection was lost. Your choices are still on this device.');
    first.unmount();
    show();
    expect(screen.getByTestId('total-pay')).toHaveTextContent('3 of 3 bills');
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    await waitFor(() => expect(calls.m.markRestPay.mutateAsync).toHaveBeenCalledTimes(2));
  });

  it('stores what the page shows when a choice changed after a try that arrived in part', async () => {
    // The first call arrives and its answer is lost: the page still holds the line as undecided.
    calls.m.decide.mutateAsync.mockImplementationOnce(async () => { stored = detail('sent', [line(1, { decision: 'not_now', active: false }), line(2), line(3)]); throw noReply(); });
    show();
    await choose('Bill 1', 'Not now');
    await userEvent.click(screen.getByRole('button', { name: 'Mark the rest Pay' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    await shownAlert();
    await choose('Bill 1', 'Pay');
    await choose('Bill 2', 'Not now');
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    await waitFor(() => expect(calls.m.markRestPay.mutateAsync).toHaveBeenCalledWith('list-1'));
    expect(calls.m.decide.mutateAsync.mock.calls.slice(1)).toEqual([[{ lineId: 'l1', decision: 'pay', comment: null }], [{ lineId: 'l2', decision: 'not_now', comment: null }]]);
  });

  it('sends nothing while it cannot read what is stored', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Mark the rest Pay' }));
    calls.refetch.mockRejectedValueOnce(noReply());
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    expect(await shownAlert()).toHaveTextContent('The connection was lost.');
    expect(calls.m.markRestPay.mutateAsync).not.toHaveBeenCalled();
  });

  it('says the reason of the database when it refuses the decision', async () => {
    calls.m.markRestPay.mutateAsync.mockRejectedValueOnce(refusal('PR_LIST_DECIDER'));
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Mark the rest Pay' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the decision' }));
    expect(await shownAlert()).toHaveTextContent('This person cannot decide this list.');
  });

  it('is read only for everybody else, and names the person who decides', () => {
    const d = sent();
    show({ ...d, may: { ...d.may, decide: false } });
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send the decision' })).not.toBeInTheDocument();
    expect(screen.getByText('Only Dewi Lestari decides this list')).toBeInTheDocument();
    expect(screen.getByText('You can read it.')).toBeInTheDocument();
  });
});
