import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClientTestProvider } from '@/test/QueryClientTestProvider';
import { ToastProvider } from '@/src/components/blocks/Toast';

type FloatChoice = { float_id: string; custodian_name: string; remaining?: number };
const h = vi.hoisted(() => ({
  choices: [] as FloatChoice[],
  args: [] as unknown[][],
  searchPage: vi.fn<(query: string, offset: number) => Promise<FloatChoice[]>>(),
}));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));
vi.mock('@/src/lib/repositories/imprest', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/imprest')>();
  return { imprestRepository: {
    ...actual.imprestRepository,
    floatChoices: (project: string, category: string | null, read?: { query: string; offset: number } | { floatId: string }) => {
      h.args.push([project, category, read]);
      if (read && 'floatId' in read) return Promise.resolve(h.choices.filter((row) => row.float_id === read.floatId));
      return h.searchPage(read?.query ?? '', read?.offset ?? 0);
    },
  } };
});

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
    <QueryClientTestProvider><ToastProvider>
      <ExpenseClaimFormModal kind="advance" advanceOptions={[]}
        advanceLoad={{ isPending: false, isError: false, refetch: vi.fn() }} onClose={vi.fn()} onSubmit={onSubmit} {...props} />
    </ToastProvider></QueryClientTestProvider>,
  );
  return onSubmit;
};

const floatField = () => screen.findByRole('combobox', { name: 'Charge to site cash' });

beforeEach(() => {
  h.choices = FLOATS;
  h.args = [];
  h.searchPage.mockReset().mockImplementation(async (_query, offset) => h.choices.slice(offset, offset + 26));
});

describe('AC-IMP-084 an advance and an edited Draft are charged to a site float', () => {
  it('AC-IMP-084 an advance sends the chosen float', async () => {
    const onSubmit = renderForm({});
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: 'Site cash advance' } });
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1000' } });
    expect(screen.queryByLabelText('Charge to site cash')).toBeNull(); // no project yet, no float
    await pickOption(screen.getByRole('combobox', { name: 'Project' }), 'Harbour Upgrade');
    await pickOption(floatField(), 'Cass Custodian');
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
    await waitFor(async () => expect(await floatField()).toHaveTextContent('Cass Custodian'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear site cash' }));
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

  it('uses a by-id lookup to name a saved float beyond the first page and retains it when the category changes', async () => {
    h.choices = [
      ...Array.from({ length: 26 }, (_, i) => ({ float_id: `first-${i}`, custodian_name: `Custodian ${i}` })),
      { float_id: 'f1', custodian_name: 'Cass Custodian' },
    ];
    const onSubmit = renderForm({
      kind: 'claim',
      initial: { title: 'Diesel', projectId: 'p1', budgetCategory: 'Vehicle', purpose: null, amount: 0, advanceId: null, imprestFloatId: 'f1' },
    });
    await waitFor(async () => expect(await floatField()).toHaveTextContent('Cass Custodian'));
    expect(h.args).toContainEqual(['p1', 'Vehicle', { floatId: 'f1' }]);
    fireEvent.change(screen.getByLabelText('Budget category'), { target: { value: '' } });
    expect(await floatField()).toHaveTextContent('Cass Custodian');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ imprestFloatId: 'f1', budgetCategory: null });
  });

  it('retries a failed page once and keeps the draft and the current search through a late reply', async () => {
    let resolveRetry!: (rows: FloatChoice[]) => void;
    const retryResult = new Promise<FloatChoice[]>((resolve) => { resolveRetry = resolve; });
    h.searchPage
      .mockResolvedValueOnce(Array.from({ length: 26 }, (_, i) => ({ float_id: `first-${i}`, custodian_name: `Custodian ${i}` })))
      .mockRejectedValueOnce(new Error('Page unavailable'))
      .mockImplementationOnce(() => retryResult)
      .mockImplementation(async (query) => query === 'Current' ? [{ float_id: 'current', custodian_name: 'Current custodian' }] : []);
    renderForm({
      kind: 'claim',
      initial: { title: 'Diesel', projectId: 'p1', budgetCategory: 'Vehicle', purpose: null, amount: 0, advanceId: null, imprestFloatId: 'f1' },
    });
    const title = screen.getByLabelText(/Title/);
    fireEvent.change(title, { target: { value: 'Diesel for site' } });
    const field = await floatField();
    fireEvent.click(field);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more site cash accounts' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(h.searchPage.mock.calls).toEqual([['', 0], ['', 25]]);
    act(() => {
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    expect(await screen.findByTestId('combo-loading')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(h.searchPage.mock.calls).toEqual([['', 0], ['', 25], ['', 0]]);
    expect(field).toHaveTextContent('Cass Custodian');
    expect(title).toHaveValue('Diesel for site');

    fireEvent.change(screen.getByPlaceholderText('Search by project or custodian'), { target: { value: 'Current' } });
    expect(await screen.findByRole('option', { name: 'Current custodian' })).toBeInTheDocument();
    await act(async () => resolveRetry([{ float_id: 'late', custodian_name: 'Late custodian' }]));
    expect(screen.getByRole('option', { name: 'Current custodian' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Late custodian' })).toBeNull();
    expect(field).toHaveTextContent('Cass Custodian');
    expect(title).toHaveValue('Diesel for site');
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
