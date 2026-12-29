import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import BudgetLineItemEditor from '../BudgetLineItemEditor';
import type { BudgetLineItemRow } from '@/src/lib/db/budgets';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const line = {
  id: 'li-1', budget_version_id: 'bv-1', category: 'Labor', description: 'Crew', budgeted_amount: 1000, fiscal_year: '2026',
} as unknown as BudgetLineItemRow;

function renderEditor(props: Partial<React.ComponentProps<typeof BudgetLineItemEditor>> = {}) {
  const onCreateLineItem = vi.fn().mockResolvedValue(undefined);
  const onUpdateLineItem = vi.fn().mockResolvedValue(undefined);
  const onPageSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onPageSubmit}>
      <BudgetLineItemEditor lineItems={[line]} currency="USD" onCreateLineItem={onCreateLineItem} onUpdateLineItem={onUpdateLineItem}
        onDeleteLineItem={vi.fn()} onSaveSuccess={vi.fn()} onOpenBuffersChange={vi.fn()} onDirtyChange={vi.fn()} fiscalYearNames={['2026']} {...props} />
      <button type="submit">Save page</button>
    </form>,
  );
  return { onCreateLineItem, onUpdateLineItem, onPageSubmit };
}
const openEdit = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: /^Edit line item/ }));
const openAdd = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '+ Add line item' }));

beforeEach(() => setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }));
afterEach(() => resetActiveLocale());

describe('#2081 the budget edit row works from the keyboard', () => {
  it.each(['Description', 'Fiscal year', 'Amount'])('Enter in %s saves the line once and leaves the page form alone', async (label) => {
    const user = userEvent.setup();
    const { onUpdateLineItem, onPageSubmit } = renderEditor();
    await openEdit(user);
    await user.click(screen.getByLabelText(label, { selector: 'input' }));
    await user.keyboard('{Enter}');
    expect(onUpdateLineItem).toHaveBeenCalledExactlyOnceWith('li-1', { category: 'Labor', description: 'Crew', budgeted_amount: 1000, fiscal_year: '2026' });
    expect(onPageSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Edit line item/ })).toHaveFocus());
  });

  it('a second Enter while the save is running does not save again', async () => {
    const user = userEvent.setup();
    const onUpdateLineItem = vi.fn(() => new Promise(() => {}));
    renderEditor({ onUpdateLineItem });
    await openEdit(user);
    await user.click(screen.getByLabelText('Amount'));
    await user.keyboard('{Enter}{Enter}{Escape}');
    expect(onUpdateLineItem).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Amount')).toBeInTheDocument();
  });

  it('Esc closes an untouched row and returns to its Edit button', async () => {
    const user = userEvent.setup();
    renderEditor();
    await openEdit(user);
    await user.click(screen.getByLabelText('Amount'));
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Edit line item/ })).toHaveFocus());
  });

  it('Esc on a changed row asks first, as Cancel does, and Discard returns to its Edit button', async () => {
    const user = userEvent.setup();
    const { onUpdateLineItem } = renderEditor();
    await openEdit(user);
    await user.type(screen.getByLabelText('Amount'), '5');
    await user.keyboard('{Escape}');
    const dialog = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    expect(onUpdateLineItem).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /^Edit line item/ })).toHaveFocus());
  });
});

describe('#2081 the budget add row works from the keyboard', () => {
  it('Enter adds the line once and returns to the add button', async () => {
    const user = userEvent.setup();
    const { onCreateLineItem, onPageSubmit } = renderEditor();
    await openAdd(user);
    await user.type(screen.getByLabelText('Line item amount'), '250{Enter}');
    expect(onCreateLineItem).toHaveBeenCalledExactlyOnceWith({ category: 'Labor', description: null, budgeted_amount: 250, fiscal_year: null });
    expect(onPageSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: '+ Add line item' })).toHaveFocus());
  });

  it('Esc closes an empty add row', async () => {
    const user = userEvent.setup();
    renderEditor();
    await openAdd(user);
    await user.click(screen.getByLabelText('Line item amount'));
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Line item amount')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: '+ Add line item' })).toHaveFocus());
  });
});

describe('#2081 a wrong budget entry gets the focus and names its error', () => {
  it.each([['edit', openEdit, 'Fiscal year', 'Amount'], ['add', openAdd, 'Line item fiscal year', 'Line item amount']] as const)('in the %s row', async (_row, open, yearLabel, amountLabel) => {
    const user = userEvent.setup();
    renderEditor();
    await open(user);
    const year = screen.getByRole('combobox', { name: yearLabel });
    const amount = screen.getByLabelText(amountLabel);
    await user.clear(year);
    await user.type(year, '1999');
    await user.clear(amount);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(year).toHaveFocus());
    expect(year).toHaveAttribute('aria-invalid', 'true');
    expect(year).toHaveAccessibleDescription('Choose a fiscal year from ERPNext, or leave it blank.');
    await user.clear(year);
    expect(year).not.toHaveAttribute('aria-invalid');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(amount).toHaveFocus());
    expect(amount).toHaveAccessibleDescription(/Enter a valid amount/);
  });
});
