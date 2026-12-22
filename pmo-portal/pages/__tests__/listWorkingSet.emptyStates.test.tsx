/**
 * AC-LRC-012 — empty collection vs. zero matches, for all six adopting lists (Projects, Sales,
 * Procurement, Companies, Contacts, Meetings). Each list must distinguish:
 *   - the GENUINE empty state (the collection itself has no rows) — its existing copy + create
 *     action, no clear-filter action (there is nothing to clear);
 *   - a FILTERED ZERO-MATCH state (rows exist, but the active search/filter excludes all of
 *     them) — distinct copy plus a "Clear all filters" action that restores the rows.
 *
 * `list-working-set-return` (#683). See `docs/specs/list-working-set-return.spec.md` FR-LRC-007.
 */
import { addBuilderFilter } from '@/pages/__tests__/projectFilterBuilder.helpers';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

// ── Shared hoisted fixture state, one object per entity the six pages read. ──────────────────
const {
  companiesState,
  contactsState,
  meetingsState,
  projectsState,
  pipelineState,
  lostState,
  procurementsState,
} = vi.hoisted(() => ({
  companiesState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
  contactsState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
  meetingsState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
  projectsState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
  pipelineState: {
    data: { stages: [], projects: [] } as { stages: unknown[]; projects: Array<Record<string, unknown>> },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  lostState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
  procurementsState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
}));

const noopMutations = () => ({
  mutateAsync: vi.fn().mockResolvedValue(undefined),
  isPending: false,
});

vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));

vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
// Projects' table row status control needs a QueryClientProvider this suite doesn't mount —
// stubbed exactly as pages/__tests__/Projects.atRiskFilter.test.tsx does (rendering, not status
// transitions, is under test here).
vi.mock('../../components/ProjectStatusControl', () => ({ default: () => null }));

vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => companiesState,
  // #1989: a SERVER page — the search narrows on the "server" so a filtered-to-zero page is
  // observable through the rendered directory (as the Meetings mock does).
  useCompaniesPage: ({ search }: { search: string }) => {
    const q = search.trim().toLowerCase();
    const rows = q ? companiesState.data.filter((c) => String(c.name).toLowerCase().includes(q)) : companiesState.data;
    return { data: { rows, total: rows.length }, isPending: companiesState.isPending, isError: companiesState.isError, refetch: companiesState.refetch };
  },
  useCompanyDirectoryDetails: () => ({ data: undefined, isPending: false, isError: false }),
  useCompaniesTotal: () => ({ data: companiesState.data.length }),
  useCompaniesExportAll: () => ({ mutateAsync: vi.fn().mockResolvedValue([]), isPending: false }),
  useCompanyMutations: () => ({
    create: noopMutations(),
    update: noopMutations(),
    archive: noopMutations(),
    remove: noopMutations(),
  }),
}));

vi.mock('@/src/hooks/useContacts', () => ({
  useContacts: () => contactsState,
  useContactsPage: ({ search }: { search: string }) => {
    const q = search.trim().toLowerCase();
    const rows = q ? contactsState.data.filter((c) => String(c.full_name).toLowerCase().includes(q)) : contactsState.data;
    return { data: { rows, total: rows.length }, isPending: contactsState.isPending, isError: contactsState.isError, refetch: contactsState.refetch };
  },
  useContactsTotal: () => ({ data: contactsState.data.length }),
  useContactsExportAll: () => ({ mutateAsync: vi.fn().mockResolvedValue([]), isPending: false }),
  useContactMutations: () => ({
    create: noopMutations(),
    update: noopMutations(),
    archive: noopMutations(),
    remove: noopMutations(),
  }),
}));

vi.mock('@/src/hooks/useMeetings', () => ({
  // Meetings' project/search narrowing is a SERVER query (DD-MTG-5) — simulate that so a
  // filtered-to-zero result is observable through the rendered page, not just a spy call.
  useMeetings: (params: { projectId?: string; search?: string } = {}) => ({
    ...meetingsState,
    data: params.projectId || params.search ? [] : meetingsState.data,
  }),
  // c8 pages the Meetings index; this suite renders the PAGE, so the paged read answers from the
  // same fixture state (unfiltered → the rows, narrowed → none) and the page's own empty/zero-match
  // branches stay the thing under test.
  useMeetingsPages: (params: { projectId?: string; search?: string } = {}) => ({
    ...meetingsState,
    data: { pages: [{ rows: params.projectId || params.search ? [] : meetingsState.data }] },
    total: meetingsState.data.length,
    isPartial: false,
    isPlaceholderData: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
  useMeetingMutations: () => ({
    create: noopMutations(),
    archive: noopMutations(),
    remove: noopMutations(),
  }),
}));

// `@/src/hooks/useProjects` is read by Meetings (project filter options), Projects (its own rows
// + filter option lists) and SalesPipeline (create mutation + filter option lists) — one merged
// mock satisfies every caller (compatible shapes, no caller-specific behavior needed).
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  useProjectPickerOptions: () => projectsState,
  useProject: () => ({ data: null }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
  useProjectMutations: () => ({
    create: noopMutations(),
    updateHeader: noopMutations(),
    update: noopMutations(),
    archive: noopMutations(),
  }),
}));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => ({ data: {}, isPending: false, isError: false }),
}));

vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => pipelineState,
  useLostDeals: () => lostState,
  useWonDeals: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
// usePipelineView/useProcurementView stay REAL (sessionStorage-backed, cleared in beforeEach) —
// Procurement's real default is already 'table'; SalesPipeline's real default is 'kanban', so
// its own test clicks the Table toggle first.

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => procurementsState,
  useProjectProcurements: () => procurementsState,
}));
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useCreateProcurement: () => noopMutations(),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
  useVendorOptions: () => ({ data: [] }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }),
}));

import Companies from '../Companies';
import Contacts from '../Contacts';
import Meetings from '../Meetings';
import Projects from '../Projects';
import SalesPipeline from '../SalesPipeline';
import Procurement from '../Procurement';

const CLIENT_CO = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '33333333-3333-4333-8333-333333333333';

const renderList = (Page: React.ComponentType, role = 'Admin') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpersonationProvider realRole={role as never}>
        <MemoryRouter>
          <ToastProvider>
            <Page />
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  companiesState.data = [];
  companiesState.isPending = false;
  companiesState.isError = false;
  contactsState.data = [];
  contactsState.isPending = false;
  contactsState.isError = false;
  meetingsState.data = [];
  meetingsState.isPending = false;
  meetingsState.isError = false;
  projectsState.data = [];
  projectsState.isPending = false;
  projectsState.isError = false;
  pipelineState.data = { stages: [], projects: [] };
  pipelineState.isPending = false;
  pipelineState.isError = false;
  lostState.data = [];
  lostState.isPending = false;
  lostState.isError = false;
  procurementsState.data = [];
  procurementsState.isPending = false;
  procurementsState.isError = false;
});

// ── Companies ──────────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Companies', () => {
  it('AC-LRC-012: a genuinely empty collection shows the create-first-record copy, no Clear filters action', () => {
    companiesState.data = [];
    renderList(Companies);
    expect(screen.getByText(/No companies yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /New company/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    companiesState.data = [
      { id: CLIENT_CO, name: 'Cascade Port Authority', type: 'Client', org_id: 'org-1', archived_at: null },
    ];
    renderList(Companies);
    await userEvent.type(screen.getByLabelText(/Search companies/i), 'no-such-company');
    expect(await screen.findByText(/No companies match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(screen.getByText('Cascade Port Authority')).toBeInTheDocument();
  });
});

// ── Contacts ───────────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Contacts', () => {
  it('AC-LRC-012: a genuinely empty collection shows the create-first-record copy, no Clear filters action', () => {
    contactsState.data = [];
    companiesState.data = [];
    renderList(Contacts);
    expect(screen.getByText(/No contacts yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add your first contact/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    companiesState.data = [{ id: CLIENT_CO, name: 'Cascade Port Authority', type: 'Client' }];
    contactsState.data = [
      { id: 'ct1', full_name: 'Jane Doe', company_id: CLIENT_CO, title: null, email: null, phone: null, notes: null, archived_at: null },
    ];
    renderList(Contacts);
    await userEvent.type(screen.getByLabelText(/Search contacts/i), 'no-such-contact');
    expect(await screen.findByText(/No contacts match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
  });
});

// ── Meetings ───────────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Meetings', () => {
  it('AC-LRC-012: a genuinely empty collection shows the create-first-record copy, no Clear filters action', () => {
    meetingsState.data = [];
    projectsState.data = [];
    renderList(Meetings);
    expect(screen.getByText('No meetings yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /New meeting/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered (server) zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    projectsState.data = [{ id: PROJECT_ID, name: 'Harbour Upgrade' }];
    meetingsState.data = [
      { id: 'm1', title: 'Kickoff', occurred_at: '2026-08-20T09:00:00Z', location: null, project_id: null, project: null, created_by_id: 'u1', archived_at: null, notes: [] },
    ];
    renderList(Meetings);
    await addBuilderFilter(userEvent.setup(), 'Filter by project', { value: 'Harbour Upgrade' });
    expect(await screen.findByText(/No meetings match/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: /Clear all filters/i });
    await userEvent.click(clear);
    expect(await screen.findByText('Kickoff')).toBeInTheDocument();
  });
});

// ── Projects ───────────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Projects', () => {
  it('AC-LRC-012: a genuinely empty collection shows the create-first-record copy, no Clear filters action', () => {
    projectsState.data = [];
    renderList(Projects);
    expect(screen.getByText(/No projects yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^New project$/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    projectsState.data = [
      { id: 'p1', name: 'Harbour Upgrade', code: 'P-001', status: 'Ongoing Project', project_manager_id: 'pm-1', client_id: 'c1', contract_value: 100000, currency: 'USD', budget: 80000, spent: 10000, customer_contract_ref: null, client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' } },
    ];
    renderList(Projects);
    await userEvent.type(screen.getByLabelText(/Search projects/i), 'no-such-project');
    expect(await screen.findByText(/No projects match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(await screen.findByText('Harbour Upgrade')).toBeInTheDocument();
  });
});

// ── Sales Pipeline ─────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Sales Pipeline', () => {
  it('AC-LRC-012: a genuinely empty collection (no open AND no lost deals) shows the empty copy, no Clear filters action', () => {
    pipelineState.data = { stages: [], projects: [] };
    lostState.data = [];
    renderList(SalesPipeline);
    expect(screen.getByText(/No projects yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    pipelineState.data = {
      stages: [],
      projects: [
        { id: 'op1', name: 'Northwind ERP', client_name: 'Northwind', status: 'Tender Submitted', contract_value: 100000, currency: 'USD', win_probability: 0.5 },
      ],
    };
    lostState.data = [];
    renderList(SalesPipeline);
    // SalesPipeline's real default view is 'kanban' — switch to Table to see the zero-match state.
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    await userEvent.type(screen.getByLabelText(/Search projects/i), 'no-such-deal');
    expect(await screen.findByText(/No projects match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(await screen.findByText('Northwind ERP')).toBeInTheDocument();
  });
  it('AC-LRC-012: in the Lost scope, a search that excludes existing lost projects shows the zero-match copy, not the scope-empty copy', async () => {
    pipelineState.data = {
      stages: [],
      projects: [
        { id: 'op1', name: 'Northwind ERP', client_name: 'Northwind', status: 'Tender Submitted', contract_value: 100000, currency: 'USD', win_probability: 0.5 },
      ],
    };
    lostState.data = [
      { id: 'pl1', name: 'Coastal Depot Bid', client_name: 'Coastal', status: 'Loss Tender', contract_value: 950000, currency: 'USD', win_probability: 0 },
    ];
    renderList(SalesPipeline);
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    await userEvent.click(screen.getByRole('tab', { name: /^Lost$/i }));
    expect(screen.getByText('Coastal Depot Bid')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Search projects/i), 'no-such-deal');
    expect(await screen.findByText(/No projects match these filters/i)).toBeInTheDocument();
    expect(screen.queryByText(/No lost projects/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear all filters' })).toBeInTheDocument();
  });

  it('AC-LRC-012: on the Board (default view), a search that matches no card shows the same zero-match copy + Clear all filters, which restores the cards', async () => {
    pipelineState.data = {
      stages: [],
      projects: [
        { id: 'op1', name: 'Northwind ERP', client_name: 'Northwind', status: 'Tender Submitted', contract_value: 100000, currency: 'USD', win_probability: 0.5 },
      ],
    };
    lostState.data = [];
    renderList(SalesPipeline);
    // Default view is Board (kanban) — no view switch needed to reach this state.
    await userEvent.type(screen.getByLabelText(/Search projects/i), 'no-such-deal');
    expect(await screen.findByText(/No projects match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(await screen.findByText('Northwind ERP')).toBeInTheDocument();
  });

  it('AC-LRC-012: in the Lost scope with no lost projects and no search, the scope-empty copy stays', async () => {
    pipelineState.data = {
      stages: [],
      projects: [
        { id: 'op1', name: 'Northwind ERP', client_name: 'Northwind', status: 'Tender Submitted', contract_value: 100000, currency: 'USD', win_probability: 0.5 },
      ],
    };
    lostState.data = [];
    renderList(SalesPipeline);
    await userEvent.click(screen.getByRole('tab', { name: /^Table$/i }));
    await userEvent.click(screen.getByRole('tab', { name: /^Lost$/i }));
    expect(await screen.findByText(/No lost projects/i)).toBeInTheDocument();
  });
});

// ── Procurement ────────────────────────────────────────────────────────────────────────────
describe('AC-LRC-012 — Procurement', () => {
  it('AC-LRC-012: a genuinely empty collection shows the create-first-record copy, no Clear filters action', () => {
    procurementsState.data = [];
    renderList(Procurement);
    expect(screen.getByText(/No procurements yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /New procurement/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('AC-LRC-012: a filtered zero-match shows distinct copy + Clear all filters, which restores the rows', async () => {
    procurementsState.data = [
      { id: 'pr1', title: 'Crane hire', code: 'PR-001', status: 'Requested', total_value: 5000, currency: 'USD', created_at: '2026-06-01T00:00:00Z', project: { name: 'Harbour' }, requested_by_id: 'u1', requested_by: { full_name: 'Alice' } },
    ];
    renderList(Procurement);
    // The page-level search + Clear filters live on the Board / Grouped views.
    await userEvent.click(screen.getByRole('tab', { name: /^Board$/i }));
    await userEvent.type(screen.getByLabelText(/Search procurements/i), 'no-such-request');
    expect(await screen.findByText(/No procurements match these filters/i)).toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    await userEvent.click(clear);
    expect(await screen.findByText('Crane hire')).toBeInTheDocument();
  });
});
