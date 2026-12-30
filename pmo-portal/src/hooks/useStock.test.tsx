import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { documents, master, reports, reorder } = vi.hoisted(() => ({
  documents: { list: vi.fn(), count: vi.fn(), create: vi.fn(), saveDraft: vi.fn(), post: vi.fn(), cancel: vi.fn() },
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listItemTagNames: vi.fn() },
  reports: { onHand: vi.fn() },
  reorder: { setLevel: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents, master, reports, reorder } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import { useSetReorderLevel, useStockOnHand, useStockDocuments, useStockDocumentMutations, useStockItems, useStockUnits, useStockWarehouses } from './useStock';

const fullPage = (n = 50) => Array.from({ length: n }, (_, i) => ({ id: `d${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client()}>{children}</QueryClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
  documents.list.mockResolvedValue(fullPage());
  documents.count.mockResolvedValue(62);
});

describe('useStockDocuments', () => {
  it('C8 StockDocuments.tsx:56 uses the exact filter count while the list remains paged', async () => {
    const filters = { kind: 'issue' as const, status: 'Posted' as const };
    const { result } = renderHook(() => useStockDocuments(filters), { wrapper });

    await waitFor(() => expect(result.current.total).toBe(62));

    expect(documents.list).toHaveBeenCalledWith({ ...filters, limit: 50, before: undefined });
    expect(documents.count).toHaveBeenCalledWith(filters);
    expect(result.current.data?.pages).toEqual([fullPage()]);
  });

  it('1201 a first page that is not full is the whole set: its length is the total and the count is never read', async () => {
    documents.list.mockResolvedValue([{ id: 'd1' }, { id: 'd2' }]);
    const { result } = renderHook(() => useStockDocuments({}), { wrapper });
    await waitFor(() => expect(result.current.total).toBe(2));
    expect(documents.count).not.toHaveBeenCalled();
  });

  it('keeps the paged result usable when the exact count is unavailable', async () => {
    documents.list.mockResolvedValue(fullPage());
    documents.count.mockRejectedValue(new Error('count unavailable'));
    const { result } = renderHook(() => useStockDocuments({ status: 'Draft' }), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await waitFor(() => expect(documents.count).toHaveBeenCalledWith({ status: 'Draft' }));
    expect(result.current.total).toBeUndefined();
    expect(result.current.isError).toBe(false);
  });
});

describe('C8b useStock.ts:133 — a write refreshes the document count with the list', () => {
  it('a cancelled document invalidates the count key the chip reads, not only the list', async () => {
    documents.cancel.mockResolvedValue(undefined);
    const qc = client();
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useStockDocumentMutations(), {
      wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });

    await act(async () => { await result.current.cancel.mutateAsync('d1'); });

    const keys = spy.mock.calls.map((call) => JSON.stringify(call[0]?.queryKey));
    for (const root of ['stock-on-hand', 'stock-ledger', 'stock-documents', 'stock-documents-count', 'stock-document', 'stock-consumption', 'wo-stock-balance']) {
      expect(keys).toContain(JSON.stringify([root, 'org-1']));
    }
  });
});

describe('#2995 a reorder level decides which balances the below-level view shows', () => {
  it('a changed level refreshes the on-hand pages, not only the worklist', async () => {
    reorder.setLevel.mockResolvedValue(undefined);
    const qc = client();
    const page = ['stock-on-hand', 'org-1', 'page', { below: true, page: 1, pageSize: 25 }];
    qc.setQueryData(page, { rows: [] });
    const { result } = renderHook(() => useSetReorderLevel(), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await act(async () => { await result.current.mutateAsync({ warehouseId: 'w1', itemId: 'i1', level: '5' }); });
    expect(qc.getQueryState(page)?.isInvalidated).toBe(true);
  });
});

describe('master lists: the active and the full list share one read', () => {
  const rows = [{ id: 'a', archived_at: null }, { id: 'b', archived_at: '2026-11-01' }];
  it.each([
    ['units', master.listUnits, (all: boolean) => useStockUnits(all)],
    ['locations', master.listWarehouses, (all: boolean) => useStockWarehouses(all)],
    ['items', master.listItems, (all: boolean) => useStockItems(all)],
  ] as const)('%s: one read; the active list drops archived rows, the full list keeps them', async (_n, read, hook) => {
    read.mockResolvedValue(rows);
    const qc = client();
    const w = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => ({ active: hook(false), all: hook(true) }), { wrapper: w });
    await waitFor(() => expect(result.current.all.data).toEqual(rows));
    expect(result.current.active.data).toEqual([rows[0]]);
    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith(true);
  });

  it('a tag-filtered item list keeps its own read', async () => {
    master.listItems.mockResolvedValue([]);
    const { result } = renderHook(() => useStockItems({ tagId: 't1' }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(master.listItems).toHaveBeenCalledWith({ tagId: 't1' });
  });
});

describe('1201 item tag names ride the item list a screen already reads', () => {
  const tagged = [{ id: 'i1', archived_at: null, tag: { name: 'Client supplied' } }, { id: 'i2', archived_at: null, tag: null }];
  // The on-hand read hands its tag reader to the repository, as the real one does.
  const asked = async (qc: QueryClient) => {
    reports.onHand.mockImplementation((_f: unknown, readTags: () => Promise<unknown>) => readTags());
    const { result } = renderHook(() => useStockOnHand({}), { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    return result.current.data;
  };
  it('with the item list in the cache, the names come from it and no tag read starts', async () => {
    const qc = client();
    qc.setQueryData(['stock-items', 'org-1', 'all'], tagged);
    expect(await asked(qc)).toEqual([{ itemId: 'i1', tagName: 'Client supplied' }]);
    expect(master.listItemTagNames).not.toHaveBeenCalled();
    expect(master.listItems).not.toHaveBeenCalled();
  });
  it('with no item list on the screen, the narrow tagged-items read is used as before', async () => {
    master.listItemTagNames.mockResolvedValue([{ itemId: 'i9', tagName: 'Owner supplied' }]);
    expect(await asked(client())).toEqual([{ itemId: 'i9', tagName: 'Owner supplied' }]);
    expect(master.listItems).not.toHaveBeenCalled();
  });
});
