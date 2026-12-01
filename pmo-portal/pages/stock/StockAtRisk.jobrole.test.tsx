/**
 * AC-3285 role-job (Stock at risk): a Material Coordinator — the job role that reads guard cover
 * without seeing cost — finds the exposed location, narrows to the exposed ones and exports them.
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

const h = vi.hoisted(() => ({ reports: { atRisk: vi.fn() }, exportXlsx: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { reports: h.reports } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'material_coordinator' } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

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
  it('AC-3285 finds the exposed store, narrows to the exposed ones and exports them', async () => {
    renderPage();
    // Finds it: both stores are on screen, the exposed one leading.
    expect(await screen.findByText('SITE-A')).toBeInTheDocument();
    expect(screen.getByText('SITE-C')).toBeInTheDocument();

    // Narrows to the exposed ones, the same narrowing the summary figure applies.
    await userEvent.click(screen.getByRole('button', { name: /add filter/i }));
    await userEvent.click(await screen.findByRole('option', { name: 'At risk' }));
    await waitFor(() => expect(screen.queryByText('SITE-C')).not.toBeInTheDocument());
    expect(screen.getByText('SITE-A')).toBeInTheDocument();

    // Exports what is shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ warehouseCode: string }>;
    expect(exported.map((r) => r.warehouseCode)).toEqual(['SITE-A']);
  });
});
