/**
 * #2478: the search filters the stock trace in the browser, so each typed character used to filter
 * and repaint every row before the character itself was painted. The filter now runs on the deferred
 * search value: a keystroke's urgent render keeps the rows it had, and the narrowed rows land in the
 * interruptible deferred render.
 *
 * Measurement conditions: jsdom, desktop table branch. `test/dataTableProbe.tsx` records what the
 * page hands the shared table and counts the rows it paints.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { paints, tableProbe, typeKeystrokes } from '@/test/dataTableProbe';
import stockEn from '@/public/locales/en/stock.json';

vi.mock('@/src/components/templates/table', async (importOriginal) =>
  (await import('@/test/dataTableProbe')).probeUiModule(await importOriginal<typeof import('@/src/components/templates/table')>()));

// ── Repository-seam-backed hooks are mocked; the page is the unit under test (mirrors StockLedger.test.tsx). ──
const { master, reports } = vi.hoisted(() => ({
  master: { listItems: vi.fn(), listItemsPage: vi.fn(), listWarehouses: vi.fn() },
  reports: { ledgerPage: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reports } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));

import StockLedger from './StockLedger';

/** 60 movements, `ISS-1` to `ISS-60`. Even numbers moved cement, odd numbers moved sand. */
const entries = Array.from({ length: 60 }, (_, index) => {
  const seq = index + 1;
  return {
    seq, id: `e${seq}`, documentId: 'd1', documentNumber: `ISS-${seq}`, documentStatus: 'Posted', kind: 'issue',
    postedAt: '2026-10-30T03:00:00Z', occurredOn: '2026-10-28', postedBy: 'u1', actorName: 'Eka Engineer',
    itemId: 'i1', itemCode: seq % 2 === 0 ? 'CEM' : 'SND', itemName: seq % 2 === 0 ? 'Cement 50kg' : 'Sand 50kg', unitCode: 'bag',
    warehouseId: 'w1', warehouseCode: 'SITE-A', projectId: 'p1', projectName: 'Tower A', boqItemId: 'b1', boqItemCode: 'W-1',
    qtyDelta: '-30', qtyAfter: '70',
  };
});

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  tableProbe.reset();
  master.listItemsPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: [{ id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null }, { id: 'i2', code: 'CAB', name: 'Cable 4mm', archived_at: null }].filter((i) => !f.ids || f.ids.includes(i.id)), total: 2 }));
  master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null }]);
  master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A', archived_at: null }]);
  reports.ledgerPage.mockResolvedValue({ rows: entries, nextBeforeSeq: null });
});

describe('StockLedger — typing in the search (#2478)', () => {
  it('each keystroke keeps the rows it had and paints none; the filter runs on the deferred search value', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}><ToastProvider>
        <MemoryRouter initialEntries={['/stock/ledger']}>
          <Routes>
            <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
            <Route path="*" element={<StockLedger />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider></QueryClientProvider>,
    );
    const input = screen.getByRole('searchbox');
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('Cement 50kg')).toHaveLength(25)); // The first rows show first, the rest right after.

    const typed = await typeKeystrokes(input, 'Sand');

    console.info(`[perf #2478] 4 keystrokes (60 ledger entries): firstRenderPaints=${JSON.stringify(typed.firstRenderPaints)} burst=${JSON.stringify(paints(typed.renders))}`);
    // No keystroke's urgent render runs the filter or paints a row.
    expect(typed.firstRenderKeptRows).toEqual([true, true, true, true]);
    expect(typed.firstRenderPaints).toEqual([0, 0, 0, 0]);
    // The deferred renders apply the filter.
    expect(typed.renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('Sand');
    expect(screen.getAllByText('Sand 50kg')).toHaveLength(30);
    expect(screen.queryByText('Cement 50kg')).not.toBeInTheDocument();
  }, 40_000); // The fixture's renders are the cost, not the assertions (see TasksTab.renderBail.test.tsx).
});
