import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const { reports } = vi.hoisted(() => ({ reports: { atRisk: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { reports } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
let realRole: Role = 'Project Manager';
let effectiveRole: Role | null = null;
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: effectiveRole ?? realRole }) }));

const { trackSearchUsed } = vi.hoisted(() => ({ trackSearchUsed: vi.fn() }));
vi.mock('@/src/lib/analytics', async (orig) => ({ ...(await orig<typeof import('@/src/lib/analytics')>()), trackSearchUsed }));

import StockAtRisk from './StockAtRisk';

const row = (over: Record<string, unknown> = {}) => ({
  warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site',
  projectId: 'p1', projectName: 'Pier rebuild',
  stockValue: '3000.00', coverValue: '2500.00', atRisk: '500.00', ...over,
});

const renderPage = (role: Role = 'Project Manager') => {
  realRole = role;
  effectiveRole = null;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockAtRisk /></MemoryRouter></ToastProvider></QueryClientProvider>);
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  reports.atRisk.mockResolvedValue([row(), row({ warehouseId: 'w2', warehouseCode: 'SITE-C', warehouseName: 'Site C', projectId: null, projectName: null, stockValue: '750.00', coverValue: null, atRisk: '750.00' })]);
});
afterEach(() => vi.unstubAllGlobals());

describe('StockAtRisk (#2694)', () => {
  it('uses the same name for the page and its stock tab', async () => {
    expect(stockId.atRisk.title).toBe(stockId.tabs.atRisk);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'At risk' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'At risk' })).toBeInTheDocument();
  });

  it('AC-SAR-301 the report leads with the exposed location and shows held value, cover and at risk beside it', async () => {
    renderPage();
    const table = await screen.findByRole('table');
    const first = within(table).getAllByRole('row')[1];
    expect(within(first).getByRole('rowheader')).toHaveTextContent('SITE-A');
    expect(within(first).getByText('Site A')).toBeInTheDocument();
    expect(within(first).getByText('Pier rebuild')).toBeInTheDocument();
    expect(within(first).getAllByText(/3,000/).length).toBeGreaterThan(0);
    expect(within(first).getAllByText(/2,500/).length).toBeGreaterThan(0);
    expect(within(first).getAllByText(/500/).length).toBeGreaterThan(0);
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Site ASITE-A', 'Site CSITE-C']);
  });

  it('pages locations without changing the count or summary', async () => {
    reports.atRisk.mockResolvedValue(Array.from({ length: 51 }, (_, i) => row({ warehouseId: `w${i}`, warehouseCode: `SITE-${String(i).padStart(2, '0')}`, warehouseName: `Site ${i}` })));
    renderPage();
    expect(await screen.findByText('SITE-00')).toBeInTheDocument();
    expect(screen.queryByText('SITE-50')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('SITE-50')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('51');
  });

  it('AC-SAR-301 the summary leads with the total at risk, then the total held, and counts the locations above cover', async () => {
    renderPage();
    await screen.findByText('SITE-A');
    // #3285: the figures are the list block's summary strip (no page-built <figure> elements).
    const summary = screen.getByTestId('list-page-summary');
    expect(summary).toHaveTextContent('Value at risk');
    expect(summary).toHaveTextContent(/1,250/);   // 500 + 750, summed on decimal strings
    expect(summary).toHaveTextContent('Stock value held');
    expect(summary).toHaveTextContent(/3,750/);   // 3,000 + 750
    expect(screen.getByText('1 above cover')).toBeInTheDocument();
    expect(screen.getByText('1 no cover recorded')).toBeInTheDocument();
    // The scope sentences sit behind the page help, not above the table.
    await userEvent.click(screen.getByRole('button', { name: /^About/ }));
    expect(await screen.findByText(/The risk amount includes the whole stock value at locations with no cover recorded\./)).toBeInTheDocument();
    expect(screen.getAllByText('2 locations').length).toBeGreaterThan(0);
  });

  it('shows a shared total once and does not repeat it for unrecorded cover', async () => {
    reports.atRisk.mockResolvedValue([row({ stockValue: '1386026377.00', coverValue: null, atRisk: '1386026377.00' })]);
    renderPage();
    const table = await screen.findByRole('table');
    const summary = screen.getByTestId('list-page-summary');
    expect(within(summary).getAllByText(/1\.39B/)).toHaveLength(1);
    expect(screen.getByText('1 no cover recorded')).toBeInTheDocument();
    expect(screen.queryByText(/above cover/)).not.toBeInTheDocument();
    const first = within(table).getByRole('row', { name: /SITE-A/ });
    expect(within(first).getAllByText(/1,386,026,377/)).toHaveLength(1);
  });

  it('explains missing cover in Indonesian without calling it above cover', async () => {
    i18next.addResourceBundle('id', 'stock', stockId, true, true);
    await i18next.changeLanguage('id');
    try {
      reports.atRisk.mockResolvedValue([row({ coverValue: null, atRisk: '3000.00' })]);
      renderPage();
      expect(await screen.findByText('1 tanpa perlindungan tercatat')).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /^(About|Tentang)/ }));
      expect(await screen.findByText(new RegExp(stockId.atRisk.noCoverRiskBasis.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeInTheDocument();
      expect(screen.queryByText(/di atas perlindungan/)).not.toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('en');
    }
  });

  it('counts an omitted cover value the same way as the table', async () => {
    reports.atRisk.mockResolvedValue([row({ coverValue: undefined, atRisk: '3000.00' })]);
    renderPage();
    expect(await screen.findByText('1 no cover recorded')).toBeInTheDocument();
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
    expect(screen.queryByText(/above cover/)).not.toBeInTheDocument();
  });

  it('AC-SAR-302 the money columns follow the DATA: absent when no row carries money keys', async () => {
    reports.atRisk.mockResolvedValue([{ warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', projectId: null, projectName: null }]);
    renderPage('Engineer');
    await screen.findByText('SITE-A');
    expect(screen.queryByRole('columnheader', { name: 'Stock value' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Cover' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'At risk' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('list-page-summary')).not.toBeInTheDocument();
  });

  it('AC-SAR-305 the coordinator sees guard cover on a phone without money', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    reports.atRisk.mockResolvedValue([
      { warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', uncovered: true },
      { warehouseId: 'w2', warehouseCode: 'SITE-B', warehouseName: 'Site B', warehouseKind: 'site', uncovered: false },
    ]);
    renderPage('Engineer');
    const cards = await screen.findByTestId('dt-card-branch');
    expect(within(cards).getByText(stockEn.atRisk.noGuardCover)).toBeInTheDocument();
    expect(within(cards).getByText(stockEn.atRisk.guardCovered)).toBeInTheDocument();
    expect(within(cards).queryByText('Stock value')).not.toBeInTheDocument();
  });

  it('AC-SAR-303 a location with no cover recorded shows Not recorded, never a fabricated 0', async () => {
    renderPage();
    await screen.findByText('SITE-C');
    const table = screen.getByRole('table');
    const siteC = within(table).getByRole('row', { name: /SITE-C/ });
    expect(within(siteC).getByText('Not recorded')).toBeInTheDocument();
    expect(within(siteC).queryByText('0')).not.toBeInTheDocument();
  });

  it('AC-SAR-304 no location holds stock: the empty state says so', async () => {
    reports.atRisk.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No location holds stock')).toBeInTheDocument();
  });

  it('AC-SAR-304 a failed read is an error state with a working retry, never a dead end', async () => {
    reports.atRisk.mockRejectedValue(new AppError('boom', '500'));
    renderPage();
    expect(await screen.findByText(/Stock could not be loaded/i)).toBeInTheDocument();
    reports.atRisk.mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('No location holds stock')).toBeInTheDocument();
  });

  describe('#3546 unknown source never reads as zero', () => {
    const SHOWING = /showing \d+ of \d+/i;
    const SCOPE_NO_COST = /your role does not display value or cover/i;

    it('withholds range, counts, scope and search result count while loading', async () => {
      reports.atRisk.mockReturnValue(new Promise(() => {}));
      renderPage();
      expect(await screen.findByTestId('liststate-loading')).toBeInTheDocument();
      expect(screen.queryByText(SHOWING)).not.toBeInTheDocument();
      expect(screen.queryByText(/\d+ locations?/)).not.toBeInTheDocument();
      expect(screen.queryByText(SCOPE_NO_COST)).not.toBeInTheDocument();
      expect(screen.queryByText(/Stock value per location compared/)).not.toBeInTheDocument();
      await userEvent.type(screen.getByRole('searchbox', { name: 'Location' }), 'x');
      await new Promise((r) => setTimeout(r, 600));
      expect(trackSearchUsed).not.toHaveBeenCalled();
    });

    it('withholds the same figures on failure and sends one request for a double retry', async () => {
      reports.atRisk.mockRejectedValue(new AppError('boom', '500'));
      renderPage();
      const retry = await screen.findByRole('button', { name: /retry/i });
      expect(screen.queryByText(SHOWING)).not.toBeInTheDocument();
      expect(screen.queryByText(/\d+ locations?/)).not.toBeInTheDocument();
      expect(screen.queryByText(SCOPE_NO_COST)).not.toBeInTheDocument();
      reports.atRisk.mockClear();
      reports.atRisk.mockReturnValue(new Promise(() => {}));
      retry.focus();
      await userEvent.click(retry);
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(screen.getByRole('button', { name: 'Trying again…' }));
      expect(reports.atRisk).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Trying again…' })).toHaveFocus();
    });

    it('reports a confirmed empty result and a settled list with their real figures', async () => {
      reports.atRisk.mockResolvedValue([]);
      const { unmount } = renderPage();
      expect(await screen.findByText('No location holds stock')).toBeInTheDocument();
      unmount();
      reports.atRisk.mockResolvedValue([row()]);
      renderPage();
      expect(await screen.findByRole('table')).toBeInTheDocument();
      expect(screen.getAllByText('1 location').length).toBeGreaterThan(0);
    });
  });
});
