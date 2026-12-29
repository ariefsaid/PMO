import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';

/**
 * #3284 role-job: a Buyer's own job on /procurement — find the purchases they raised, narrow them, and take the
 * list away as a spreadsheet. The Buyer's base access is Engineer (`builtInRoles`), so the page is walked at that
 * level with the job role stamped on the account; Engine-levelled scoping means the list is the buyer's own.
 */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const h = vi.hoisted(() => ({
  realRole: 'Engineer' as Role,
  userId: 'u-buyer',
  jobRole: 'buyer',
  rows: [] as unknown[],
  erp: [] as unknown[],
  exportXlsx: vi.fn(),
  fk: { data: [] as { value: string; label: string }[], refetch: vi.fn() },
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: h.rows, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: h.rows, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: h.erp, isPending: false, isError: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProject: () => ({ data: null }),
}));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: h.fk.data, isPending: false, isError: false, refetch: h.fk.refetch }),
  useVendorOptions: () => ({ data: [], isPending: false, isError: false, refetch: h.fk.refetch }),
}));
vi.mock('@/src/hooks/useOrderJobRoles', () => ({ useMayOrderPurchases: () => false }));
vi.mock('@/src/hooks/usePurchaseCaseRead', () => ({ usePurchaseCaseRead: () => false }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1', built_in_role: h.jobRole }, role: h.realRole }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return {
    useBuiltInRoleKey: () => h.jobRole,
    usePermission: () => (action: never, entity: never, ctx?: object) => can(action, entity, { realRole: h.realRole, ...ctx }),
  };
});
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import Procurement from './Procurement';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  code: 'PROC-001',
  title: 'Diesel for the site',
  status: 'Draft',
  total_value: 1000,
  currency: 'USD',
  project_id: 'project-a',
  requested_by_id: 'u-buyer',
  vendor_id: null,
  created_at: daysAgo(2),
  updated_at: daysAgo(1),
  budget_category: null,
  project: { name: 'Project A', code: 'PA-001', project_manager_id: 'u-pm' },
  vendor: null,
  requested_by: { full_name: 'Buyer One' },
  purchase_requests: [],
  purchase_orders: [],
  procurement_invoices: [],
  payments: [],
  ...over,
});

const renderPage = (url = '/procurement') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><ToastProvider><Procurement /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  h.realRole = 'Engineer';
  h.userId = 'u-buyer';
  h.jobRole = 'buyer';
  h.rows = [];
  h.erp = [];
  h.exportXlsx.mockClear();
  h.fk = { data: [], refetch: vi.fn() };
  sessionStorage.clear();
});

describe('#3284 the Buyer finds, filters and exports on /procurement', () => {
  it('finds the purchases they raised, and only those', () => {
    h.rows = [row(), row({ id: 'p2', title: 'Someone else’s purchase', requested_by_id: 'u-other' })];
    renderPage();
    expect(screen.getAllByText('Diesel for the site').length).toBeGreaterThan(0);
    expect(screen.queryByText('Someone else’s purchase')).not.toBeInTheDocument();
  });

  it('narrows the list with the search box, and the rows follow the term', async () => {
    h.rows = [row(), row({ id: 'p2', title: 'Cement order' })];
    renderPage();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search procurements' }), 'diesel');
    await waitFor(() => expect(screen.queryByText('Cement order')).not.toBeInTheDocument());
    expect(screen.getAllByText('Diesel for the site').length).toBeGreaterThan(0);
  });

  it('exports the list from the Export & import menu, with the columns the list shows', async () => {
    h.rows = [row()];
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    const exportItem = await screen.findByRole('button', { name: 'Export list' });
    await userEvent.click(exportItem);
    expect(h.exportXlsx).toHaveBeenCalledTimes(1);
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as [unknown[], Array<{ key: string; exportValue?: (r: unknown) => unknown }>, string];
    expect(rows).toHaveLength(1);
    expect(entity).toBe('Procurement');
    // The export carries the list's own facts; the money column follows the viewer's price visibility.
    expect(columns.map((c) => c.key)).toEqual(expect.arrayContaining(['request', 'project', 'requester', 'lifecycle', 'status', 'external-refs']));
    expect(columns[0].exportValue?.(row())).toBe('Diesel for the site');
  });
});

describe('the Equipment Officer finds the rental purchases others raised', () => {
  it('shows every row the server returned, and does not call them their own requests', async () => {
    h.jobRole = 'equipment_officer';
    h.rows = [row({ id: 'p2', title: 'Diesel crane rental', requested_by_id: 'u-other' })];
    renderPage();
    expect((await screen.findAllByText('Diesel crane rental')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/you raised/)).not.toBeInTheDocument();
  });
});
