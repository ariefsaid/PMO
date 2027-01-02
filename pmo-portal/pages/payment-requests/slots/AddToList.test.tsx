import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { detail, indexRow, line, mutationSpies, pages, refusal, shownAlert } from '../lists/paymentLists.testkit';

const calls = vi.hoisted(() => ({ m: {} as never as ReturnType<typeof import('../lists/paymentLists.testkit').mutationSpies>, lists: {} as object, detail: undefined as object | undefined, on: true, finance: true, reads: vi.fn() }));
vi.mock('@/src/hooks/useProcurementRecords', () => ({ usePaymentListMutations: () => calls.m, usePaymentLists: (on: boolean) => { calls.reads(on); return calls.lists; }, usePaymentList: () => ({ data: calls.detail }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: calls.on }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => calls.finance }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-19' }));
import { AddToList } from './AddToList';

const onAdded = vi.fn();
const show = () => render(<MemoryRouter><ToastProvider><AddToList purchaseIds={['p1', 'p2']} onAdded={onAdded} /></ToastProvider></MemoryRouter>);
const choose = async (name: RegExp) => { await userEvent.click(screen.getByRole('button', { name: 'Add to list' })); await userEvent.click(await screen.findByRole('button', { name })); };
const skipped = [{ invoice_id: 'b', procurement_id: 'p2', title: 'Cable tray', number: 'INV-77', reason: 'on_other_list', list_title: '5 Nov' }, { invoice_id: 'c', procurement_id: 'p2', title: 'Sand', number: null, reason: 'nothing_open', list_title: null }];
beforeEach(() => { calls.m = mutationSpies(); calls.lists = pages([indexRow({ line_count: 12 }), indexRow({ id: 'sent', title: '5 Nov', status: 'sent' })]); calls.detail = undefined; calls.on = true; calls.finance = true; calls.reads.mockClear(); onAdded.mockClear(); });

describe('adding the bills of purchases to a list', () => {
  it('reads the lists only when the menu is open, and offers only the drafts', async () => {
    show();
    expect(calls.reads).toHaveBeenLastCalledWith(false);
    await userEvent.click(screen.getByRole('button', { name: 'Add to list' }));
    expect(calls.reads).toHaveBeenLastCalledWith(true);
    expect(await screen.findByText('Choose a list for 2 purchases')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /List 12 Nov.*Draft · 12 bills · Tono Wijaya/ })).toBeInTheDocument();
    expect(screen.queryByText('List 5 Nov')).not.toBeInTheDocument();
  });

  it('names each bill that was left out, with its reason', async () => {
    calls.m.addFromPurchases.mutateAsync.mockResolvedValue({ added: 2, purchases: 2, skipped });
    show();
    await choose(/List 12 Nov/);
    expect(calls.m.addFromPurchases.mutateAsync).toHaveBeenCalledWith({ listId: 'list-1', purchaseIds: ['p1', 'p2'] });
    const dialog = within(await screen.findByRole('dialog', { name: 'Added 2 bills from 2 purchases' }));
    expect(dialog.getByText('List 12 Nov. Now 14 bills.')).toBeInTheDocument();
    expect(dialog.getByText('2 bills left out')).toBeInTheDocument();
    expect(within(dialog.getByText('Cable tray').closest('tr')!).getByText('Already on list 5 Nov. Finance can take it off that list while it is unpaid.')).toBeInTheDocument();
    expect(within(dialog.getByText('Cable tray').closest('tr')!).getByText('INV-77')).toBeInTheDocument();
    expect(within(dialog.getByText('Sand').closest('tr')!).getByText('No amount left to pay')).toBeInTheDocument();
    expect(onAdded).toHaveBeenCalled();
  });

  it('names a held bill that now stands on the list, with what it means', async () => {
    calls.m.addFromPurchases.mutateAsync.mockResolvedValue({ added: 2, purchases: 2, skipped: [] });
    calls.detail = detail('draft', [line(1, { procurement_id: 'p1', hold: 'held' }), line(2, { procurement_id: 'p1', hold: 'sibling_held' }), line(3, { procurement_id: 'other', hold: 'held' })]);
    show();
    await choose(/List 12 Nov/);
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText('Bill 1 is held by the match')).toBeInTheDocument();
    expect(dialog.queryByText('Bill 2 is held by the match')).not.toBeInTheDocument();
    expect(dialog.queryByText('Bill 3 is held by the match')).not.toBeInTheDocument();
  });

  it('shows no table when every bill was added', async () => {
    calls.m.addFromPurchases.mutateAsync.mockResolvedValue({ added: 3, purchases: 2, skipped: [] });
    show();
    await choose(/List 12 Nov/);
    const dialog = within(await screen.findByRole('dialog', { name: 'Added 3 bills from 2 purchases' }));
    expect(dialog.queryByRole('table')).not.toBeInTheDocument();
    expect(dialog.getByRole('status')).toHaveTextContent('Added 3 bills from 2 purchases');
    expect(dialog.getByRole('status')).toHaveTextContent('List 12 Nov. Now 15 bills.');
    expect(dialog.getByRole('link', { name: 'Open the list' })).toHaveAttribute('href', '/finance/payment-lists/list-1');
  });

  it('shows only the table when nothing was added, and keeps the selection', async () => {
    calls.m.addFromPurchases.mutateAsync.mockResolvedValue({ added: 0, purchases: 0, skipped });
    show();
    await choose(/List 12 Nov/);
    const dialog = within(await screen.findByRole('dialog', { name: 'No bills were added' }));
    expect(dialog.queryByRole('link', { name: 'Open the list' })).not.toBeInTheDocument();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('says that the list was sent in the meantime, and keeps the selection', async () => {
    calls.m.addFromPurchases.mutateAsync.mockRejectedValue(refusal('PR_LIST_STATE'));
    show();
    await choose(/List 12 Nov/);
    expect(await shownAlert()).toHaveTextContent('List 12 Nov is already sent, so it cannot change.');
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('makes a new list for one planned date with the selection', async () => {
    calls.lists = pages([]);
    calls.m.create.mutateAsync.mockResolvedValue('new');
    calls.m.addFromPurchases.mutateAsync.mockResolvedValue({ added: 1, purchases: 1, skipped: [] });
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Add to list' }));
    expect(await screen.findByText('No draft list yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New list with this selection' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Create list' }));
    await waitFor(() => expect(calls.m.addFromPurchases.mutateAsync).toHaveBeenCalledWith({ listId: 'new', purchaseIds: ['p1', 'p2'] }));
  });

  it.each([['outside Finance', { finance: false }], ['while the switch is off', { on: false }]])('is absent %s', (_why, over) => {
    Object.assign(calls, over);
    show();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
