import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import importEn from '@/public/locales/en/import.json';
import refusalsEn from '@/public/locales/en/refusals.json';

const h = vi.hoisted(() => ({ preview: vi.fn(), load: vi.fn(), sheet: {} as { headers: string[]; rows: string[][]; textCells?: boolean[][] } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stockOpening: { preview: h.preview, load: h.load } } }));
vi.mock('@/src/lib/import', async (orig) => ({ ...(await orig<typeof import('@/src/lib/import')>()), parseWorkbook: vi.fn(async () => h.sheet) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

import StockOpeningHistory from './StockOpeningHistory';

const HEADERS = ['Date', 'Location', 'Item', 'Direction', 'Quantity', 'Unit cost', 'Reference'];
const verdict = { rowNo: 1, verdict: 'ok', message: null, locationCode: 'WH-01', itemCode: 'CEM-50', occurredOn: '2026-01-10', direction: 'in', quantity: 1250, unitCost: 5, reference: null, zeroCost: false, runQty: 1250, runVal: 6250 };

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockOpeningHistory /></MemoryRouter></ToastProvider></QueryClientProvider>);
};
const chooseFile = async () => {
  const file = new File(['x'], 'opening.xlsx');
  Object.assign(file, { arrayBuffer: async () => new ArrayBuffer(0) });
  await userEvent.upload(screen.getByTestId('opening-file'), file);
};

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('en', 'import', importEn, true, true);
  i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('coarse'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
beforeEach(() => {
  vi.clearAllMocks();
  h.preview.mockResolvedValue([verdict]);
  h.load.mockResolvedValue(['o-1']);
});

describe('opening stock history: a dotted number in a text cell (#3698)', () => {
  it('asks once, holds Confirm and the preview until answered, then sends the chosen number', async () => {
    h.sheet = { headers: HEADERS, rows: [['2026-01-10', 'WH-01', 'CEM-50', 'in', '1.250', '5', '']], textCells: [[true, true, true, true, true, true, true]] };
    renderPage();
    fireEvent.change(screen.getByLabelText(/Go-live date/), { target: { value: '2026-02-01' } });
    await chooseFile();
    const select = await screen.findByLabelText(/1\.250 in this file means/i);
    expect(screen.getByTestId('opening-confirm')).toBeDisabled();
    expect(h.preview).not.toHaveBeenCalled();
    await userEvent.selectOptions(select, 'thousands');
    await waitFor(() => expect(h.preview).toHaveBeenCalled());
    expect(h.preview.mock.calls[0][1][0]).toMatchObject({ quantity: '1250' });
    await waitFor(() => expect(screen.getByTestId('opening-confirm')).toBeEnabled());
    await userEvent.click(screen.getByTestId('opening-confirm'));
    await waitFor(() => expect(h.load).toHaveBeenCalled());
    expect(h.load.mock.calls[0][1][0]).toMatchObject({ quantity: '1250' });
  });

  it('checks the file again when the answer changes, so the preview always shows the number that is saved', async () => {
    h.sheet = { headers: HEADERS, rows: [['2026-01-10', 'WH-01', 'CEM-50', 'in', '1.250', '5', '']], textCells: [[true, true, true, true, true, true, true]] };
    renderPage();
    fireEvent.change(screen.getByLabelText(/Go-live date/), { target: { value: '2026-02-01' } });
    await chooseFile();
    const select = await screen.findByLabelText(/1\.250 in this file means/i);
    await userEvent.selectOptions(select, 'thousands');
    await waitFor(() => expect(h.preview).toHaveBeenCalledTimes(1));
    await userEvent.selectOptions(select, 'decimal');
    await waitFor(() => expect(h.preview).toHaveBeenCalledTimes(2));
    expect(h.preview.mock.calls[1][1][0]).toMatchObject({ quantity: '1.250' });
    await waitFor(() => expect(screen.getByTestId('opening-confirm')).toBeEnabled());
    await userEvent.click(screen.getByTestId('opening-confirm'));
    await waitFor(() => expect(h.load).toHaveBeenCalled());
    expect(h.load.mock.calls[0][1][0]).toMatchObject({ quantity: '1.250' });
  });

  it('draws no question block for a file with no dotted number', async () => {
    h.sheet = { headers: HEADERS, rows: [['2026-01-10', 'WH-01', 'CEM-50', 'in', '10', '5', '']], textCells: [[true, true, true, true, true, true, true]] };
    renderPage();
    await chooseFile();
    await waitFor(() => expect(screen.getByText(/opening\.xlsx/)).toBeInTheDocument());
    expect(screen.queryByTestId('number-reading-question')).toBeNull();
    expect(document.querySelector('.px-4.py-3:empty')).toBeNull();
  });
});
