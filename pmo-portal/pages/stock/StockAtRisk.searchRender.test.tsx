/**
 * #2478: the search filters the stock-at-risk report in the browser, so each typed character used
 * to filter and repaint every row before the character itself was painted. The filter now runs on
 * the deferred search value: a keystroke's urgent render keeps the rows it had, and the narrowed
 * rows land in the interruptible deferred render.
 *
 * Measurement conditions: jsdom, desktop table branch (the phone card paints its own title, so the
 * probe's row count is a desktop count here). `test/dataTableProbe.tsx` records what the page hands
 * the shared table and counts the rows it paints.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { paints, tableProbe, typeKeystrokes } from '@/test/dataTableProbe';
import stockEn from '@/public/locales/en/stock.json';

vi.mock('@/src/components/templates/table/AutoPagedDataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/table/AutoPagedDataTable')>();
  const { probeUiModule } = await import('@/test/dataTableProbe');
  const probe = probeUiModule({ DataTable: actual.AutoPagedDataTable } as typeof import('@/src/components/templates/table'));
  return { ...actual, AutoPagedDataTable: probe.DataTable };
});

// ── Repository-seam-backed hooks are mocked; the page is the unit under test (mirrors StockAtRisk.test.tsx). ──
const { reports } = vi.hoisted(() => ({ reports: { atRisk: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { reports } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));

import StockAtRisk from './StockAtRisk';

/** 60 stores, `SITE-1` to `SITE-60`. Odd numbers are south yards, even numbers north yards. */
const locations = Array.from({ length: 60 }, (_, index) => {
  const n = index + 1;
  return {
    warehouseId: `w${n}`, warehouseCode: `SITE-${n}`, warehouseName: n % 2 === 1 ? 'South yard' : 'North yard', warehouseKind: 'site',
    projectId: 'p1', projectName: 'Pier rebuild',
    stockValue: '3000.00', coverValue: '2500.00', atRisk: '500.00',
  };
});

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  tableProbe.reset();
  reports.atRisk.mockResolvedValue(locations);
});

describe('StockAtRisk — typing in the search (#2478)', () => {
  it('each keystroke keeps the rows it had and paints none; the filter runs on the deferred search value', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockAtRisk /></MemoryRouter></ToastProvider></QueryClientProvider>);
    const input = screen.getByRole('searchbox');
    expect(await screen.findByText('SITE-1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('North yard')).toHaveLength(25)); // The first rows show first, the rest right after.

    const typed = await typeKeystrokes(input, 'South');

    console.info(`[perf #2478] 5 keystrokes (60 stock locations): firstRenderPaints=${JSON.stringify(typed.firstRenderPaints)} burst=${JSON.stringify(paints(typed.renders))}`);
    // No keystroke's urgent render runs the filter or paints a row.
    expect(typed.firstRenderKeptRows).toEqual([true, true, true, true, true]);
    expect(typed.firstRenderPaints).toEqual([0, 0, 0, 0, 0]);
    // The deferred renders apply the filter.
    expect(typed.renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('South');
    expect(screen.getAllByText('South yard')).toHaveLength(30);
    expect(screen.queryByText('North yard')).not.toBeInTheDocument();
  }, 40_000); // The fixture's renders are the cost, not the assertions (see TasksTab.renderBail.test.tsx).
});
