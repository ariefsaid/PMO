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
  await userEvent.click(await screen.findByRole('option', { name: /Cement 50kg · CEM/ }));
  await userEvent.type(screen.getByLabelText(/^(Quantity|Kuantitas)/), qty);
  await userEvent.type(screen.getByLabelText(/^(Unit cost|Biaya satuan)/), cost);
}

describe('form bar: a failed save keeps the input and retries without a second document', () => {
  it.each([
    ['en', 'Retry', /your input is kept/i],
    ['id', 'Coba lagi', /masih ada/i],
  ])('(%s) names the problem, keeps the input, and a retry reuses the request id', async (lng, retryName, kept) => {
    await i18next.changeLanguage(lng);
    try {
      documents.create.mockRejectedValueOnce(new Error('Connection lost'));
      renderReceive();
      await fillReceipt('4', '25');
      await userEvent.click(screen.getByRole('button', { name: /^(Receive 1 item|Terima 1 barang)$/ }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting|Kirim|Simpan)/ }));
      const retry = await screen.findByRole('button', { name: retryName });
      expect(retry.closest('[role="alert"]')).toHaveTextContent(kept);
      expect(screen.getByLabelText(/^(Quantity|Kuantitas)/)).toHaveValue('4');
      expect(screen.getByLabelText(/^(Unit cost|Biaya satuan)/)).toHaveValue('25');
      await userEvent.click(retry);
      await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(2));
      expect(documents.create.mock.calls[1][1].clientRequestId).toBe(documents.create.mock.calls[0][1].clientRequestId);
      expect(await screen.findByText('document page')).toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it('an unnamed failure reads as drawn: not saved, input kept, connection or server', async () => {
    await i18next.changeLanguage('id');
    try {
      documents.create.mockRejectedValueOnce(new Error('boom'));
      renderReceive();
      await fillReceipt('4', '25');
      await userEvent.click(screen.getByRole('button', { name: 'Terima 1 barang' }));
      await userEvent.click(await screen.findByRole('button', { name: /^(Post|Posting|Kirim|Simpan)/ }));
      const retry = await screen.findByRole('button', { name: 'Coba lagi' });
      expect(retry.closest('[role="alert"]')).toHaveTextContent('Penerimaan belum tersimpan. Isian Anda masih ada. Koneksi atau server bermasalah.');
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it('does not send a second request while the first is still pending', async () => {
    documents.create.mockReturnValue(new Promise(() => {}));
    renderReceive();
    await fillReceipt('4', '25');
    await userEvent.click(screen.getByRole('button', { name: 'Receive 1 item' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    fireEvent.submit(screen.getByTestId('stock-movement-form'));
    expect(documents.create).toHaveBeenCalledTimes(1);
  });
});
