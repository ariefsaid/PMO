import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, line, mutationSpies, pages, refusal, shownAlert } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, fast: [] as object[], urgent: [] as object[], asked: vi.fn() }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({
  usePaymentListMutations: () => calls.m, useFastTrackBills: () => ({ data: calls.fast }), usePaymentListCandidates: () => pages([]),
  usePaymentRequests: (...args: unknown[]) => { calls.asked(...args); return pages(calls.urgent); },
}));
import { ListBuild } from './ListBuild';

const show = (d = detail('draft', [line(1), line(2), line(3)], { decider_choices: [{ id: 'dewi', name: 'Dewi Lestari' }, { id: 'eka', name: 'Eka Putra' }] })) =>
  render(<MemoryRouter><ToastProvider><ListBuild detail={d} /></ToastProvider></MemoryRouter>);
beforeEach(() => { calls.m = mutationSpies(); calls.fast = []; calls.urgent = []; calls.asked.mockClear(); });
const rowMenu = async (name: string, item: string) => {
  await userEvent.click(screen.getByRole('button', { name }));
  await userEvent.click(await screen.findByRole('menuitem', { name: item }));
};

describe('building a payment list', () => {
  it('shows the total of each currency apart, with its number of bills', () => {
    show(detail('draft', [line(1, { open_amount: 546740000 }), line(2, { open_amount: 1000 }), line(3, { currency: 'USD', open_amount: 5300 })]));
    const total = screen.getByTestId('total-proposed');
    expect(total).toHaveTextContent('IDR 546,741,000');
    expect(total).toHaveTextContent('2 bills');
    expect(total).toHaveTextContent('+ USD 5,300 · 1 bill');
  });

  it('leaves the channel total and the channel column out when the organisation has no channels', () => {
    const d = detail('draft', [line(1)]);
    show({ ...d, totals: { ...d.totals, channels: null } });
    expect(screen.getByText('Per project')).toBeInTheDocument();
    expect(screen.queryByText('Per payment channel')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Channel' })).not.toBeInTheDocument();
  });

  it('marks the bill of an urgent request, and keeps the fast track mark after the tax is confirmed', () => {
    calls.urgent = [{ id: 'r1' }];
    calls.fast = [{ invoice_id: 'b2', tax_confirmed: true }, { invoice_id: 'b3', tax_confirmed: false }];
    show(detail('draft', [line(1, { request_id: 'r1' }), line(2, { request_id: 'r2' }), line(3, { request_id: 'r3' })]));
    const row = (id: string) => within(screen.getByTestId(`list-line-${id}`));
    expect(row('l1').getByText('Urgent')).toBeInTheDocument();
    expect(row('l1').queryByText('Fast track')).not.toBeInTheDocument();
    expect(row('l2').queryByText('Urgent')).not.toBeInTheDocument();
    expect(row('l2').getByText('Fast track')).toBeInTheDocument();
    expect(row('l2').queryByText(/Estimate/)).not.toBeInTheDocument();
    expect(row('l3').getByText(/Estimate/)).toBeInTheDocument();
    expect(calls.asked).toHaveBeenCalledWith({ handling: 'urgent', status: 'approved' }, true);
  });

  it('asks for no urgent request when no bill came from a request', () => {
    show();
    expect(calls.asked).toHaveBeenCalledWith({ handling: 'urgent', status: 'approved' }, false);
  });

  it('calls a bill without a project overhead, as the request form does', () => {
    show(detail('draft', [line(1, { project_id: null, project_name: null })]));
    expect(screen.getAllByText('Overhead')).toHaveLength(2);
  });

  it('moves a row by its menu and says its new place', async () => {
    show();
    await rowMenu('Actions for Bill 2', 'Move up');
    expect(calls.m.move.mutateAsync).toHaveBeenCalledWith({ lineId: 'l2', position: 1 });
    await waitFor(() => expect(screen.getByTestId('order-status')).toHaveTextContent('Bill 2 is now number 1.'));
  });

  it('moves a row to the position that the person types', async () => {
    show();
    const field = screen.getByRole('textbox', { name: 'Priority of Bill 3' });
    await userEvent.clear(field);
    await userEvent.type(field, '1{Enter}');
    expect(calls.m.move.mutateAsync).toHaveBeenCalledWith({ lineId: 'l3', position: 1 });
  });

  it('puts a typed position that is not a place back, without a call', async () => {
    show();
    const field = screen.getByRole('textbox', { name: 'Priority of Bill 3' });
    await userEvent.clear(field);
    await userEvent.type(field, '0{Enter}');
    expect(calls.m.move.mutateAsync).not.toHaveBeenCalled();
    expect(field).toHaveValue('3');
  });

  it('gives a row its own planned date', async () => {
    show();
    await rowMenu('Actions for Bill 1', 'Change the planned date');
    const field = await screen.findByLabelText(/Planned date/);
    fireEvent.change(field, { target: { value: '16 Nov 2026' } });
    fireEvent.blur(field);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(calls.m.setDate.mutateAsync).toHaveBeenCalledWith({ lineId: 'l1', plannedDate: '2026-11-16' });
  });

  it('does not send before a person is chosen, and says why', async () => {
    show();
    const send = screen.getByRole('button', { name: 'Send 3 bills' });
    expect(send).toBeDisabled();
    expect(send).toHaveAccessibleDescription('Choose who decides');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Decided by' }), 'dewi');
    await userEvent.click(screen.getByRole('button', { name: 'Send 3 bills to Dewi' }));
    expect(calls.m.send.mutateAsync).toHaveBeenCalledWith({ listId: 'list-1', deciderId: 'dewi' });
  });

  it('names the line when the chosen person asked for its payment', async () => {
    calls.m.send.mutateAsync.mockRejectedValue(refusal('PR_LIST_DECIDER', { reason: 'requester', line: 'l2' }));
    show();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Decided by' }), 'dewi');
    await userEvent.click(screen.getByRole('button', { name: 'Send 3 bills to Dewi' }));
    expect(await shownAlert()).toHaveTextContent('Dewi Lestari asked for payment of Bill 2. Choose another person, or remove the line.');
  });

  it('marks a held bill, and the other bill of its purchase as blocked by it', () => {
    show(detail('draft', [line(1, { procurement_id: 'p', hold: 'held', invoice_number: 'KA/1187' }), line(2, { procurement_id: 'p', hold: 'sibling_held' })]));
    expect(within(screen.getByTestId('list-line-l1')).getByText('On hold')).toBeInTheDocument();
    const blocked = within(screen.getByTestId('list-line-l2'));
    expect(blocked.getByText('Blocked')).toBeInTheDocument();
    expect(blocked.getByText('KA/1187 of this purchase is on hold')).toBeInTheDocument();
  });

  it('shows the invoice number when more bills of one purchase stand on the list', () => {
    show(detail('draft', [line(1, { procurement_id: 'p', procurement_code: 'PR-7' }), line(2, { procurement_id: 'p', procurement_code: 'PR-7' }), line(3)]));
    expect(screen.getByText('Supplier 1 · INV-1')).toBeInTheDocument();
    expect(screen.getByText('Supplier 2 · INV-2')).toBeInTheDocument();
    expect(screen.getByText('Supplier 3 · PR-3')).toBeInTheDocument();
  });

  it('marks a fast track bill without a chosen tax as an estimate', () => {
    calls.fast = [{ invoice_id: 'b1', procurement_id: 'p1', request_id: 'r', number: 'PP-1', tax_confirmed: false, estimated_withheld: null, estimated_withheld_type: null }];
    show();
    const first = within(screen.getByTestId('list-line-l1'));
    expect(first.getByText('Fast track')).toBeInTheDocument();
    expect(first.getByText('Estimated, tax not confirmed')).toBeInTheDocument();
    expect(within(screen.getByTestId('list-line-l2')).queryByText('Fast track')).not.toBeInTheDocument();
  });

  it('offers no action to a person who may only read the draft', () => {
    const d = detail('draft', [line(1)]);
    show({ ...d, may: { ...d.may, edit: false, send: false } });
    expect(screen.queryByRole('button', { name: /Send|Add a bill|Actions for/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('Only Finance changes this list')).toBeInTheDocument();
  });
});
