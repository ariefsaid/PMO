import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { line, mutationSpies, pages, refusal, shownAlert } from './paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('./paymentLists.testkit').mutationSpies>, search: vi.fn(), read: {} as object }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ usePaymentListMutations: () => calls.m, usePaymentListCandidates: (...args: unknown[]) => { calls.search(...args); return calls.read; } }));
import { BillPicker } from './BillPicker';

const free = { postponed_by: null, on_list_title: null };
const onClose = vi.fn();
const show = () => render(<ToastProvider><BillPicker listId="list-1" onClose={onClose} /></ToastProvider>);
beforeEach(() => {
  calls.m = mutationSpies(); calls.m.addItems.mutateAsync.mockResolvedValue({ added: 1, skipped: [] }); calls.search.mockClear(); onClose.mockClear();
  calls.read = pages([{ ...line(1), ...free }, { ...line(2), ...free, source_kind: 'claim' }, { ...line(3), ...free, postponed_by: '5 Nov' }, { ...line(4), ...free, on_list_title: '5 Nov' }, { ...line(5), ...free, hold: 'sibling_held' }]);
});

describe('choosing bills for a list', () => {
  it('adds the chosen bills and claims, then closes', async () => {
    show();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 1' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 2' }));
    expect(calls.m.addItems.mutateAsync).toHaveBeenCalledWith({ listId: 'list-1', items: [{ source_kind: 'bill', source_id: 'b1' }, { source_kind: 'claim', source_id: 'b2' }] });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('names the list that postponed a bill, and lets a person choose it', () => {
    show();
    expect(screen.getByText(/Postponed on list 5 Nov/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Choose Bill 3' })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('offers the rest of a partly paid bill, and names the list that holds it', async () => {
    show();
    expect(screen.getByText(/Already on list 5 Nov/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 4' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    expect(calls.m.addItems.mutateAsync).toHaveBeenCalledWith({ listId: 'list-1', items: [{ source_kind: 'bill', source_id: 'b4' }] });
  });

  it('stays open with the bills that were left out, each with its reason, until all are added', async () => {
    calls.m.addItems.mutateAsync.mockResolvedValueOnce({ added: 1, skipped: [{ source_kind: 'bill', source_id: 'b3', title: 'Bill 3', reason: 'on_other_list', list_title: '19 Nov' }] });
    show();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 1' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 3' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 2' }));
    const left = within(await screen.findByRole('table', { name: '1 bill left out' }));
    expect(within(left.getByText('Bill 3').closest('tr')!).getByText('Already on list 19 Nov. Finance can take it off that list while it is unpaid.')).toBeInTheDocument();
    expect(screen.getByText('1 added to the list')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Choose Bill 1' })).not.toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 5' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('keeps a blocked bill open to choose and says what follows', async () => {
    show();
    expect(screen.getByText('Blocked')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 5' }));
    expect(screen.getByRole('button', { name: 'Add 1' })).toBeEnabled();
    expect(screen.getByText(/Its payment is refused until the match is done/)).toBeInTheDocument();
  });

  it('asks the server for the searched words', async () => {
    show();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search a supplier, request or claim' }), 'crane');
    await waitFor(() => expect(calls.search).toHaveBeenLastCalledWith('list-1', 'crane'));
  });

  it('keeps the choice when the list was sent in the meantime', async () => {
    calls.m.addItems.mutateAsync.mockRejectedValue(refusal('PR_LIST_STATE'));
    show();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Choose Bill 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    expect(await shownAlert()).toHaveTextContent('Nothing was added');
    expect(screen.getByRole('checkbox', { name: 'Choose Bill 1' })).toBeChecked();
    expect(onClose).not.toHaveBeenCalled();
  });
});
