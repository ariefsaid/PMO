import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BudgetLineItemRow } from '@/src/lib/db/budgets';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';

const createLineItem = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/repositories', () => ({ repositories: { budget: { createLineItem } } }));
vi.mock('@/src/hooks/useBudget', () => ({ refreshBudgetQueries: refresh }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import BudgetLineItemEditor from '../BudgetLineItemEditor';

const open = vi.fn();
const dirty = vi.fn();
const starterInput = vi.fn();
let lines: BudgetLineItemRow[] = [];
const line = (category: string, amount: number) => ({ id: `li-${category}`, budget_version_id: 'v1', category, description: null, budgeted_amount: amount, fiscal_year: null }) as unknown as BudgetLineItemRow;

type Props = Partial<React.ComponentProps<typeof BudgetLineItemEditor>>;
function Editor({ generation = 0, ...props }: Props & { generation?: number }) {
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  // The real refresh reads the saved lines again before the save ends.
  React.useEffect(() => { refresh.mockImplementation(async () => { rerender(); }); }, []);
  return (
    <BudgetLineItemEditor lineItems={lines} currency="USD" budgetMode="whole_project" onCreateLineItem={vi.fn().mockResolvedValue(undefined)} onUpdateLineItem={vi.fn()}
      onDeleteLineItem={vi.fn()} onSaveSuccess={vi.fn()} onOpenBuffersChange={open} onDirtyChange={dirty}
      starter={{ projectId: 'p1', targetId: 'v1', selectedId: 'v1', isDraft: true, canCreate: true, canEdit: true, generation, onInputChange: starterInput }} {...props} />
  );
}
const renderEditor = (props: Props & { generation?: number } = {}) => {
  const client = new QueryClient();
  const tree = (more: Props & { generation?: number }) => <FinanceI18nTestProvider><QueryClientProvider client={client}><Editor {...more} /></QueryClientProvider></FinanceI18nTestProvider>;
  const view = render(tree(props));
  return { rerender: (more: Props & { generation?: number }) => view.rerender(tree(more)) };
};
const amount = (category: string) => screen.getByRole('textbox', { name: `Amount, ${category}` });
const description = (category: string) => screen.getByRole('textbox', { name: `Description, ${category}` });

beforeEach(() => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  lines = [];
  for (const spy of [open, dirty, starterInput, refresh, createLineItem]) spy.mockReset();
  createLineItem.mockImplementation(async (_id: string, item: { category: string; budgeted_amount: number }) => { lines = [...lines, line(item.category, item.budgeted_amount)]; return { id: `li-${item.category}` }; });
});
afterEach(() => { vi.unstubAllGlobals(); resetActiveLocale(); });

describe('#2426 a new budget starts with the category rows', () => {
  it('shows the ten categories with no amount, and rows without input are not unsaved work', () => {
    renderEditor();
    const fields = screen.getAllByRole('textbox', { name: /^Amount, / });
    expect(fields).toHaveLength(10);
    for (const field of fields) { expect(field).toHaveValue(''); expect(field).toHaveAttribute('placeholder', 'Amount'); }
    expect(fields[0]).toHaveAccessibleName('Amount, Labor');
    expect(screen.getByText('Enter an amount for each category you need. Categories without an amount are not saved.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save lines' })).toBeDisabled();
    expect(screen.getByTestId('budget-edit-total')).toHaveTextContent('$0.00');
    expect(open).not.toHaveBeenCalledWith(true);
    expect(dirty).not.toHaveBeenCalledWith(true);
  });

  it('sends only the rows with an amount, and then shows the saved lines', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.type(amount('Labor'), '60000');
    expect(open).toHaveBeenLastCalledWith(true);
    expect(dirty).toHaveBeenLastCalledWith(true);
    expect(starterInput).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('button', { name: 'Save 1 line' })).toBeEnabled();
    await user.type(amount('Materials'), '48000');
    await user.type(description('Materials'), 'Steel');
    expect(screen.getByTestId('budget-edit-total')).toHaveTextContent('$108,000.00');
    await user.click(screen.getByRole('button', { name: 'Save 2 lines' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: /^Amount, / })).not.toBeInTheDocument());
    expect(createLineItem.mock.calls).toEqual([
      ['v1', { category: 'Labor', description: null, budgeted_amount: 60000 }],
      ['v1', { category: 'Materials', description: 'Steel', budgeted_amount: 48000 }],
    ]);
    expect(within(screen.getByRole('table', { name: 'Line items' })).getByText('$60,000')).toBeInTheDocument();
    expect(open).toHaveBeenLastCalledWith(false);
    expect(dirty).toHaveBeenLastCalledWith(false);
  });

  it('refuses 0: nothing is sent and the focus goes to the first wrong field', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.type(amount('Labor'), '500');
    await user.type(amount('Materials'), '0');
    await user.click(screen.getByRole('button', { name: 'Save 2 lines' }));
    expect(screen.getByText('Amount must be greater than 0')).toBeInTheDocument();
    await waitFor(() => expect(amount('Materials')).toHaveFocus());
    expect(createLineItem).not.toHaveBeenCalled();
  });

  it('asks for the amount of a row that has only a description', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.type(amount('Labor'), '500');
    await user.type(description('Vehicle'), 'Truck');
    await user.click(screen.getByRole('button', { name: 'Save 1 line' }));
    expect(screen.getByText('Enter an amount, or clear the description.')).toBeInTheDocument();
    await waitFor(() => expect(amount('Vehicle')).toHaveFocus());
    expect(createLineItem).not.toHaveBeenCalled();
  });

  it('keeps a failed row with its value and reason, and never sends a saved row again', async () => {
    const user = userEvent.setup();
    renderEditor();
    const save = createLineItem.getMockImplementation()!;
    createLineItem.mockImplementationOnce(async () => { throw Object.assign(new Error('range'), { code: '22003' }); });
    await user.type(amount('Labor'), '60000');
    await user.type(amount('Materials'), '48000');
    await user.click(screen.getByRole('button', { name: 'Save 2 lines' }));
    await waitFor(() => expect(screen.getByText(/^Not saved: /)).toBeInTheDocument());
    expect(screen.getAllByRole('textbox', { name: /^Amount, / })).toHaveLength(1);
    expect(amount('Labor')).toHaveValue('60,000');
    expect(within(screen.getByRole('table', { name: 'Line items' })).getByText('$48,000')).toBeInTheDocument();
    expect(open).toHaveBeenLastCalledWith(true);
    createLineItem.mockClear().mockImplementation(save);
    await user.click(screen.getByRole('button', { name: 'Save 1 line' }));
    await waitFor(() => expect(createLineItem.mock.calls.map((call) => call[1].category)).toEqual(['Labor']));
  });

  it('does not send a row again by itself when its result is not confirmed', async () => {
    const user = userEvent.setup();
    renderEditor();
    createLineItem.mockImplementationOnce(async () => { throw new Error('network'); });
    await user.type(amount('Labor'), '60000');
    await user.type(amount('Materials'), '48000');
    await user.click(screen.getByRole('button', { name: 'Save 2 lines' }));
    await waitFor(() => expect(screen.getByText(/^Not confirmed\./)).toBeInTheDocument());
    expect(screen.getByText('Not submitted')).toBeInTheDocument();
    createLineItem.mockClear();
    await user.click(screen.getByRole('button', { name: 'Save 1 line' }));
    await waitFor(() => expect(createLineItem.mock.calls.map((call) => call[1].category)).toEqual(['Materials']));
  });

  it('a saved row stays locked when the budget could not be read again', async () => {
    const user = userEvent.setup();
    renderEditor();
    createLineItem.mockResolvedValue({ id: 'li-1' });
    refresh.mockRejectedValue(new Error('offline'));
    await user.type(amount('Labor'), '60000');
    await user.click(screen.getByRole('button', { name: 'Save 1 line' }));
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    expect(screen.queryByRole('textbox', { name: 'Amount, Labor' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save lines' })).toBeDisabled();
  });

  it('+ Add line item opens the editor of today, and Cancel brings the untouched rows back', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.click(screen.getByRole('button', { name: '+ Add line item' }));
    expect(screen.getByLabelText('Line item category')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Amount, / })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getAllByRole('textbox', { name: /^Amount, / })).toHaveLength(10);
  });

  it('a row with input stays when another line is added', async () => {
    const user = userEvent.setup();
    const { rerender } = renderEditor();
    await user.type(amount('Labor'), '60000');
    await user.click(screen.getByRole('button', { name: '+ Add line item' }));
    expect(amount('Labor')).toHaveValue('60,000');
    lines = [line('Vehicle', 5)];
    rerender({});
    expect(screen.getAllByRole('textbox', { name: /^Amount, / })).toHaveLength(1);
    rerender({ generation: 1 });
    expect(screen.queryByRole('textbox', { name: /^Amount, / })).not.toBeInTheDocument();
  });

  it.each<[string, Props]>([
    ['a draft with a line', { lineItems: [line('Labor', 5)] }],
    ['a per-year draft', { budgetMode: 'per_year' }],
    ['a person who cannot create lines', { starter: { projectId: 'p1', targetId: 'v1', selectedId: 'v1', isDraft: true, canCreate: false, canEdit: true, generation: 0, onInputChange: starterInput } }],
  ])('shows no category rows for %s', (_name, props) => {
    renderEditor(props);
    expect(screen.queryByRole('textbox', { name: /^Amount, / })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Line items' })).toBeInTheDocument();
  });

  it('on a phone the description opens under a row that has an amount', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn() }));
    const user = userEvent.setup();
    renderEditor();
    expect(screen.queryByRole('textbox', { name: /^Description, / })).not.toBeInTheDocument();
    await user.type(amount('Labor'), '5');
    expect(description('Labor')).toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: /^Description, / })).toHaveLength(1);
  });
});
