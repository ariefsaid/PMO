import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { BahasaProvider } from '@/test/bahasa';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [{ value: 'v-1', label: 'Apex Supply' }] }) }));

import { VendorQuotesTab } from '../VendorQuotesTab';

function renderTab(props: Partial<React.ComponentProps<typeof VendorQuotesTab>> = {}) {
  const onAdd = vi.fn().mockResolvedValue(undefined);
  const onPageSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onPageSubmit}>
      <VendorQuotesTab quotations={[]} canAdd canSelect={false} onAdd={onAdd} onSelect={vi.fn()} onError={vi.fn()} procurementId="proc-1" currency="USD"
        canManageFiles={false} currentUserId="u-1" {...props} />
      <button type="submit">Save page</button>
    </form>,
  );
  return { onAdd, onPageSubmit };
}
type User = ReturnType<typeof userEvent.setup>;
async function openForm(user: User, supplier = true) {
  await user.click(screen.getByTestId('add-quotation'));
  if (supplier) {
    await user.click(screen.getByRole('combobox', { name: 'Supplier' }));
    await user.click(await screen.findByRole('option', { name: /Apex Supply/ }));
  }
  return within(screen.getByTestId('add-quotation-form'));
}

beforeEach(() => setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }));
afterEach(() => resetActiveLocale());

describe('#2081 the add-quotation row works from the keyboard', () => {
  it('Enter adds the quotation once, leaves the page form alone and returns to the add button', async () => {
    const user = userEvent.setup();
    const { onAdd, onPageSubmit } = renderTab();
    const form = await openForm(user);
    await user.type(form.getByLabelText(/Quoted total/), '1500{Enter}');
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v-1', totalAmount: 1500 }));
    expect(onPageSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('add-quotation')).toHaveFocus());
  });

  it('a second Enter or an Esc while the save is running does nothing', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn(() => new Promise(() => {}));
    renderTab({ onAdd });
    const form = await openForm(user);
    await user.type(form.getByLabelText(/Quoted total/), '1500{Enter}{Enter}{Escape}');
    expect(onAdd).toHaveBeenCalledOnce();
    expect(screen.getByTestId('add-quotation-form')).toBeInTheDocument();
  });

  it('Esc cancels and returns to the add button', async () => {
    const user = userEvent.setup();
    const { onAdd } = renderTab();
    const form = await openForm(user);
    await user.type(form.getByLabelText(/Quoted total/), '1500{Escape}');
    expect(screen.queryByTestId('add-quotation-form')).not.toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('add-quotation')).toHaveFocus());
  });

  it('Esc in the open supplier list closes the list only', async () => {
    const user = userEvent.setup();
    renderTab();
    const form = await openForm(user, false);
    await user.type(form.getByLabelText(/Quoted total/), '1500');
    await user.click(form.getByRole('combobox', { name: 'Supplier' }));
    await screen.findByRole('option', { name: /Apex Supply/ });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('option')).not.toBeInTheDocument());
    expect(form.getByLabelText(/Quoted total/)).toHaveValue('1,500');
  });
});

describe('#2081 a wrong quotation entry gets the focus and names its error', () => {
  it('a missing supplier', async () => {
    const user = userEvent.setup();
    const { onAdd } = renderTab();
    const form = await openForm(user, false);
    await user.type(form.getByLabelText(/Quoted total/), '1500{Enter}');
    const supplier = form.getByRole('combobox', { name: 'Supplier' });
    await waitFor(() => expect(supplier).toHaveFocus());
    expect(supplier).toHaveAttribute('aria-invalid', 'true');
    expect(supplier).toHaveAccessibleDescription('Choose a supplier first');
    expect(onAdd).not.toHaveBeenCalled();
    await user.click(supplier);
    await user.click(await screen.findByRole('option', { name: /Apex Supply/ }));
    expect(supplier).not.toHaveAttribute('aria-invalid');
  });

  it('a wrong total', async () => {
    const user = userEvent.setup();
    renderTab();
    const form = await openForm(user);
    const total = form.getByLabelText(/Quoted total/);
    await user.type(total, '0');
    await user.click(form.getByRole('button', { name: 'Add quotation' }));
    await waitFor(() => expect(total).toHaveFocus());
    expect(total).toHaveAccessibleDescription(/Quoted total must be greater than 0/);
  });
});

it('#2081 the disabled Add quotation button says what is missing', async () => {
  const user = userEvent.setup();
  renderTab();
  const form = await openForm(user, false);
  const add = form.getByRole('button', { name: 'Add quotation' });
  expect(form.getByText('Choose a supplier first')).toBeVisible();
  expect(add).toHaveAccessibleDescription('Choose a supplier first');
  await user.click(form.getByRole('combobox', { name: 'Supplier' }));
  await user.click(await screen.findByRole('option', { name: /Apex Supply/ }));
  expect(add).toHaveAccessibleDescription('Enter the quoted total first');
  await user.type(form.getByLabelText(/Quoted total/), '5');
  expect(add).toBeEnabled();
  expect(add).not.toHaveAccessibleDescription();
});

it('#2081 the reason is in Bahasa', async () => {
  render(<BahasaProvider><VendorQuotesTab quotations={[]} canAdd canSelect={false} onAdd={vi.fn()} onSelect={vi.fn()} onError={vi.fn()} procurementId="proc-1" currency="USD" canManageFiles={false} currentUserId="u-1" /></BahasaProvider>);
  await userEvent.click(screen.getByTestId('add-quotation'));
  expect(screen.getByText('Pilih supplier dulu')).toBeVisible();
});
