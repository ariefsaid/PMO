import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';
import { LineItemsSection } from './LineItemsSection';
import type { ProcurementItemRow } from '@/src/lib/db/procurementCrud';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const item = {
  id: 'it1', org_id: 'org-1', procurement_id: 'pr1', name: 'Welding wire', description: null, quantity: 24, rate: 86, amount: 2064,
  erp_docstatus: null, erp_line_amount: null, erp_modified: null,
  category_id: null, needed_by: null, work_order_id: null, discipline_id: null, stock_item_id: null,
} as ProcurementItemRow;

function renderSection(props: Partial<React.ComponentProps<typeof LineItemsSection>> = {}) {
  const onAdd = vi.fn().mockResolvedValue(undefined);
  const onUpdate = vi.fn().mockResolvedValue(undefined);
  const onPageSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <FinanceI18nTestProvider>
      <form onSubmit={onPageSubmit}>
        <LineItemsSection items={[item]} editable onAdd={onAdd} onUpdate={onUpdate} onDelete={vi.fn()} onError={vi.fn()} currency="USD" {...props} />
        <button type="submit">Save page</button>
      </form>
    </FinanceI18nTestProvider>,
  );
  return { onAdd, onUpdate, onPageSubmit };
}
const openEdit = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Edit Welding wire' }));
  return {
    name: screen.getByLabelText('Edit description for Welding wire'),
    quantity: screen.getByLabelText('Edit quantity for Welding wire'),
    price: screen.getByLabelText('Edit unit price for Welding wire'),
  };
};

beforeEach(async () => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  await financeTestI18nReady;
  await financeTestI18n.changeLanguage('en');
});
afterEach(async () => { resetActiveLocale(); await financeTestI18n.changeLanguage('en'); });

describe('#2081 the edit row works from the keyboard', () => {
  it.each(['name', 'quantity', 'price'] as const)('Enter in the %s field saves the line once and leaves the page form alone', async (field) => {
    const user = userEvent.setup();
    const { onUpdate, onPageSubmit } = renderSection();
    const fields = await openEdit(user);
    await user.clear(fields.quantity);
    await user.type(fields.quantity, '5');
    await user.click(fields[field]);
    await user.keyboard('{Enter}');
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('it1', { name: 'Welding wire', quantity: 5, rate: 86 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Welding wire' })).toHaveFocus());
    expect(onPageSubmit).not.toHaveBeenCalled();
  });

  it('a second Enter while the save is running does not save again', async () => {
    const user = userEvent.setup();
    const onUpdate = vi.fn(() => new Promise(() => {}));
    renderSection({ onUpdate });
    const fields = await openEdit(user);
    await user.click(fields.quantity);
    await user.keyboard('{Enter}{Enter}');
    expect(onUpdate).toHaveBeenCalledOnce();
  });

  it('Esc cancels the edit, saves nothing and returns to the Edit button', async () => {
    const user = userEvent.setup();
    const { onUpdate } = renderSection();
    const fields = await openEdit(user);
    await user.type(fields.quantity, '9');
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText('Edit quantity for Welding wire')).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Welding wire' })).toHaveFocus());
  });

  it('Enter on Cancel still cancels', async () => {
    const user = userEvent.setup();
    const { onUpdate } = renderSection();
    await openEdit(user);
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByLabelText('Edit quantity for Welding wire')).not.toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it.each([['en', 'Item is required.'], ['id', 'Nama item wajib diisi.']])('a cleared name shows a message and gets the focus (%s)', async (language, message) => {
    const user = userEvent.setup();
    const { onUpdate } = renderSection();
    const fields = await openEdit(user);
    await financeTestI18n.changeLanguage(language);
    await user.clear(fields.name);
    await user.click(screen.getByRole('button', { name: language === 'en' ? 'Save' : 'Simpan' }));
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(fields.name).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(fields.name).toHaveFocus());
    expect(onUpdate).not.toHaveBeenCalled();
    await user.type(fields.name, 'Rod');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a wrong price gets the focus', async () => {
    const user = userEvent.setup();
    renderSection();
    const fields = await openEdit(user);
    await user.clear(fields.price);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(fields.price).toHaveFocus());
    expect(fields.price).toHaveAttribute('aria-invalid', 'true');
  });
});

describe.each([['record page', false], ['create form', true]])('#2081 the add row works from the keyboard on the %s', (_name, createFormLayout) => {
  it('Enter adds the line and leaves the page form alone', async () => {
    const user = userEvent.setup();
    const { onAdd, onPageSubmit } = renderSection({ createFormLayout });
    await user.type(screen.getByLabelText('New item description'), 'Bolts');
    await user.type(screen.getByLabelText('New item quantity'), '3{Enter}');
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ name: 'Bolts', quantity: 3, rate: null });
    expect(onPageSubmit).not.toHaveBeenCalled();
  });

  it('Enter in an empty row does nothing', async () => {
    const user = userEvent.setup();
    const { onAdd, onPageSubmit } = renderSection({ createFormLayout });
    await user.click(screen.getByLabelText('New item description'));
    await user.keyboard('{Enter}');
    expect(onAdd).not.toHaveBeenCalled();
    expect(onPageSubmit).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('Esc clears the typed line and its messages', async () => {
    const user = userEvent.setup();
    const { onAdd } = renderSection({ createFormLayout });
    const name = screen.getByLabelText('New item description');
    await user.type(name, 'Bolts{Enter}');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(name).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('a missing name shows a message and gets the focus', async () => {
    const user = userEvent.setup();
    renderSection({ createFormLayout });
    await user.type(screen.getByLabelText('New item quantity'), '3{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('Item is required.');
    await waitFor(() => expect(screen.getByLabelText('New item description')).toHaveFocus());
  });

  it('a wrong quantity gets the focus, also while the edit row has its own error', async () => {
    const user = userEvent.setup();
    renderSection({ createFormLayout });
    const fields = await openEdit(user);
    await user.clear(fields.name);
    await user.keyboard('{Enter}');
    await user.type(screen.getByLabelText('New item description'), 'Bolts');
    await user.type(screen.getByLabelText('New item quantity'), 'x');
    await user.click(screen.getByRole('button', { name: 'Add line item' }));
    await waitFor(() => expect(screen.getByLabelText('New item quantity')).toHaveFocus());
  });
});

it('#2081 Esc in the item search closes the search and keeps the typed line', async () => {
  const user = userEvent.setup();
  renderSection({ erpItems: { loadOptions: async () => [{ value: 'ITEM-1', label: 'ITEM-1' }] } });
  const row = screen.getByTestId('line-item-add-row');
  await user.type(within(row).getByLabelText('New item quantity'), '3');
  await user.click(within(row).getByRole('combobox', { name: /ERP item/ }));
  await screen.findByRole('option', { name: /ITEM-1/ });
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument());
  expect(within(row).getByLabelText('New item quantity')).toHaveValue('3');
});
