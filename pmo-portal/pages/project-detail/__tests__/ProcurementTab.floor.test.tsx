import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProcurementTab from '../tabs/ProcurementTab';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

// Same mock set as ProcurementBlock.floor.test.tsx (the shared list harness) — the
// project-detail composition renders the real ProcurementBlock; its reads are faked.
// The two ERP side sections are not this row's subject.
const makeRow = (over: Record<string, unknown> = {}) => ({
  id: 'p-1', code: 'PR-1', title: 'Inverters', status: 'Vendor Invoiced', total_value: 62_000, approved_total_value: null, currency: 'USD',
  project_id: 'p1', budget_category: 'Materials', requested_by_id: 'u-requester', approved_by_id: 'u-approver', vendor_id: 'v-1',
  created_at: '2026-10-27T00:00:00.000Z', updated_at: '2026-10-27T00:00:00.000Z', status_events: [],
  project: { name: 'Site', code: 'P1' }, vendor: { name: 'Acme Supply' }, requested_by: { full_name: 'Rina Requester' },
  purchase_requests: [], purchase_orders: [], receipts: [], procurement_invoices: [{ amount: 62_000, erp_outstanding_amount: 62_000, invoice_date: '2026-10-20' }], payments: [],
  ...over,
});

const procState = vi.hoisted(() => ({ data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() }));
const procurementReadCalls = vi.hoisted(() => ({ company: [] as Array<{ enabled?: boolean }>, projects: [] as Array<string | undefined> }));
const authState = vi.hoisted(() => ({ userId: 'u-finance', role: 'Finance' }));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [{ value: 'p1', label: 'Site' }], isPending: false, isError: false, refetch: vi.fn() }),
  useVendorOptions: () => ({ data: [{ value: 'v-1', label: 'Acme Supply' }], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: (options?: { enabled?: boolean }) => { procurementReadCalls.company.push(options ?? {}); return procState; },
  useProjectProcurements: (projectId?: string) => { procurementReadCalls.projects.push(projectId); return procState; },
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isError: false, isPending: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isError: false, refetch: vi.fn() }),
}));
vi.mock('../ErpPurchasesSection', () => ({ ErpPurchasesSection: () => <section aria-label="erp purchases" /> }));
vi.mock('../ErpJournalLinesSection', () => ({ ErpJournalLinesSection: () => <section aria-label="erp journal" /> }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({ data: null }),
  useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementDetail: (id?: string) => {
    const found = (procState.data as Array<ReturnType<typeof makeRow>>).find((candidate) => candidate.id === id);
    return { data: found ? { ...found, items: [], quotations: [], invoices: found.procurement_invoices } : undefined, isPending: false, isError: false, refetch: vi.fn() };
  },
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: vi.fn(), busy: false }) }));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: authState.role, effectiveRole: authState.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: authState.userId, org_id: 'org-1' }, role: authState.role }) }));

const renderTab = (url = '/') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><ToastProvider><ProcurementTab projectId="p1" /><RouteProbe /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

const RouteProbe: React.FC = () => {
  const location = useLocation();
  return <output data-testid="route">{`${location.pathname}${location.search}`}</output>;
};

beforeEach(() => {
  procurementReadCalls.company.length = 0;
  procurementReadCalls.projects.length = 0;
  procState.data = [
    makeRow({ id: 'p-1', code: 'PR-1', title: 'Inverters', budget_category: 'Materials', requested_by_id: 'u-requester', requested_by: { full_name: 'Rina Requester' } }),
    makeRow({ id: 'p-2', code: 'PR-2', title: 'Cable trays', budget_category: 'Labor', requested_by_id: 'u-other', requested_by: { full_name: 'Budi Owner' } }),
  ];
  sessionStorage.clear();
  window.matchMedia = ((query: string) => ({ matches: query.includes('min-width:'), media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});

describe('ProcurementTab floor', () => {
  it('starts the purchase list before the accounting sections on a cold opening', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (ready: boolean) => <QueryClientProvider client={qc}><MemoryRouter><ToastProvider>
      <AfterFirstDataContext.Provider value={ready}><ProcurementTab projectId="p1" /></AfterFirstDataContext.Provider>
    </ToastProvider></MemoryRouter></QueryClientProvider>;
    const view = render(page(false));
    expect(screen.getByText('Inverters')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'erp purchases' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'erp journal' })).not.toBeInTheDocument();
    view.rerender(page(true));
    expect(screen.getByRole('region', { name: 'erp purchases' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'erp journal' })).toBeInTheDocument();
  });
  it('floor: Search narrows procurement rows to the typed title', async () => {
    renderTab();
    expect(screen.getByText('Cable trays')).toBeInTheDocument();

    await userEvent.type(screen.getByRole('searchbox', { name: /Search procurements?/i }), 'Inverters');
    expect(screen.getByText('Inverters')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Cable trays')).not.toBeInTheDocument());
  });

  it('floor: Category filter narrows rows to the chosen category', async () => {
    renderTab('/?category=Labor');

    expect(screen.getByText('Cable trays')).toBeInTheDocument();
    expect(screen.queryByText('Inverters')).not.toBeInTheDocument();
  });

  it('floor: Owner filter narrows rows to the chosen requester', async () => {
    renderTab('/?raisedBy=u-other');

    expect(screen.getByText('Cable trays')).toBeInTheDocument();
    expect(screen.queryByText('Inverters')).not.toBeInTheDocument();
  });

  it('AC-3283: project procurement exposes the shared filter chip builder', async () => {
    const user = userEvent.setup();
    renderTab();

    expect(screen.queryByRole('combobox', { name: 'Category' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Add filter$/i }));
    expect(await screen.findByRole('option', { name: 'Supplier' })).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Category' }).some((option) => !option.closest('select'))).toBe(true);
  });

  it('AC-3283: groups project procurements by category and keeps the group in the address', async () => {
    renderTab();

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'category');

    expect(screen.getByTestId('route')).toHaveTextContent('groupBy=category');
    expect(screen.getByRole('button', { name: /Materials\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Labor\s*1/ })).toBeInTheDocument();
  });

  it("PERF-1203: the project's nested Procurement table uses its project-scoped reads", () => {
    renderTab('/?tab=all&view=table');

    expect(screen.getByText('Inverters')).toBeInTheDocument();
    expect(procurementReadCalls.company.some(({ enabled }) => enabled === true)).toBe(false);
    expect(procurementReadCalls.projects).not.toContain(undefined);
    expect(procurementReadCalls.projects.every((projectId) => projectId === 'p1')).toBe(true);
  });

  it('AC-3283 reuses the procurement views and pins every view to the project', async () => {
    procState.data = [
      makeRow({ id: 'p-1', project_id: 'p1', title: 'Inverters' }),
      makeRow({ id: 'p-2', project_id: 'p1', title: 'Cable trays' }),
      makeRow({ id: 'p-3', project_id: 'p2', title: 'Other project request', project: { name: 'Other project', code: 'P2' } }),
    ];
    renderTab();

    expect(screen.getByRole('option', { name: /Needs you/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /^All/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Not in a procurement/ })).not.toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Procurement view' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search procurements' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Project' })).not.toBeInTheDocument();
    expect(screen.getByText('Inverters')).toBeInTheDocument();
    expect(screen.queryByText('Other project request')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(screen.getByRole('button', { name: 'Export list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import procurements' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import cycle data' })).toBeInTheDocument();
  });

  it('AC-3283 keeps the project on the empty-state create action', async () => {
    procState.data = [];
    renderTab();

    await userEvent.click(screen.getAllByRole('button', { name: 'New procurement' })[0]);

    expect(screen.getByTestId('route')).toHaveTextContent('/procurement/new?project=p1');
  });
});
