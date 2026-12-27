/**
 * AC-3285 role-job (documents register): a Storekeeper — the job role that keeps a store, not a
 * manager — signs in, finds a document by its number, narrows the register to one kind, and opens
 * the document. The floor and where each control lands: docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 *
 * Phase B adds the block's search box, its + Add filter chips and its Export & import menu to this
 * same journey; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({ list: vi.fn(), count: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents: { list: h.list, count: h.count } } } }));
// The job role itself: an Engineer by access level, a Storekeeper by job.
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import StockDocuments from './StockDocuments';
import { STOCK_DOCUMENTS_PAGE_SIZE } from '@/src/lib/routeQueries/stockReads';

const doc = (n: number, over: Record<string, unknown> = {}) => ({
  id: `d${n}`, number: `ISS-${n}`, kind: 'issue', status: 'Posted', warehouse_id: 'w1', to_warehouse_id: null,
  project_id: 'p1', occurred_on: '2026-10-30', created_by: 'u1', created_at: `2026-10-30T0${n}:00:00Z`,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: { name: 'Tower A' },
  author: { full_name: 'Eka Engineer' }, ...over,
});

const renderPageAt = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}><StockDocuments /></MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  // The register read narrows by kind and status on the server; this stub plays the server.
  h.list.mockImplementation(async (f: { kind?: string } = {}) => [
    doc(1),
    doc(2, { number: 'GRN-2', kind: 'receive', project: { name: 'Jetty' } }),
  ].filter((d) => !f.kind || d.kind === f.kind));
  h.count.mockResolvedValue(2);
});

describe('AC-3285 documents register — the Storekeeper’s job', () => {
  it('AC-3285 finds the document by its number, narrows the register to one kind, and opens it', async () => {
    // Narrows it to the goods receipts it keeps: the kind is a chip, and the link carries it.
    renderPageAt('/stock/documents?kind=receive');
    expect(await screen.findByText('GRN-2')).toBeInTheDocument();
    expect(screen.queryByText('ISS-1')).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();

    // Does the job: the document opens from its number.
    expect(screen.getByRole('link', { name: 'GRN-2' })).toHaveAttribute('href', '/stock/documents/d2');

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });

  it('REQ-23 the export holds every document of the filter, not only the pages loaded (a full first page, then five more)', async () => {
    const size = STOCK_DOCUMENTS_PAGE_SIZE;
    h.list.mockImplementation(async (f: { before?: unknown } = {}) => (f.before
      ? Array.from({ length: 5 }, (_, n) => doc(size + n + 1, { created_at: `2026-09-01T00:00:${String(n).padStart(2, '0')}Z` }))
      : Array.from({ length: size }, (_, n) => doc(n + 1, { created_at: `2026-10-30T00:${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}Z` }))));
    h.count.mockResolvedValue(size + 5);
    renderPageAt('/stock/documents');
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    const menu = screen.queryAllByRole('button', { name: /export & import/i }).concat(screen.queryAllByRole('button', { name: /^options$/i }));
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(exported.exportXlsx).toHaveBeenCalled());
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBe(size + 5);
  });
});
