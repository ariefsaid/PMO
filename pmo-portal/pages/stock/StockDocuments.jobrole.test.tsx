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
import { ToastProvider } from '@/src/components/ui';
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

const doc = (n: number, over: Record<string, unknown> = {}) => ({
  id: `d${n}`, number: `ISS-${n}`, kind: 'issue', status: 'Posted', warehouse_id: 'w1', to_warehouse_id: null,
  project_id: 'p1', occurred_on: '2026-10-30', created_by: 'u1', created_at: `2026-10-30T0${n}:00:00Z`,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: { name: 'Tower A' },
  author: { full_name: 'Eka Engineer' }, ...over,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter><StockDocuments /></MemoryRouter>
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
    renderPage();
    // Finds it: the register is on screen with both documents.
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    expect(screen.getByText('GRN-2')).toBeInTheDocument();

    // Narrows it to the goods receipts it keeps.
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'receive');
    await waitFor(() => expect(screen.queryByText('ISS-1')).not.toBeInTheDocument());
    expect(screen.getByText('GRN-2')).toBeInTheDocument();

    // Does the job: the document opens from its number.
    expect(screen.getByRole('link', { name: 'GRN-2' })).toHaveAttribute('href', '/stock/documents/d2');

    // Exports what is shown: the Export & import menu's Export carries the rows on screen.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });
});
