import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

/**
 * #3630: a receipt reads the stock tags to know which material a client supplied. The real hook runs here, so a loading, a failed
 * and a switched-off read are the states the library gives, not invented ones.
 */
const { master, documents, project, listTags } = vi.hoisted(() => ({
  listTags: vi.fn(),
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/lib/repositories/stockSiteWork', () => ({ stockSiteWorkRepository: { tags: { list: listTags } } }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { settings: { get: vi.fn().mockResolvedValue({ mode: 'one_step' }) } } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';

const clientTag = { id: 'g1', name: 'Client material', zero_cost: true, paper_required: false };
const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });
// Fresh answers are not read again when the item picker mounts, so a second read can only come from Retry.
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
const renderKind = (kind: string, qc = newClient()) => render(
  <QueryClientProvider client={qc}>
    <ToastProvider>
      <MemoryRouter initialEntries={[`/stock/new/${kind}`]}>
        <Routes>
          <Route path="/stock/new/:kind" element={<StockMovementForm />} />
          <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
);
const linesRegion = () => screen.findByTestId('stock-lines-region');
const pickCement = async () => {
  await userEvent.click(await screen.findByRole('combobox', { name: /^Item/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^search /i }), 'cem');
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  listTags.mockReset().mockResolvedValue([clientTag]);
  master.listUnits.mockResolvedValue([{ id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null }]);
  master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', tag_id: 'g1', archived_at: null }]);
  master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), wh('w2', 'SITE-B')]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
  project.identitiesByIds.mockResolvedValue([]);
  documents.issuableWorkItems.mockResolvedValue([]);
  documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
  documents.create.mockResolvedValue('doc-1');
});

describe('a receipt whose stock tags could not be read (#3630)', () => {
  it('says what failed with Retry in the lines section, and never asks for a cost', async () => {
    listTags.mockRejectedValue(new Error('offline'));
    renderKind('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const lines = await linesRegion();
    expect(await within(lines).findByText('The stock tags could not be loaded.')).toBeInTheDocument();
    expect(within(lines).queryByText('The item list could not be loaded.')).not.toBeInTheDocument();
    expect(within(lines).getByRole('button', { name: /^Retry/ })).toBeEnabled();
    expect(screen.queryByLabelText(/^Unit cost/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent(stockEn.form.receiveBar.tagsFailed);
  });

  it('a failed item read keeps the item list text, even when the tags failed too', async () => {
    master.listItems.mockRejectedValue(new Error('offline'));
    listTags.mockRejectedValue(new Error('offline'));
    renderKind('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const lines = await linesRegion();
    expect(await within(lines).findByText('The item list could not be loaded.')).toBeInTheDocument();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent(stockEn.form.receiveBar.linesFailed);
  });

  it('a good retry reads only the tags again, and the client material posts at zero cost', async () => {
    listTags.mockRejectedValueOnce(new Error('offline'));
    renderKind('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(await within(await linesRegion()).findByRole('button', { name: /^Retry/ }));
    await pickCement();
    expect(await screen.findByTestId('client-material-1')).toHaveTextContent('Client material');
    expect(screen.queryByLabelText(/^Unit cost/)).not.toBeInTheDocument();
    expect(listTags).toHaveBeenCalledTimes(2);
    expect(master.listItems).toHaveBeenCalledTimes(1);
    expect(master.listUnits).toHaveBeenCalledTimes(1);
    await userEvent.type(screen.getByLabelText(/^Quantity/), '3');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0]).toMatchObject({ itemId: 'i1', quantity: '3', unitCost: '0' });
  });

  it('asks for no cost while the tags are still loading', async () => {
    let release!: (tags: unknown[]) => void;
    listTags.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    renderKind('receive');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await waitFor(() => expect(master.listItems).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toHaveTextContent(stockEn.form.receiveBar.linesLoading));
    expect(screen.queryByLabelText(/^Unit cost/)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /^Item/ })).not.toBeInTheDocument();
    release([clientTag]);
    await pickCement();
    expect(await screen.findByTestId('client-material-1')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Unit cost/)).not.toBeInTheDocument();
  });
});

describe('a movement that prices no line does not wait for the stock tags (#3630)', () => {
  it.each(['issue', 'return', 'transfer'])('%s reads no tag and shows its lines', async (kind) => {
    renderKind(kind);
    expect(await screen.findByLabelText(/^Quantity/)).toBeInTheDocument();
    expect(listTags).not.toHaveBeenCalled();
  });

  it.each(['issue', 'return', 'transfer'])('%s shows its lines after the tag read of an earlier receipt failed', async (kind) => {
    listTags.mockRejectedValue(new Error('offline'));
    const qc = newClient();
    const receipt = renderKind('receive', qc);
    await waitFor(() => expect(qc.getQueryCache().findAll({ queryKey: ['stock-tags'] })[0]?.state.status).toBe('error'));
    receipt.unmount();
    renderKind(kind, qc);
    expect(await screen.findByLabelText(/^Quantity/)).toBeInTheDocument();
    expect(screen.queryByText('The item list could not be loaded.')).not.toBeInTheDocument();
    expect(listTags).toHaveBeenCalledTimes(1);
  });
});
