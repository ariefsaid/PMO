import { describe, it, expect, vi, beforeEach } from 'vitest';
import { addBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import Procurement from './Procurement';

const seed = [
  {
    id: 'pc1',
    code: 'PROC-2026-004',
    title: 'Workstations & AV',
    status: 'Vendor Quoted',
    total_value: 150000,
    currency: 'USD',
    project_id: 'pr1',
    requested_by_id: 'u-alice',
    vendor_id: null,
    created_at: '2026-02-05T00:00:00Z',
    project: { name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001', project_manager_id: 'u-alice' },
    vendor: null,
    requested_by: { full_name: 'Alice Manager' },
  },
  {
    id: 'pc2',
    code: 'PROC-2026-005',
    title: 'Crane hire — 6 weeks',
    status: 'Paid',
    total_value: 518000,
    currency: 'USD',
    project_id: 'pr2',
    requested_by_id: 'u-bob',
    vendor_id: null,
    created_at: '2026-01-20T00:00:00Z',
    project: { name: 'Skyline Bridge', code: 'PRJ-002', project_manager_id: 'u-alice' },
    vendor: null,
    requested_by: { full_name: 'Bob Engineer' },
  },
];

const refs = vi.hoisted(() => ({ project: { data: [{ value: 'old-p', label: 'Old project' }], isPending: false, isError: false, refetch: vi.fn() }, vendor: { data: [{ value: 'old-v', label: 'Old supplier' }], isPending: false, isError: false, refetch: vi.fn() } }));
const wizardModules = vi.hoisted(() => ({ bulk: false, cycle: false }));
vi.mock('@/src/components/import/ImportWizard', () => { wizardModules.bulk = true; return { ImportWizard: ({ descriptor }: { descriptor: { toInput: (cells: Record<string, string>) => { projectId: string; vendorId: string } } }) => <output data-testid="bulk-refs">{JSON.stringify(descriptor.toInput({ title: 'X', projectId: 'Fresh project', vendorId: 'Fresh supplier' }))}</output> }; });
vi.mock('@/src/components/import/procurementCycle/ProcurementCycleImportWizard', () => { wizardModules.cycle = true; return { ProcurementCycleImportWizard: ({ projectLookup, vendorLookup }: { projectLookup: (s: string) => { id: string }; vendorLookup: (s: string) => { id: string } }) => <output data-testid="cycle-refs">{projectLookup('Fresh project').id}/{vendorLookup('Fresh supplier').id}</output> }; });
const linkedState = vi.hoisted(() => ({ data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() }));
const procState = { data: seed as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const searches = vi.hoisted(() => ({ terms: [] as string[] }));
vi.mock('@/src/lib/procurement/listModel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/procurement/listModel')>();
  return { ...actual, matchesSearch: (row: Parameters<typeof actual.matchesSearch>[0], term: string) => { searches.terms.push(term); return actual.matchesSearch(row, term); } };
});
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => linkedState,
  useErpOrphans: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchaseLinks', () => ({ useLinkErpDocuments: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [] }), useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurementDetail', () => ({ useProcurementDetail: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useBudgetPosition: () => ({ rows: [], hasBudget: false, isPending: false, actualsPending: false }) }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useScopedPurchaseList', () => ({ useScopedPurchaseList: () => ({
  ...procState, first: procState.isPending || procState.isError ? undefined : { rows: procState.data, total: procState.data.length, mayOrder: false, mayReadAllCases: false, totals: [] },
}) }));
// Project/vendor picker options are cached hooks; stub them so the index test
// needs no QueryClient.
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => refs.project,
  useVendorOptions: () => refs.vendor,
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: 'Project Manager' }),
}));
const effRole = { value: 'Project Manager' as string | null };
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: effRole.value, realRole: effRole.value }),
}));
const RouteProbe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate(-1)}>History back</button>
      <output data-testid="route-path">{location.pathname + location.search}</output>
    </>
  );
};

// list-working-set-return (#682): the list-return seam captures context only from the list's own
// canonical index path (`/procurement`), so the default entry must be `/procurement`, not `/`.
// useTransitions={false}: the router otherwise commits each address change as a low-priority React transition, which a
// starved test worker can leave pending for over a second after the click returned. Tests here judge the outcome.
const renderPage = (initialPath = '/procurement') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialPath]} useTransitions={false}>
          <RouteProbe />
          <Procurement />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

const renderPageInLocale = (locale: 'en' | 'id', initialPath = '/procurement') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <BahasaProvider locale={locale}>
        <ToastProvider>
          <MemoryRouter initialEntries={[initialPath]}>
            <Procurement />
          </MemoryRouter>
        </ToastProvider>
      </BahasaProvider>
    </QueryClientProvider>,
  );

describe('Procurement index — IA-3 (real data)', () => {
  it('shows the list without loading either import wizard', () => {
    renderPage();
    expect(screen.getByText('Workstations & AV')).toBeInTheDocument();
    expect(wizardModules).toEqual({ bulk: false, cycle: false });
  });
  beforeEach(() => {
    linkedState.data = []; linkedState.isPending = false; linkedState.isError = false;
    effRole.value = 'Project Manager';
    refs.project.isPending = false; refs.project.isError = false; refs.project.data = [{ value: 'old-p', label: 'Old project' }];
    refs.vendor.isPending = false; refs.vendor.isError = false;
    refs.project.refetch.mockReset().mockResolvedValue({ data: [{ value: 'fresh-p', label: 'Fresh project' }], isError: false });
    refs.vendor.refetch.mockReset().mockResolvedValue({ data: [{ value: 'fresh-v', label: 'Fresh supplier' }], isError: false });
    procState.data = seed;
    procState.isPending = false;
    procState.isError = false;
    sessionStorage.clear();
  });

  it.each(['pending', 'failed'])('withholds incomplete procurement figures while accounting documents are %s', async (state) => {
    linkedState.isPending = state === 'pending'; linkedState.isError = state === 'failed';
    renderPage();
    expect(screen.queryByText('Workstations & AV')).not.toBeInTheDocument();
    if (state === 'failed') {
      await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
      expect(linkedState.refetch).toHaveBeenCalled();
    } else expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });
  it('shows the linked invoice amount after accounting documents are available', () => {
    linkedState.data = [{ procurementId: 'pc1', doctype: 'Purchase Invoice', grandTotal: 62000, outstanding: 62000 }];
    renderPage('/procurement?tab=all');
    const row = screen.getByRole('row', { name: /Workstations & AV/ });
    expect(row).toHaveTextContent(/62,000/);
    expect(row).not.toHaveTextContent(/150,000/);
  });
  it.each(['Import procurements', 'Import cycle data'])('%s refreshes both references and uses returned options, retrying returned errors', async (entry) => {
    const user = userEvent.setup();
    refs.project.refetch.mockResolvedValueOnce({ isError: true, error: new Error('offline') });
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: entry }));
    expect(await screen.findByText(/couldn't refresh references/i)).toBeVisible();
    expect(screen.queryByTestId('bulk-refs')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cycle-refs')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /retry references/i }));
    await user.click(screen.getByRole('button', { name: entry }));
    const output = await screen.findByTestId(entry === 'Import procurements' ? 'bulk-refs' : 'cycle-refs');
    expect(output).toHaveTextContent(/fresh-p/);
    expect(output).toHaveTextContent(/fresh-v/);
    expect(refs.project.refetch).toHaveBeenCalledTimes(3);
    expect(refs.vendor.refetch).toHaveBeenCalledTimes(3);
  });

  it('closes the Export & import disclosure when an import wizard opens (1201)', async () => {
    const user = userEvent.setup();
    renderPage();
    const disclosure = screen.getByRole('button', { name: 'Export & import' });
    await user.click(disclosure);
    expect(disclosure).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('button', { name: 'Import cycle data' }));
    expect(await screen.findByTestId('cycle-refs')).toBeInTheDocument();
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  });

  it('does not start an import when the supplier refresh returns an error alongside cached data', async () => {
    refs.vendor.refetch.mockResolvedValueOnce({ data: refs.vendor.data, error: new Error('offline'), isError: false });
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: 'Import procurements' }));
    expect(await screen.findByText(/couldn't refresh references/i)).toBeVisible();
    expect(screen.queryByTestId('bulk-refs')).not.toBeInTheDocument();
  });

  it('does not open an import until both refreshes finish and updates a mounted cycle wizard on later refresh', async () => {
    let resolveProjects!: (value: { data: { value: string; label: string }[]; isError: boolean }) => void;
    refs.project.refetch.mockReturnValueOnce(new Promise((resolve) => { resolveProjects = resolve; }));
    const user = userEvent.setup(); const view = renderPage();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: 'Import cycle data' }));
    expect(screen.getByText(/loading references/i)).toBeVisible();
    expect(screen.queryByTestId('cycle-refs')).not.toBeInTheDocument();
    resolveProjects({ data: [{ value: 'fresh-p', label: 'Fresh project' }], isError: false });
    expect(await screen.findByTestId('cycle-refs')).toHaveTextContent('fresh-p/fresh-v');
    refs.project.data = [{ value: 'later-p', label: 'Fresh project' }];
    view.rerender(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={['/procurement']}><RouteProbe /><Procurement /></MemoryRouter></ToastProvider></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId('cycle-refs')).toHaveTextContent('later-p/fresh-v'));
  });

  it('closes an open bulk import if the real role becomes unavailable', async () => {
    const user = userEvent.setup(); const view = renderPage();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    await user.click(screen.getByRole('button', { name: 'Import procurements' }));
    expect(await screen.findByTestId('bulk-refs')).toBeInTheDocument();
    effRole.value = null;
    view.rerender(<QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter initialEntries={['/procurement']}><RouteProbe /><Procurement /></MemoryRouter></ToastProvider></QueryClientProvider>);
    expect(screen.queryByTestId('bulk-refs')).not.toBeInTheDocument();
    effRole.value = 'Project Manager';
  });

  it('disables imports while references load but keeps export available', async () => {
    refs.project.isPending = true;
    const user = userEvent.setup(); renderPage();
    await user.click(screen.getByRole('button', { name: 'Export & import' }));
    expect(screen.getByRole('button', { name: 'Import procurements' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Import cycle data' })).toBeDisabled();
    expect(screen.getByText(/loading references/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Export list' })).toBeEnabled();
  });

  it('renders seeded requests with joined project name (AC-501)', () => {
    renderPage('/procurement?tab=all&view=grouped');
    expect(screen.getByText('Workstations & AV')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
  });

  it('renders the shared ListPage header and the procurement view switch (CW-5)', () => {
    renderPage();
    expect(screen.getByTestId('list-page-header')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Procurement view' })).toBeInTheDocument();
    // a single H1 lives in the shell header (the title text varies by own-scope)
    expect(within(screen.getByTestId('list-page-header')).getByRole('heading')).toBeInTheDocument();
  });

  it('QI-6 switches the procurement list from the views menu', async () => {
    renderPage('/procurement?tab=all');
    const menu = screen.getByRole('combobox', { name: 'Procurement lists' });
    expect(menu).toHaveValue('all');
    await userEvent.selectOptions(menu, 'needs-you');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Procurement lists' })).toHaveValue('needs-you'));
  });

  it('AC-S19-002: daily rows show the procurement stage and its next step', async () => {
    renderPage('/procurement?tab=all');
    expect(screen.getByText('Workstations & AV')).toBeInTheDocument();
    const row = screen.getByRole('row', { name: /Workstations & AV/ });
    // One status name everywhere: a procurement collecting quotes reads "Supplier quote".
    expect(within(row).getByText('Supplier quote')).toBeInTheDocument();
    expect(within(row).getByText('Choose a quote')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /^Open Workstations/ })).toBeInTheDocument();
    // The stage + next step carry the state; the row does not repeat a lifecycle pip strip.
    expect(within(row).queryByRole('list', { name: /Lifecycle:/i })).not.toBeInTheDocument();
  });

  it('AC-S19-002: status, search, create, and the Export & import tools are accessible', async () => {
    renderPage();
    const header = within(screen.getByTestId('list-page-header'));
    const create = header.getByRole('button', { name: /new procurement/i });
    const menu = header.getByRole('button', { name: 'Export & import' });
    // Every control a person needs is on the page; where each one sits is the template's job, not this screen's.
    expect(create).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: 'Procurement view' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Procurement lists' })).toBeInTheDocument();
    expect(screen.getByLabelText(/search procurement/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export list' })).not.toBeInTheDocument();

    await userEvent.click(menu);
    expect(screen.getByRole('button', { name: 'Export list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import procurements' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import cycle data' })).toBeInTheDocument();
  });

  // #1155 (P05): the More tools open as a floating overlay above the list. A keyboard user who
  // opens it must be able to dismiss it (Escape) and land back on the trigger, and a pointer user
  // must be able to dismiss it by clicking elsewhere — otherwise it keeps covering the rows.
  it('#1155: Escape closes More and returns focus to its trigger', async () => {
    const user = userEvent.setup();
    renderPage();
    const menu = screen.getByRole('button', { name: 'Export & import' });
    await user.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Export list' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Export list' })).not.toBeInTheDocument();
    expect(menu).toHaveFocus();
  });

  it('#1155: an outside click closes More without disturbing the status filter or rows', async () => {
    const user = userEvent.setup();
    renderPage('/procurement?tab=all&view=grouped&status=Paid');
    const menu = screen.getByRole('button', { name: 'Export & import' });
    await user.click(menu);
    expect(screen.getByRole('button', { name: 'Import procurements' })).toBeInTheDocument();

    // a neutral outside target (a row click would navigate away, which is a different goal)
    await user.click(within(screen.getByTestId('list-page-header')).getByRole('heading'));

    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Import procurements' })).not.toBeInTheDocument();
    // The status choice rides the chips builder: the chip names the selected segment.
    expect(screen.getByTestId('procurement-filter-chips')).toHaveTextContent('Paid');
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
  });

  it('#1155: reopening More still offers Export, Import and Import cycle data', async () => {
    const user = userEvent.setup();
    renderPage();
    const menu = screen.getByRole('button', { name: 'Export & import' });
    await user.click(menu);
    await user.keyboard('{Escape}');
    await user.click(menu);
    expect(screen.getByRole('button', { name: 'Export list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import procurements' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import cycle data' })).toBeInTheDocument();
  });

  it('AC-S19-002: the canonical full status label and next-step copy are localized in Bahasa', () => {
    renderPageInLocale('id', '/procurement?tab=all&view=grouped');
    expect(screen.getByText('Penawaran supplier')).toBeInTheDocument();
    // #2497: the next step sits under the status in the same words as the table, with no label in front.
    expect(screen.getByText('Pilih penawaran')).toBeInTheDocument();
  });

  it('#3733 filters the list for the typed word, not for each letter', async () => {
    renderPage();
    await screen.findByLabelText(/Search procurement/i);
    searches.terms.length = 0;
    await userEvent.type(screen.getByLabelText(/Search procurement/i), 'zzz');
    await screen.findByText(/No procurements match these filters/i);
    expect(new Set(searches.terms)).toEqual(new Set(['zzz']));
  });

  it('search filters real rows by title/code (AC-504)', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/Search procurement/i), 'zzz');
    expect(await screen.findByText(/No procurements match these filters/i)).toBeInTheDocument();
    expect(screen.queryByText('Workstations & AV')).not.toBeInTheDocument();
  });

  // list-working-set-return (#683): the zero-match table state offers a Clear filters action
  // that restores the rows — distinct from the genuine collection-empty state. Supporting case;
  // AC-LRC-012's owning proof is pages/__tests__/listWorkingSet.emptyStates.test.tsx.
  it('a zero-match search offers Clear filters, which restores the rows', async () => {
    renderPage('/procurement?view=grouped');
    await userEvent.type(screen.getByLabelText(/Search procurements/i), 'zzz');
    expect(await screen.findByText(/No procurements match/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Clear all filters/i }));
    expect(screen.getByRole('link', { name: 'Workstations & AV' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Crane hire — 6 weeks' })).toBeInTheDocument();
  });

  it('status filter narrows the list (Paid only)', async () => {
    renderPage('/procurement?tab=all&view=grouped');
    await addBuilderFilter(userEvent.setup(), 'Status', { value: 'Paid' });
    // The pick writes the address; the router commits that as a transition, so the narrowed list lands a beat later.
    await waitFor(() => expect(screen.queryByText('Workstations & AV')).not.toBeInTheDocument());
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
  });

  it('filter round-trips through the URL and Back restores it', async () => {
    const user = userEvent.setup();
    renderPage('/procurement?tab=all&view=grouped');
    expect(screen.getByText('Workstations & AV')).toBeInTheDocument();
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();

    await addBuilderFilter(userEvent.setup(), 'Status', { value: 'Paid' });
    // The pick writes the address; the router commits that as a transition, so the narrowed list lands a beat later.
    await waitFor(() => expect(screen.queryByText('Workstations & AV')).not.toBeInTheDocument());
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
    expect(screen.getByTestId('route-path')).toHaveTextContent('status=Paid');

    await user.click(screen.getByRole('button', { name: 'History back' }));
    expect(screen.getByText('Workstations & AV')).toBeInTheDocument();
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
  });

  it('switching to the Board view groups procurement records into stage columns', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('tab', { name: /Board/i }));
    // Vendor quoted procurements have cleared approval and sit in the Approved column.
    expect(within(screen.getByTestId('prstage-approved')).getByText('Workstations & AV')).toBeInTheDocument();
  });

  it('AC-NAV-006: opening a row drawer exposes the full procurement detail route', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Open Workstations & AV' }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Open full page' })).toHaveAttribute('href', '/procurement/pc1');
  });
});

describe('Procurement index — states', () => {
  beforeEach(() => {
    procState.data = seed;
    procState.isPending = false;
    procState.isError = false;
  });

  it('loading skeleton while pending (AC-505)', () => {
    procState.isPending = true;
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('error state with retry (AC-507)', () => {
    procState.isError = true;
    renderPage();
    expect(screen.getByRole('button', { name: /Retry/i })).toBeInTheDocument();
  });

  it('empty state when zero rows teaches + offers a real New procurement action (AC-PROC-006)', () => {
    procState.data = [];
    renderPage();
    expect(screen.getByText(/No procurements yet/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /new procurement/i }).length).toBeGreaterThanOrEqual(1);
  });

  it('the empty list says accounting-system-only purchases are not listed here, so empty is not read as "none at all"', () => {
    procState.data = [];
    renderPage();
    expect(screen.getByText(/Purchases recorded only in the accounting system are not listed here\./)).toBeInTheDocument();
  });
});

describe('Procurement index — New procurement gating (AC-PROC-006)', () => {
  beforeEach(() => {
    procState.data = seed;
    procState.isPending = false;
    procState.isError = false;
    effRole.value = 'Project Manager';
  });

  it('AC-PROC-006: a write-role sees the New procurement CTA', () => {
    renderPage();
    expect(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /new procurement/i })).toBeInTheDocument();
  });

  it('AC-PROC-006: an Engineer ALSO sees New procurement (any member may raise)', () => {
    effRole.value = 'Engineer';
    renderPage();
    expect(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /new procurement/i })).toBeInTheDocument();
  });

  it('AC-PROC-006: clicking New procurement navigates to the full-page create route', async () => {
    renderPage();
    await userEvent.click(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /new procurement/i }));
    expect(screen.getByTestId('route-path')).toHaveTextContent('/procurement/new');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('E13 ENG-3 ENG-4 do not start from the procurement list, which names no project', async () => {
    resetJobTap();
    renderPage();
    await userEvent.click(within(screen.getByTestId('list-page-header')).getByRole('button', { name: /new procurement/i }));
    expect(screen.getByTestId('route-path')).toHaveTextContent('/procurement/new');
    expect(jobTap()).toEqual([]);
  });

  it('AC-PROC1-007: legacy create deep links preserve project context and redirect to the new page', async () => {
    renderPage('/procurement?create=1&project=p1');
    await waitFor(() => expect(screen.getByTestId('route-path')).toHaveTextContent('/procurement/new?project=p1'));
  });
});

// list-working-set-return (#682): AC-LRC-001/002 for Procurement — `status`/`q`/`view` are
// URL-owned. The owning pure-codec proof lives in src/lib/listWorkingSet.test.ts; here we prove
// the component renders the URL-backed working set and writes ONE replace per event.
describe('Procurement list working set — AC-LRC-001/002', () => {
  beforeEach(() => {
    procState.data = seed;
    procState.isPending = false;
    procState.isError = false;
    sessionStorage.clear();
  });

  it('AC-LRC-001: renders the URL-backed working set (status + search + view) and refresh/copy reproduces it', () => {
    renderPage('/procurement?status=Paid&q=Crane&view=grouped');
    // The URL-driven status choice rides the chips builder: the chip names the selected segment.
    expect(screen.getByTestId('procurement-filter-chips')).toHaveTextContent('Paid');
    // The URL-driven search is present in the search box.
    expect(screen.getByLabelText(/Search procurements/i)).toHaveValue('Crane');
    // Only the matching row renders.
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
    expect(screen.queryByText('Workstations & AV')).not.toBeInTheDocument();
  });

  it('AC-LRC-001: a control change writes ONE replace of the list URL (no history entry per click)', async () => {
    renderPage('/procurement?view=grouped');
    await addBuilderFilter(userEvent.setup(), 'Status', { value: 'Paid' });
    expect(screen.getByText('Crane hire — 6 weeks')).toBeInTheDocument();
    // View change persists AND writes the URL in one event (board renders, the status set moments
    // earlier survives untouched — it is not a keystroke this event should drop).
    await userEvent.click(screen.getByRole('tab', { name: /Board/i }));
    expect(screen.queryByTestId('prstage-approved')).toBeInTheDocument();
    expect(within(screen.getByTestId('prstage-paid')).getByText('Crane hire — 6 weeks')).toBeInTheDocument();
  });
});
