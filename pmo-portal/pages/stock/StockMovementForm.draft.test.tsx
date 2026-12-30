// #3570: an unsaved stock movement survives an interruption and never reaches another person. Mocks follow StockMovementForm.failedSave.test.tsx.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const { master, documents, project, who } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
  who: { userId: 'me', orgId: 'org-1' },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: who.userId, org_id: who.orgId }, session: { user: { id: who.userId, last_sign_in_at: 't1' } } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';

const open = (kind = 'receive') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={[`/stock/new/${kind}`]}><Routes>
    <Route path="/stock/new/:kind" element={<StockMovementForm />} /><Route path="/stock/documents" element={<p>stock documents</p>} /><Route path="/stock/documents/:documentId" element={<p>document page</p>} />
  </Routes></MemoryRouter></ToastProvider></QueryClientProvider>,
);
const fill = async () => {
  await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
  await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg/ }));
  await userEvent.type(screen.getByLabelText(/^Quantity/), '4');
  await userEvent.type(screen.getByLabelText(/^Unit cost/), '25');
  await userEvent.type(screen.getByLabelText(/^Note/), 'Truck 2');
};
const post = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Receive 1 item' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
};

describe('an unsaved stock movement', () => {
  beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks(); who.userId = 'me'; who.orgId = 'org-1';
    master.listUnits.mockResolvedValue([{ id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null }]);
    master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null }]);
    master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'SITE-A store', kind: 'site', project_id: null, archived_at: null }]);
    master.listKeepers.mockResolvedValue(['me', 'budi'].map((user_id) => ({ warehouse_id: 'w1', user_id, org_id: 'org-1' })));
    project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
    project.identitiesByIds.mockResolvedValue([]);
    documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
    documents.create.mockResolvedValue('doc-1');
  });
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('comes back for the same kind only, says so, and is removed once posted', async () => {
    const first = open();
    await fill();
    first.unmount();
    const other = open('issue');
    expect(await screen.findByLabelText(/^Warehouse/)).toBeInTheDocument();
    expect(screen.queryByTestId('draft-restored')).toBeNull();
    other.unmount();
    open();
    expect(await screen.findByTestId('draft-restored')).toHaveTextContent(/unsaved entry from .* is back/i);
    expect(await screen.findByLabelText(/^Quantity/)).toHaveValue('4');
    expect(screen.getByLabelText(/^Unit cost/)).toHaveValue('25');
    expect(screen.getByLabelText(/^Note/)).toHaveValue('Truck 2');
    await post();
    expect(await screen.findByText('document page')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it.each([['person', 'budi', 'org-1'], ['organisation', 'me', 'org-2']])('is never offered to another %s', async (_what, user, org) => {
    const first = open();
    await fill();
    first.unmount();
    who.userId = user; who.orgId = org;
    open();
    expect(await screen.findByLabelText(/^Quantity/)).toHaveValue('');
    expect(screen.queryByTestId('draft-restored')).toBeNull();
  });

  it('goes away on Start over and on a deliberate discard', async () => {
    const first = open();
    await fill();
    first.unmount();
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Start over' }));
    expect(screen.getByLabelText(/^Quantity/)).toHaveValue('');
    expect(localStorage).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/^Note/), 'Truck 3');
    expect(localStorage).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('stock documents')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it('a post whose answer was lost is retried with the same request id after a reload, so one document is stored', async () => {
    documents.create.mockRejectedValueOnce(new Error('Connection lost'));
    const first = open();
    await fill();
    await post();
    await screen.findByRole('button', { name: 'Retry' });
    first.unmount();
    open();
    await post();
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(2));
    expect(documents.create.mock.calls[1]).toEqual(documents.create.mock.calls[0]);
  });
});
