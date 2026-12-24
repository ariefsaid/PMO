import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { axe } from 'jest-axe';
import 'jest-axe/extend-expect';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const { master, allowances } = vi.hoisted(() => ({
  master: { listItems: vi.fn() },
  allowances: { list: vi.fn(), set: vi.fn(), clear: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, allowances } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));

import MaterialAllowanceModal from './MaterialAllowanceModal';

const workItem = { id: 'b1', item_code: 'FO-01', description: 'Floor screed' };
const items = [
  { id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null },
  { id: 'i2', code: 'CAB', name: 'Cable 4mm', unit_id: 'u2', archived_at: null },
];
const onClose = vi.fn();
const renderIt = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MaterialAllowanceModal projectId="p1" workItem={workItem} onClose={onClose} /></QueryClientProvider>);
};
async function pick(search: string, option: RegExp) {
  await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), search);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listItems.mockResolvedValue(items);
  allowances.list.mockResolvedValue([
    { id: 'a1', boqItemId: 'b1', itemId: 'i1', plannedQuantity: '60' },
    { id: 'a9', boqItemId: 'b2', itemId: 'i2', plannedQuantity: '5' }, // another work item: not shown here
  ]);
  allowances.set.mockResolvedValue(undefined);
  allowances.clear.mockResolvedValue(undefined);
});

describe('Material allowance editor', () => {
  it('requires a fresh quantity after switching to an item without an allowance', async () => {
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cem', /Cement 50kg · CEM/);
    expect(screen.getByLabelText(/^Planned quantity/)).toHaveValue('60');
    await pick('cab', /Cable 4mm · CAB/);
    expect(screen.getByLabelText(/^Planned quantity/)).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
  it('FR-STK-050 lists only this work item\'s allowances, and every field is labelled (axe)', async () => {
    const { baseElement } = renderIt();
    const list = await screen.findByRole('list', { name: 'Material allowance' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('Cement 50kg · CEM')).toBeInTheDocument();
    expect(within(list).getByText(/60/)).toBeInTheDocument();
    expect(await axe(baseElement)).toHaveNoViolations();
  });

  it('FR-STK-050 sets a new item\'s planned quantity exactly as typed', async () => {
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Planned quantity/), '120.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(allowances.set).toHaveBeenCalledWith({ boqItemId: 'b1', itemId: 'i2', plannedQuantity: '120.5' }));
  });

  it('FR-STK-050 picking an item that already has an allowance prefills it and changes that allowance', async () => {
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cem', /Cement 50kg · CEM/);
    const qty = screen.getByLabelText(/^Planned quantity/);
    expect(qty).toHaveValue('60');
    await userEvent.clear(qty);
    await userEvent.type(qty, '75');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(allowances.set).toHaveBeenCalledWith({ id: 'a1', boqItemId: 'b1', itemId: 'i1', plannedQuantity: '75' }));
  });

  it('#1626 Clear asks first: nothing is written until confirmed, Cancel keeps the allowance', async () => {
    renderIt();
    const list = await screen.findByRole('list', { name: 'Material allowance' });
    await userEvent.click(within(list).getByRole('button', { name: /Clear/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Cement 50kg · CEM');
    expect(allowances.clear).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(allowances.clear).not.toHaveBeenCalled();
  });

  it('FR-STK-050 confirming Clear removes the allowance', async () => {
    renderIt();
    const list = await screen.findByRole('list', { name: 'Material allowance' });
    await userEvent.click(within(list).getByRole('button', { name: /Clear/ }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Clear allowance' }));
    await waitFor(() => expect(allowances.clear).toHaveBeenCalledWith('a1'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('#1626 an allowance on an archived item still names the item, so it can be cleared', async () => {
    master.listItems.mockImplementation(async (includeArchived: boolean) => includeArchived ? [...items, { id: 'i3', code: 'OLD', name: 'Old cement', unit_id: 'u1', archived_at: '2026-10-01' }] : items);
    allowances.list.mockResolvedValue([{ id: 'a3', boqItemId: 'b1', itemId: 'i3', plannedQuantity: '8' }]);
    renderIt();
    const list = await screen.findByRole('list', { name: 'Material allowance' });
    expect(await within(list).findByText('Old cement · OLD')).toBeInTheDocument();
  });

  it.each([['id-ID', '1.000', '1000'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a planned quantity typed "%s" is saved as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Planned quantity/), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(allowances.set).toHaveBeenCalledWith({ boqItemId: 'b1', itemId: 'i2', plannedQuantity: posted }));
  });

  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a planned quantity typed in the other convention ("%s") is refused before any write', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Planned quantity/), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a quantity above 0, at most 3 decimals.')).toBeInTheDocument();
    expect(allowances.set).not.toHaveBeenCalled();
  });

  it('an unchanged prefilled allowance is saved as the same number in Indonesian', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cem', /Cement 50kg · CEM/);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(allowances.set).toHaveBeenCalledWith({ id: 'a1', boqItemId: 'b1', itemId: 'i1', plannedQuantity: '60' }));
  });

  it('a quantity of 0 or with more than 3 decimals is refused before any write', async () => {
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Planned quantity/), '1.2345');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a quantity above 0, at most 3 decimals.')).toBeInTheDocument();
    expect(allowances.set).not.toHaveBeenCalled();
  });

  it('AC-STK-024 a refused save keeps the dialog open and says so', async () => {
    allowances.set.mockRejectedValue(Object.assign(new Error('new row violates row-level security policy'), { code: '42501' }));
    renderIt();
    await screen.findByRole('list', { name: 'Material allowance' });
    await pick('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Planned quantity/), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
  });
});
