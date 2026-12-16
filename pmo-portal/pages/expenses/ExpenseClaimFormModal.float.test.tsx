import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ choices: [] as unknown[], args: [] as unknown[][] }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));
vi.mock('@/src/hooks/useImprest', () => ({
  useImprestFloatChoices: (...a: unknown[]) => { h.args.push(a); return { data: a[0] ? h.choices : [] }; },
}));

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1' } }) }));
const projectRows = vi.hoisted(() => [{ id: 'p1', name: 'Harbour Upgrade', short_name: null }, { id: 'p2', name: 'Second site', short_name: null }]);
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: projectRows, status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectIdentities', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useProjectIdentities')>()), useProjectIdentityById: (id?: string) => ({ data: projectRows.find((r) => r.id === id) ?? null, isError: false, isFetching: false, refetch: vi.fn() }) }));
import { pickOption } from '@/src/test/pickCombobox';
import { ExpenseClaimFormModal } from './ExpenseClaimFormModal';

const FLOATS = [{ float_id: 'f1', custodian_name: 'Cass Custodian', remaining: 500000 }];
const renderForm = (props: Partial<React.ComponentProps<typeof ExpenseClaimFormModal>>) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <ToastProvider>
      <ExpenseClaimFormModal kind="advance" advanceOptions={[]}
        advanceLoad={{ isPending: false, isError: false, refetch: vi.fn() }} onClose={vi.fn()} onSubmit={onSubmit} {...props} />
    </ToastProvider>,
  );
  return onSubmit;
};

beforeEach(() => { h.choices = FLOATS; h.args = []; });

describe('AC-IMP-084 an advance and an edited Draft are charged to a site float', () => {
  it('AC-IMP-084 an advance sends the chosen float', async () => {
    const onSubmit = renderForm({});
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site cash advance' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1000' } });
    expect(screen.queryByLabelText('Charge to site cash')).toBeNull(); // no project yet, no float
    await pickOption(screen.getByRole('combobox', { name: 'Project' }), 'Harbour Upgrade');
    expect(within(screen.getByLabelText('Charge to site cash')).getByRole('option', { name: /Cass Custodian/ })).toHaveValue('f1');
    fireEvent.change(screen.getByLabelText('Charge to site cash'), { target: { value: 'f1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ kind: 'advance', imprestFloatId: 'f1' });
  });

  it('AC-IMP-084 an advance with no float chosen sends none', async () => {
    const onSubmit = renderForm({});
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Plain advance' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].imprestFloatId ?? null).toBeNull();
  });

  it('AC-IMP-084 an edited Draft can release its float', async () => {
    const onSubmit = renderForm({
      kind: 'claim',
      initial: { title: 'Diesel', projectId: 'p1', budgetCategory: 'Vehicle', purpose: null, amount: 0, advanceId: null, imprestFloatId: 'f1' },
    });
    expect(screen.getByLabelText('Charge to site cash')).toHaveValue('f1');
    fireEvent.change(screen.getByLabelText('Charge to site cash'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ imprestFloatId: null });
  });

  it('AC-IMP-084 an edited Draft keeps its float when only the title changes', async () => {
    const onSubmit = renderForm({
      kind: 'claim',
      initial: { title: 'Diesel', projectId: 'p1', budgetCategory: 'Vehicle', purpose: null, amount: 0, advanceId: null, imprestFloatId: 'f1' },
    });
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Diesel for site' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ imprestFloatId: 'f1' });
  });

  it('AC-IMP-084 moving the Draft to another project drops the float (it belongs to the old project)', async () => {
    const onSubmit = renderForm({
      kind: 'claim',
      initial: { title: 'Diesel', projectId: 'p1', budgetCategory: 'Vehicle', purpose: null, amount: 0, advanceId: null, imprestFloatId: 'f1' },
    });
    await pickOption(screen.getByRole('combobox', { name: 'Project' }), 'Second site');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ projectId: 'p2', imprestFloatId: null });
  });
});
