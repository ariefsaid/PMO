/**
 * #2478: the search filters the stock documents register in the browser, so each typed character
 * used to filter and repaint every row before the character itself was painted. The filter now runs
 * on the deferred search value: a keystroke's urgent render keeps the rows it had, and the narrowed
 * rows land in the interruptible deferred render.
 *
 * Measurement conditions: jsdom, desktop table branch. `test/dataTableProbe.tsx` records what the
 * page hands the shared table and counts the rows it paints.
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

// ── Repository-seam-backed hooks are mocked; the page is the unit under test (mirrors StockDocuments.test.tsx). ──
const { documents } = vi.hoisted(() => ({ documents: { list: vi.fn(), count: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import StockDocuments from './StockDocuments';

/** 60 posted issues, `ISS-1` to `ISS-60`. Even numbers left the east store, odd numbers the west store. */
const docs = Array.from({ length: 60 }, (_, index) => {
  const n = index + 1;
  const west = n % 2 === 1;
  return {
    id: `d${n}`, number: `ISS-${n}`, kind: 'issue', status: 'Posted', warehouse_id: 'w1', to_warehouse_id: null,
    project_id: 'p1', occurred_on: '2026-10-30', created_by: 'u1', created_at: '2026-10-30T03:00:00Z',
    warehouse: { code: west ? 'WEST' : 'EAST', name: west ? 'West store' : 'East store' }, to_warehouse: null,
    project: { name: 'Tower A' }, author: { full_name: 'Eka Engineer' },
  };
});

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  tableProbe.reset();
  documents.list.mockResolvedValue(docs);
  documents.count.mockResolvedValue(docs.length);
});

describe('StockDocuments — typing in the search (#2478)', () => {
  it('each keystroke keeps the rows it had and paints none; the filter runs on the deferred search value', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockDocuments /></MemoryRouter></ToastProvider></QueryClientProvider>);
    const input = screen.getByRole('searchbox');
    expect(await screen.findByText('ISS-60')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('East store')).toHaveLength(25)); // The first rows show first, the rest right after.

    const since = tableProbe.renders.length;
    const typed = await typeKeystrokes(input, 'West');

    console.info(`[perf #2478] 4 keystrokes (60 stock documents): firstRenderPaints=${JSON.stringify(typed.firstRenderPaints)} burst=${JSON.stringify(paints(typed.renders))}`);
    // No keystroke's urgent render runs the filter or paints a row.
    // #2079: the search box holds the typed text, so a key may cause no table render at all (-1).
    expect(typed.firstRenderPaints.every((painted) => painted <= 0)).toBe(true);
    await waitFor(() => expect(document.body.textContent?.includes('East store')).toBe(false), { timeout: 5_000 });
    // The renders after typing settles apply the filter.
    expect(tableProbe.renders.slice(since).some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('West');
    expect(screen.getAllByText('West store')).toHaveLength(30);
    expect(screen.queryByText('East store')).not.toBeInTheDocument();
  }, 40_000); // The fixture's renders are the cost, not the assertions (see TasksTab.renderBail.test.tsx).
});
