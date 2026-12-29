import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const { master, documents, project, transferSettings } = vi.hoisted(() => ({
  transferSettings: vi.fn(),
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { settings: { get: transferSettings } } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';

const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });
const renderKind = (kind: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <MemoryRouter initialEntries={[`/stock/new/${kind}`]}>
        <Routes>
          <Route path="/stock/new/:kind" element={<StockMovementForm />} />
          <Route path="/stock/transfers/new" element={<p>send transfer</p>} />
          <Route path="/stock/documents" element={<p>stock documents</p>} />
          <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
);
const renderReceive = () => renderKind('receive');
beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
  transferSettings.mockResolvedValue({ mode: 'one_step' });
  master.listUnits.mockResolvedValue([{ id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null }]);
  master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null }]);
  master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), wh('w2', 'SITE-B')]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
  project.identitiesByIds.mockResolvedValue([]);
  documents.issuableWorkItems.mockResolvedValue([]);
  documents.issueLines.mockResolvedValue([]);
  documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
  documents.create.mockResolvedValue('doc-1');
});

async function fillReceipt(qty: string, cost: string) {
  await pickOption(await screen.findByLabelText(/^(Warehouse|Gudang)/), /SITE-A/);
  await userEvent.click(screen.getByRole('combobox', { name: /^(Item|Barang)/ }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
  await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), qty);
  await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), cost);
}

describe('form bar: stock receive shows its bottom bar from the first paint', () => {
  it('shows the bar disabled while the warehouses are still loading', async () => {
    master.listWarehouses.mockReturnValue(new Promise(() => {}));
    renderReceive();
    expect(screen.getByTestId('form-bar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
  });

  it('shows the bar with the reason for the first missing step before any field is filled', async () => {
    renderReceive();
    expect(await screen.findByTestId('stock-movement-form')).toBeInTheDocument();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a warehouse first');
    expect(screen.getByRole('button', { name: 'Receive items' })).toHaveAccessibleDescription('Choose a warehouse first');
  });

  it('keeps the bar on screen, disabled with its reason, for a person who keeps no warehouse', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderReceive();
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Receive items' })).toBeDisabled();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('names the receipt and its item count once the form is complete', async () => {
    renderReceive();
    await fillReceipt('4', '25');
    expect(screen.getByRole('button', { name: 'Receive 1 item' })).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
  });
});

describe('the transfer setting is read only by a transfer (#3733)', () => {
  it.each(['receive', 'issue', 'return'])('%s asks for no transfer setting', async (kind) => {
    renderKind(kind);
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose a warehouse first'));
    expect(transferSettings).not.toHaveBeenCalled();
  });

  it('a transfer still asks, and an organisation that sends in two steps goes to the send page', async () => {
    transferSettings.mockResolvedValue({ mode: 'two_step' });
    renderKind('transfer');
    expect(await screen.findByText('send transfer')).toBeInTheDocument();
  });
});
