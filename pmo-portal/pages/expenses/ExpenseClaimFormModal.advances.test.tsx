import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestFloatChoices: () => ({ data: [] }) }));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
const projectRows = vi.hoisted(() => [{ id: 'p1', name: 'Harbour Upgrade', short_name: null }, { id: 'p2', name: 'Second site', short_name: null }]);
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: projectRows, status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectIdentities', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useProjectIdentities')>()), useProjectIdentityById: (id?: string) => ({ data: projectRows.find((r) => r.id === id) ?? null, isError: false, isFetching: false, refetch: vi.fn() }) }));
import { pickOption } from '@/src/test/pickCombobox';
import { ExpenseClaimFormModal } from './ExpenseClaimFormModal';

const INITIAL = { title: 'Site visit', projectId: null, budgetCategory: null, purpose: null, amount: 0, advanceId: null };

describe('AC-EXP-062 the claim form does not save past an unloaded advance list', () => {
  const renderForm = (load: { isPending: boolean; isError: boolean }, initial?: typeof INITIAL) => {
    const refetch = vi.fn();
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <ToastProvider>
        <ExpenseClaimFormModal kind="claim" advanceOptions={[]} advanceLoad={{ ...load, refetch }}
          initial={initial} onClose={vi.fn()} onSubmit={onSubmit} />
      </ToastProvider>,
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Title/), { target: { value: 'Site visit' } });
    return { dialog, refetch, onSubmit, submit: () => within(dialog).getByRole('button', { name: initial ? 'Save' : 'Create' }) };
  };

  it('a failed read pauses Create, explains why and retries', () => {
    const { dialog, refetch, onSubmit, submit } = renderForm({ isPending: false, isError: true });
    expect(within(dialog).getByText(/Couldn't load your advances/)).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    fireEvent.submit(submit().closest('form')!);
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
  it('a pending read holds Create', () => {
    const { dialog, submit } = renderForm({ isPending: true, isError: false });
    expect(within(dialog).getByText('Loading your advances…')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });
  it('a loaded read lets Create through', () => {
    const { submit } = renderForm({ isPending: false, isError: false });
    expect(submit()).toBeEnabled();
  });
  it('past the list cap the advance is searched, the linked advance stays shown, and a pick is submitted', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onQueryChange = vi.fn();
    render(
      <ToastProvider>
        <ExpenseClaimFormModal kind="claim" advanceOptions={[{ value: 'adv-old', label: 'The advance already linked' }]}
          advanceLoad={{ isPending: false, isError: false, refetch: vi.fn() }}
          advanceSearch={{ options: [{ value: 'adv-777', label: 'ADV-777 · Rp 5' }], status: 'ready', onQueryChange, onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }}
          initial={{ ...INITIAL, advanceId: 'adv-old' }} onClose={vi.fn()} onSubmit={onSubmit} />
      </ToastProvider>,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Settle against advance' })).toHaveTextContent('The advance already linked');
    await pickOption(within(dialog).getByRole('combobox', { name: 'Settle against advance' }), /ADV-777/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ advanceId: 'adv-777' });
  });
  it('editing an existing claim keeps its link and is not blocked, but still says the list failed', () => {
    const { dialog, submit } = renderForm({ isPending: false, isError: true }, INITIAL);
    expect(within(dialog).getByText(/Couldn't load your advances/)).toBeInTheDocument();
    expect(submit()).toBeEnabled();
  });
});
