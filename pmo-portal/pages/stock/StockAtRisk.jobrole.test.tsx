/**
 * AC-3285 role-job (Stock at risk): a Material Coordinator — the job role that reads guard cover
 * without seeing cost — finds the exposed locations, worst exposure first.
 *
 * Phase B adds the block's search, its filter chips (kind, project, exposed) and its Export & import
 * menu to this same journey; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({ reports: { atRisk: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { reports: h.reports } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'material_coordinator' } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import StockAtRisk from './StockAtRisk';

const atRiskRow = (over: Record<string, unknown> = {}) => ({
  warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site',
  projectId: 'p1', projectName: 'Pier rebuild', stockValue: '3000.00', coverValue: '2500.00', atRisk: '500.00', ...over,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter><StockAtRisk /></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.reports.atRisk.mockResolvedValue([
    atRiskRow(),
    atRiskRow({ warehouseId: 'w2', warehouseCode: 'SITE-C', warehouseName: 'Site C', projectId: null, projectName: null, stockValue: '750.00', coverValue: '750.00', atRisk: '0.00' }),
  ]);
});

describe('AC-3285 Stock at risk — the Material Coordinator’s job', () => {
  it('AC-3285 finds the exposed store, and the report leads with the worst exposure', async () => {
    renderPage();
    const table = await screen.findByRole('table');
    const text = table.textContent ?? '';
    // Both stores are on the report, and the exposed one reads first: the job is "which store is short".
    expect(text).toContain('SITE-A');
    expect(text).toContain('SITE-C');
    expect(text.indexOf('SITE-A')).toBeLessThan(text.indexOf('SITE-C'));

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
});
