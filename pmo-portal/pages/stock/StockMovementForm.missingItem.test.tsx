import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const { master, documents, project, role } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn(), createItem: vi.fn(), requestMissingMaterial: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
  role: { real: 'Engineer', effective: 'Engineer' },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: role.real, effectiveRole: role.effective }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [], isSuccess: true }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';

const cement = { id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null };
const pipe = { id: 'i9', code: 'PVC-1', name: 'PVC pipe', unit_id: 'u1', archived_at: null };

const open = (kind = 'receive', real: Role = 'Engineer', effective: Role = real) => {
  role.real = real; role.effective = effective;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider><MemoryRouter initialEntries={[`/stock/new/${kind}`]}><Routes>
        <Route path="/stock/new/:kind" element={<StockMovementForm />} />
      </Routes></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};
const searchItem = async (field: RegExp, text: string) => {
  await userEvent.click(await screen.findByRole('combobox', { name: field }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^search /i }), text);
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listUnits.mockResolvedValue([{ id: 'u1', code: 'pc', name: 'Piece', whole_only: true, archived_at: null }]);
  master.listItems.mockResolvedValue([cement]);
  master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'SITE-A store', kind: 'site', project_id: null, archived_at: null }]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  master.requestMissingMaterial.mockResolvedValue(1);
  project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
  project.identitiesByIds.mockResolvedValue([]);
});

/** Two lines: the first is complete, the second has only its quantity. */
async function fillFirstLine() {
  await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
  await searchItem(/^Item/, 'cem');
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg/ }));
  await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
  await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
  await userEvent.type(screen.getByLabelText(/^Quantity 2/), '7');
}
const expectKept = () => {
  expect(screen.getByLabelText(/^Warehouse/)).toHaveTextContent('SITE-A');
  expect(screen.getByRole('combobox', { name: /^Item 1/ })).toHaveTextContent('Cement 50kg');
  expect(screen.getByLabelText(/^Quantity 1/)).toHaveValue('4');
  expect(screen.getByLabelText(/^Quantity 2/)).toHaveValue('7');
};

describe('an item missing from the receive form (#2793)', () => {
  it('a stock manager adds it in the New item form and the line takes it; every other value stays', async () => {
    master.createItem.mockImplementation(async () => { master.listItems.mockResolvedValue([cement, pipe]); return pipe; });
    open('receive', 'Project Manager');
    await fillFirstLine();
    await searchItem(/^Item 2/, 'PVC pipe');
    await userEvent.click(await screen.findByRole('button', { name: 'Add "PVC pipe" as a new item' }));

    const dialog = await screen.findByRole('dialog', { name: 'New item' });
    expect(within(dialog).getByLabelText(/^Name/)).toHaveValue('PVC pipe');
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    expect(screen.queryByRole('combobox', { name: /^search /i })).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'PVC-1');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('combobox', { name: /^Item 2/ })).toHaveTextContent('PVC pipe · PVC-1'));
    expectKept();
    expect(master.createItem).toHaveBeenCalledTimes(1);
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('shows the near-duplicate warning, and Cancel goes back to the same field with the form unchanged', async () => {
    open('receive', 'Admin');
    await fillFirstLine();
    await searchItem(/^Item 2/, 'Cement  50 kgs');
    await userEvent.click(await screen.findByRole('button', { name: /as a new item/ }));
    const dialog = await screen.findByRole('dialog', { name: 'New item' });
    expect(await within(dialog).findByText(/Cement 50kg/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expectKept();
    await waitFor(() => expect(screen.getByRole('combobox', { name: /^Item 2/ })).toHaveFocus());
    expect(master.createItem).not.toHaveBeenCalled();
  });

  it('a warehouse keeper who may not add items asks for it and keeps the form', async () => {
    open();
    await fillFirstLine();
    await searchItem(/^Item 2/, 'PVC pipe');
    expect(screen.queryByRole('button', { name: /as a new item/ })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for "PVC pipe" to be added' }));
    expect(await screen.findByTestId('material-request-sent')).toBeInTheDocument();
    expect(master.requestMissingMaterial).toHaveBeenCalledTimes(1);
    expect(master.requestMissingMaterial.mock.calls[0][0]).toMatchObject({ name: 'PVC pipe', context: 'Receive goods' });
    await userEvent.keyboard('{Escape}');
    expectKept();
  });

  it.each([['issue', 'Engineer', 'Engineer'], ['receive', 'Admin', 'Engineer']] as const)('leaves the picker as it was on %s for %s viewing as %s', async (kind, real, effective) => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    open(kind, real, effective);
    await searchItem(/^Item/, 'PVC pipe');
    expect(await screen.findByText(/No item matches “PVC pipe”/)).toBeInTheDocument();
    expect(screen.queryByTestId('material-missing-help')).toBeNull();
  });
});
