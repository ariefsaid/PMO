import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { JournalDetail } from '@/src/lib/db/journals';
import { JournalFormModal } from './JournalFormModal';

const h = vi.hoisted(() => ({
  save: vi.fn(),
  setup: { current: {} as Record<string, unknown> },
  catalogue: { current: {} as Record<string, unknown> },
}));
vi.mock('@/src/hooks/useJournals', () => ({
  useSaveJournalDraft: () => ({ mutateAsync: h.save }),
  useSubmitJournal: () => ({ mutateAsync: vi.fn() }),
  useJournalLedgerSetup: () => h.setup.current,
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useAccountCatalogue', () => ({ useAccountCatalogue: () => h.catalogue.current }));
vi.mock('@/src/hooks/useErpnextBinding', () => ({ useErpnextBinding: () => ({ data: { status: 'active' }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/components/blocks/form/staleSave', () => ({ useStaleSaveError: () => (_e: unknown, fallback: unknown) => fallback }));

const account = (over: Record<string, unknown>) => ({
  accountName: 'x', accountNumber: null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false, ...over,
});
const accounts = [
  account({ account: 'Bank charges - AC', accountName: 'Bank charges', accountNumber: '6100' }),
  account({ account: 'Main bank - AC', accountName: 'Main bank', accountNumber: '1010' }),
  account({ account: 'Closed - AC', accountNumber: '6900', disabled: true }),
  account({ account: 'Expenses - AC', accountNumber: '6000', isGroup: true }),
];
const draft = (first: string) => ({
  entry: { id: 'j1', kind: 'fee', entry_date: '2026-11-10', memo: 'Bank fee', updated_at: 'v1' },
  lines: [
    { account: first, debit: '10.00', credit: '0.00', label: '', project_id: null },
    { account: 'Main bank - AC', debit: '0.00', credit: '10.00', label: '', project_id: null },
  ],
  authorIds: [], originalAuthorIds: [],
}) as unknown as JournalDetail;
const mount = (d?: JournalDetail) => render(
  <ToastProvider><JournalFormModal draft={d} currency="IDR" today="2026-11-15" onClose={vi.fn()} onDone={vi.fn()} /></ToastProvider>,
);
const line = (n: number) => within(screen.getByRole('group', { name: `Line ${n}` }));
const picker = (n: number) => line(n).getByRole('combobox', { name: 'Account' });
const saveDraft = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  return (h.save.mock.calls[0][0] as { lines: Array<{ account: string }> }).lines.map((l) => l.account);
};

beforeEach(() => {
  h.save.mockReset().mockResolvedValue('j1');
  h.setup.current = { data: { tier: 'erpnext', desk_journal_id: null, needs_desk_journal: false } };
  h.catalogue.current = { data: { accounts, source: 'mirror' }, isPending: false, isSuccess: true, isError: false, isFetching: false, refetch: vi.fn() };
});

describe('#3574 journal line account picker', () => {
  it('offers open ledger accounts only, finds one by its number and saves the name the list gives', async () => {
    mount();
    await userEvent.type(screen.getByLabelText(/Memo/), 'Bank fee');
    await userEvent.click(picker(1));
    const options = within(await screen.findByRole('listbox')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('Bank charges - AC'), expect.stringContaining('Main bank - AC')]);
    await userEvent.type(screen.getByPlaceholderText('Search account name or number'), '6100');
    await waitFor(() => expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1));
    await userEvent.click(screen.getByRole('option', { name: /Bank charges - AC/ }));
    await userEvent.type(line(1).getByLabelText('Debit (IDR)'), '10');
    expect(await saveDraft()).toEqual(['Bank charges - AC']);
  });

  it('a stored account that left the list stays shown with a note and is saved unchanged', async () => {
    mount(draft('Old fees - AC'));
    expect(picker(1)).toHaveTextContent('Old fees - AC');
    expect(picker(1)).toHaveAccessibleDescription(/not in the current account list/i);
    expect(picker(2)).not.toHaveAccessibleDescription(/not in the current account list/i);
    expect(await saveDraft()).toEqual(['Old fees - AC', 'Main bank - AC']);
  });

  it('a line that stores the account number keeps it, without the note: the ledger reads the number', async () => {
    mount(draft('6100'));
    expect(picker(1)).toHaveTextContent('6100');
    expect(picker(1)).toHaveTextContent('Bank charges - AC');
    expect(picker(1)).not.toHaveAccessibleDescription(/not in the current account list/i);
    expect(await saveDraft()).toEqual(['6100', 'Main bank - AC']);
  });

  it('a stored number that two accounts carry, or that names a closed account, has the note', () => {
    h.catalogue.current = { ...h.catalogue.current, data: { accounts: [...accounts, account({ account: 'Other fees - AC', accountNumber: '6100' })], source: 'mirror' } };
    const view = mount(draft('6100'));
    expect(picker(1)).toHaveAccessibleDescription(/not in the current account list/i);
    view.unmount();
    mount(draft('6900'));
    expect(picker(1)).toHaveAccessibleDescription(/not in the current account list/i);
  });

  it('a list that cannot be read keeps the stored account and offers Retry', async () => {
    const refetch = vi.fn();
    h.catalogue.current = { data: undefined, isPending: false, isSuccess: false, isError: true, isFetching: false, refetch };
    mount(draft('Bank charges - AC'));
    expect(picker(1)).toHaveTextContent('Bank charges - AC');
    await userEvent.click(picker(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Escape}');
    expect(await saveDraft()).toEqual(['Bank charges - AC', 'Main bank - AC']);
  });

  it.each([['odoo'], [null]])('the account stays typed when the ledger is %s: the list holds ERPNext accounts only', async (tier) => {
    h.setup.current = { data: { tier, desk_journal_id: '7', needs_desk_journal: false } };
    mount(draft('6100'));
    expect(line(1).queryByRole('combobox', { name: 'Account' })).toBeNull();
    await userEvent.clear(line(1).getByRole('textbox', { name: 'Account' }));
    await userEvent.type(line(1).getByRole('textbox', { name: 'Account' }), '6200');
    expect(await saveDraft()).toEqual(['6200', 'Main bank - AC']);
  });
});
