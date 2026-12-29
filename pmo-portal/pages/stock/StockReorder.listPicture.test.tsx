import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const { master, reorder } = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listItems: vi.fn(), listUnits: vi.fn() },
  reorder: { suggestion: vi.fn(), worklist: vi.fn(), setLevel: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reorder } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));

import StockReorder from './StockReorder';

const row = (code: string, name: string, id = code) => ({ itemId: id, itemCode: code, itemName: name, unitCode: 'm', warehouseId: 'w1', warehouseCode: 'CEN', qtyOnHand: '27', reorderLevel: '50', reorderQuantity: '60' });

const page = () => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MemoryRouter initialEntries={['/reorder']}><Routes><Route path="/reorder" element={<StockReorder />} /></Routes></MemoryRouter></ToastProvider>
  </QueryClientProvider>
);

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
});
beforeEach(() => {
  vi.clearAllMocks();
  master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'CEN', name: 'Central', kind: 'central', archived_at: null }]);
  master.listItems.mockResolvedValue([]);
  master.listUnits.mockResolvedValue([]);
  reorder.worklist.mockResolvedValue([row('CAB', 'Cable 4mm'), row('PIPE', 'Pipe')]);
});

describe('Stock reorder list picture', () => {
  it('opens on every item below its level with the total as the count', async () => {
    render(page());
    expect(await screen.findByRole('row', { name: /Cable 4mm/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Pipe/ })).toBeInTheDocument();
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 items$/);
  });

  it('says nothing is below its level when the list is empty', async () => {
    reorder.worklist.mockResolvedValue([]);
    render(page());
    expect(await screen.findByText('Nothing is below its reorder level')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('names the filters when a search matches nothing and clears the search in one step', async () => {
    render(page());
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Item' }), 'zzz');
    expect(await screen.findByText('No items match these filters.')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is below its reorder level')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(await screen.findByRole('row', { name: /Cable 4mm/ })).toBeInTheDocument();
  });

  it('reads the no-match line in Indonesian', async () => {
    render(<BahasaProvider namespaces={['ui', 'stock']}>{page()}</BahasaProvider>);
    await userEvent.type(await screen.findByRole('searchbox'), 'zzz');
    expect(await screen.findByText('Tidak ada barang yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
