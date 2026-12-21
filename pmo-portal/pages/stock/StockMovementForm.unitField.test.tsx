import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const { master, documents, project } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: () => null }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockMovementForm from './StockMovementForm';

const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });
const renderReceive = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider>
      <MemoryRouter initialEntries={['/stock/new/receive']}>
        <Routes>
          <Route path="/stock/new/:kind" element={<StockMovementForm />} />
          <Route path="/stock/documents" element={<p>stock documents</p>} />
          <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>
  </QueryClientProvider>,
);
beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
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
  await userEvent.click(await screen.findByRole('option', { name: /CEM - Cement 50kg/ }));
  await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), qty);
  await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), cost);
}


describe('form bar: quantities show their unit and the cost reads Biaya satuan', () => {
  it('shows the muted unit word before an item is chosen, then the item unit, in a 44 px, 16 px phone field', async () => {
    renderReceive();
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const qty = screen.getByLabelText(/^Quantity/);
    expect(qty.parentElement).toHaveTextContent('unit');
    expect(qty.className).toContain('min-h-11');
    expect(qty.className).toContain('text-base');
    await userEvent.click(screen.getByRole('combobox', { name: /^Item/ }));
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'cem');
    await userEvent.click(await screen.findByRole('option', { name: /CEM - Cement 50kg/ }));
    expect(screen.getByLabelText(/^Quantity/).parentElement).toHaveTextContent('bag');
  });

  it('labels the receive unit cost "Biaya satuan" and the empty unit "satuan" in Indonesian', async () => {
    await i18next.changeLanguage('id');
    try {
      renderReceive();
      await pickOption(await screen.findByLabelText(/^Gudang/), /SITE-A/);
      expect(screen.getByLabelText(/^Biaya satuan/)).toBeInTheDocument();
      expect(screen.getByLabelText(/^Kuantitas/).parentElement).toHaveTextContent('satuan');
    } finally {
      await i18next.changeLanguage('en');
    }
  });
});
