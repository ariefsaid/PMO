import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import importEn from '@/public/locales/en/import.json';
import refusalsEn from '@/public/locales/en/refusals.json';

const h = vi.hoisted(() => ({ preview: vi.fn(), load: vi.fn(), sheet: { headers: [] as string[], rows: [] as string[][] } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stockOpening: { preview: h.preview, load: h.load } } }));
vi.mock('@/src/lib/import', async (orig) => ({ ...(await orig<typeof import('@/src/lib/import')>()), parseWorkbook: vi.fn(async () => h.sheet) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

import StockOpeningHistory from './StockOpeningHistory';

const HEADERS = ['Date', 'Location', 'Item', 'Direction', 'Quantity', 'Unit cost', 'Reference'];
const verdict = (over: Record<string, unknown>) => ({
  rowNo: 1, verdict: 'ok', message: null, locationCode: 'WH-01', itemCode: 'CEM-50', occurredOn: '2026-01-10', direction: 'in', quantity: 10,
  unitCost: 5, reference: null, zeroCost: false, runQty: 10, runVal: 50, ...over,
});

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('en', 'import', importEn, true, true);
  i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('coarse'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
beforeEach(() => { vi.clearAllMocks(); h.sheet = { headers: HEADERS, rows: [['2026-01-10', 'WH-01', 'CEM-50', 'in', '10', '5', ''], ['2026-01-10', 'WH-01', 'SAND', 'in', '4', '2', '']] }; });

// Stock opening is an import page, not a browsable list: it has no views, search or filters, so it has no All view
// and no no-match state. Its tables are the file template and the checked rows, and the count is the check summary.
describe('Stock opening list picture', () => {
  it('names the rows of the file and the rows the check accepts and refuses', async () => {
    h.preview.mockResolvedValue([verdict({}), verdict({ rowNo: 2, verdict: 'refused', message: 'OPN_OVER_ISSUE: row 2', itemCode: 'SAND' })]);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter><StockOpeningHistory /></MemoryRouter></ToastProvider></QueryClientProvider>);
    fireEvent.change(screen.getByLabelText(/Go-live date/), { target: { value: '2026-02-01' } });
    const file = new File(['x'], 'opening.xlsx');
    Object.assign(file, { arrayBuffer: async () => new ArrayBuffer(0) });
    await userEvent.upload(screen.getByTestId('opening-file'), file);
    expect(await screen.findByText(/1 accepted, 1 refused/)).toBeInTheDocument();
    expect(screen.getByText(/opening\.xlsx · 2 rows/)).toBeInTheDocument();
  });
});
