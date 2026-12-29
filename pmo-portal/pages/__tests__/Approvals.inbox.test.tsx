import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';

/**
 * AC-IXD-PROC-W5-3 — the promoted `/approvals` two-section role-aware inbox (N6).
 *   Procurement section: PRs in Requested the role may approve + not-self (SoD-a).
 *     Rows PREVIEW IN PLACE (expand) with adjacent Approve/Reject — no drill-in
 *     (intent-fix-wave IF-A / AC-IFW-PROC-01, replacing the CW-6 route-away).
 *   Timesheet section: the enhanced ApprovalsQueue.
 *   Role-awareness: eligible managers also receive their timesheet queue.
 */
const navigateMock = vi.fn();
const { bulkPurchase, bulkSheet, settleBatch } = vi.hoisted(() => ({ bulkPurchase: vi.fn(), bulkSheet: vi.fn(), settleBatch: vi.fn() }));
const detailRead = { isError: false, refetch: vi.fn() };
// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useExternalDomainOwnership', () => ({ useExternalDomainOwnership: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useOrderRoleNames', () => ({ useOrderRoleNames: () => undefined }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()), useMedicalReleases: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useRevenueMode', () => ({ useRevenueMode: () => 'native' }));
const { authorityFrom } = vi.hoisted(() => ({ authorityFrom: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: authorityFrom } }));

vi.mock('react-router', async () => {
  const actual = await vi.importActual<typeof import('react-router')>('react-router');
  return { ...actual, useNavigate: () => navigateMock };
});

// MemoryRouter `initialEntries` carries the ?scope= deep-link; the page reads it via
// useSearchParams (real, not mocked) to select the active section tab.

const procRows = [
  { id: 'pr1', title: 'Steel beams', code: 'PR-001', status: 'Requested', requested_by_id: 'other-1', total_value: 48000, currency: 'USD', created_at: '2026-06-01T00:00:00Z', project: { name: 'Apollo', code: 'PRJ-014' }, requested_by: { full_name: 'Sam Vendor' } },
  { id: 'pr2', title: 'Crane rental', code: 'PR-002', status: 'Requested', requested_by_id: 'me', total_value: 12000, currency: 'USD', created_at: '2026-06-02T00:00:00Z', project: { name: 'Apollo', code: 'PRJ-014' }, requested_by: { full_name: 'Me' } }, // own → excluded
  { id: 'pr3', title: 'Already approved', code: 'PR-003', status: 'Approved', requested_by_id: 'other-2', total_value: 9000, currency: 'USD', created_at: '2026-06-03T00:00:00Z', project: null, requested_by: { full_name: 'Other' } }, // not Requested → excluded
];

const procState = { data: procRows as unknown[], isPending: false, isError: false };
const tsRefetch = vi.fn();
const tsState = { data: [{ id: 's1', status: 'Submitted', week_start_date: '2026-06-01', owner: { full_name: 'Anita Rao' }, entries: [{ project_id: 'pA', entry_date: '2026-06-01', hours: 8, project: { name: 'Apollo', code: 'PRJ-014' } }] }] as unknown[], isPending: false, isError: false };
const expenseState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const invoiceState = { rows: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };
const reopenableState = { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() };

// The scope control is a button group in the list toolbar; a queue row can share a name with a scope.
const scopeButton = (name: RegExp) => within(screen.getByRole('group', { name: 'Approvals scope' })).getByRole('button', { name });
const queryScopeButton = (name: RegExp) => {
  const group = screen.queryByRole('group', { name: 'Approvals scope' });
  return group ? within(group).queryByRole('button', { name }) : null;
};

function retryForError(message: RegExp) {
  const alert = screen.getAllByRole('alert').find((node) => message.test(node.textContent ?? ''));
  if (!alert) throw new Error(`Expected an error alert matching ${message}`);
  return within(alert).getByRole('button', { name: /retry/i });
}

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ ...procState, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useReopenableApprovedTimesheets: () => reopenableState,
  useTimesheetsAwaitingApproval: () => ({ ...tsState, refetch: tsRefetch }),
  useTimesheetMutations: () => ({
    approve: { mutate: vi.fn(), mutateAsync: bulkSheet, isPending: false },
    settleBatch,
    reject: { mutate: vi.fn(), isPending: false },
    reopenApproved: { mutate: vi.fn(), isPending: false },
    attestNoErpDocument: { mutate: vi.fn(), isPending: false },
  }),
  // P3b: `PushAttentionSection` renders inside Approvals, so this mock must carry the hook it calls
  // or the whole page throws on render. Empty + settled = the section renders nothing, which keeps
  // these role-aware-section assertions about the queues themselves, exactly as they were written.
  usePushesNeedingAttention: () => ({
    data: [],
    isPending: false,
    isError: false,
    retry: { mutate: vi.fn(), isPending: false },
  }),
  useEmployeeLinkConfirm: () => ({
    links: { data: [], isPending: false, isError: false },
    confirm: { mutate: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, role: 'Project Manager' }),
}));

// IF-A: the procurement section now renders <ProcurementApprovalRow>, which expands
// in place (react-query detail) instead of routing away. Mock its hooks like the row's
// own unit test, so the page test stays hermetic (no real QueryClientProvider needed).
// A request's own line items, keyed by id, so a test can prove the preview follows the selection.
const detailItems: Record<string, Array<{ id: string; name: string; quantity: number; rate: number; amount: number; description: null }>> = {};
vi.mock('@/src/hooks/useProcurementDetail', () => ({
  useProcurementBulkTransition: () => ({ mutateAsync: bulkPurchase }),
  useProcurementDetail: (id?: string) => ({
    data: {
      id: id ?? 'pr1',
      title: 'Steel beams',
      project: { name: 'Apollo', code: 'PRJ-014', status: 'Tender Submitted' },
      vendor: null,
      items: (id && detailItems[id]) || [{ id: 'li1', name: 'Beam', quantity: 1, rate: 48000, amount: 48000, description: null }],
      purchase_requests: [], rfqs: [], quotations: [], purchase_orders: [], receipts: [], invoices: [], payments: [],
    },
    isPending: false,
    isError: detailRead.isError,
    refetch: detailRead.refetch,
  }),
  useProcurementMutations: () => ({ transition: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>();
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn() }) };
});
vi.mock('@/src/components/procurement/DecisionSupportPanel', () => ({
  DecisionSupportPanel: ({ projectName, projectStatus, captionInTooltip, onEvidenceStateChange }: { projectName?: string | null; projectStatus?: string | null; captionInTooltip?: boolean; onEvidenceStateChange?: (state: 'ready') => void }) => {
    useEffect(() => { onEvidenceStateChange?.('ready'); }, [onEvidenceStateChange]);
    return <div data-testid="decision-support" data-project-status={projectStatus ?? ''} data-caption-in-tooltip={captionInTooltip ? 'yes' : 'no'}>Budget · {projectName}</div>;
  },
}));

vi.mock('@/src/hooks/useMaterialRequests', () => ({ useMaterialRequest: () => ({ data: undefined, isPending: true, isError: false, refetch: () => {} }), useStepPins: () => ({ data: [] }), useWaitingForMe: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaimsAwaitingDecision: () => expenseState,
  useExpenseClaimLines: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useExpenseClaimMutations: () => ({ transition: { mutateAsync: vi.fn(), isPending: false }, recordReturn: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useExpenseReceipts', () => ({ useExpenseReceipts: () => ({ list: { data: [], isPending: false, isError: false, refetch: vi.fn() }, download: vi.fn() }) }));
vi.mock('@/pages/approvals/SalesInvoiceApprovalSection', () => ({ SalesInvoiceApprovalSection: () => null }));
vi.mock('@/pages/approvals/ImprestApprovalSection', () => ({ ImprestApprovalSection: () => null }));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({ useInvoicesAwaitingViewer: () => invoiceState }));
import ApprovalsPage from '../Approvals';
import { listTimesheetsAwaitingApproval } from '@/src/lib/db/timesheetTransition';

const pageAs = (realRole: Role, initialPath = '/approvals') =>
    <MemoryRouter initialEntries={[initialPath]}>
      <ImpersonationProvider realRole={realRole}>
        <ToastProvider>
          <ApprovalsPage />
          <LocationProbe />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>;
const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="approval-location">{location.pathname}{location.search}</output>;
};
const renderAs = (realRole: Role, initialPath = '/approvals') => render(pageAs(realRole, initialPath));

beforeEach(() => {
  navigateMock.mockReset();
  bulkPurchase.mockReset().mockResolvedValue(undefined);
  bulkSheet.mockReset().mockResolvedValue(undefined);
  settleBatch.mockReset().mockResolvedValue(undefined);
  procState.data = procRows;
  procState.isPending = false;
  procState.isError = false;
  detailRead.isError = false;
  detailRead.refetch.mockReset();
  tsState.data = [{ id: 's1', status: 'Submitted', week_start_date: '2026-06-01', owner: { full_name: 'Anita Rao' }, entries: [{ project_id: 'pA', entry_date: '2026-06-01', hours: 8, project: { name: 'Apollo', code: 'PRJ-014' } }] }];
  tsState.isPending = false;
  tsState.isError = false;
  expenseState.data = [];
  expenseState.isPending = false;
  expenseState.isError = false;
  invoiceState.rows = [];
  invoiceState.isPending = false;
  invoiceState.isError = false;
  reopenableState.data = [];
  reopenableState.isPending = false;
  reopenableState.isError = false;
  reopenableState.refetch.mockReset();
  tsRefetch.mockReset();
});

describe('AC-IXD-PROC-W5-3: Approvals inbox — role-aware sections', () => {
  it('an approver searches across the inbox while keeping the selected queue and URL in sync', async () => {
    const user = userEvent.setup();
    renderAs('Project Manager');
    const queue = screen.getByRole('region', { name: /Approvals queue/i });
    const search = screen.getByRole('searchbox', { name: 'Search approvals' });

    await user.type(search, 'Anita');

    expect(within(queue).getByRole('button', { name: /Anita Rao/i })).toBeInTheDocument();
    expect(within(queue).queryByRole('button', { name: /Steel beams/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('approval-location')).toHaveTextContent('?q=Anita');
    expect(scopeButton(/All pending/i)).toHaveAttribute('aria-pressed', 'true');
  });

  it('UIP-008: desktop queue reserves two lines for request identity ahead of the metadata; no status pill repeats on every row', async () => {
    const title = 'Cable supply for extended commissioning — northern distribution boards';
    procState.data = [{ ...procRows[0], title }];
    renderAs('Finance');
    const button = screen.getByRole('button', { name: new RegExp(title) });
    const identity = within(button).getByText(title);
    expect(identity.className).toContain('line-clamp-2');
    expect(identity.className).not.toContain('truncate');
    expect(within(button).queryByText('Requested')).toBeNull();
    expect(button).toHaveAccessibleName(/Cable supply.*Sam Vendor.*PR-001/);
    await userEvent.tab();
    await userEvent.click(button);
    expect(within(screen.getByRole('region', { name: /Decision bar/i })).getByRole('button', { name: /Approve/i })).toBeVisible();
    expect(navigateMock).not.toHaveBeenCalled();
  });
  it.each([[1440, true], [390, false]])('UIP-008 previews the South request by keyboard at %ipx wide', async (width, wide) => {
    const north = { ...procRows[0], id: 'north', title: 'UIP-008 Switchgear — North hall commissioning', total_value: 9800 };
    const south = { ...procRows[0], id: 'south', title: 'UIP-008 Switchgear — South hall commissioning', total_value: 48000 };
    procState.data = [north, south];
    detailItems.north = [{ id: 'n1', name: 'North hall switchgear evidence', quantity: 1, rate: 9800, amount: 9800, description: null }];
    detailItems.south = [{ id: 's1', name: 'South hall switchgear evidence', quantity: 1, rate: 48000, amount: 48000, description: null }];
    const realMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: wide && query.includes('1024'), media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      renderAs('Finance', '/approvals?scope=procurement');
      const control = within(screen.getByRole('region', { name: 'Approvals queue' })).getByRole('button', { name: /South hall commissioning/ });
      control.focus();
      await userEvent.keyboard('{Enter}');
      const preview = screen.getByRole('region', { name: 'Approval preview' });
      expect(within(preview).getByText('South hall switchgear evidence')).toBeVisible();
      expect(within(preview).getAllByText('$48,000').length).toBeGreaterThan(0);
      expect(within(preview).queryByText('North hall switchgear evidence')).toBeNull();
      const bar = screen.getByRole('region', { name: 'Decision bar' });
      expect(within(bar).getByRole('button', { name: 'Approve' })).toBeVisible();
      expect(within(bar).getByRole('button', { name: 'Return' })).toBeVisible();
      expect(control).not.toHaveTextContent('Requested');
      expect(navigateMock).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = realMatchMedia;
      delete detailItems.north;
      delete detailItems.south;
    }
  });
  it('CW-6: the page title is "Approvals" (matches the rail label)', () => {
    renderAs('Project Manager');
    // The H1 reconciles with the rail's "Approvals" nav item — one canonical name.
    expect(screen.getByRole('heading', { level: 1, name: /^Approvals$/i })).toBeInTheDocument();
    expect(screen.queryByText(/Needs my approval/i)).toBeNull();
  });

  it('UXS-025: pending work precedes collapsed approved correction history', () => {
    reopenableState.data = [{
      id: 'approved-week', user_id: 'other', week_start_date: '2026-05-25', status: 'Approved',
      owner: { full_name: 'Reviewer' }, entries: [], mirror: null, pushCommandState: null,
    }];
    renderAs('Project Manager');

    const queue = screen.getByRole('heading', { name: /^\d+ waiting$/ });
    const history = screen.getByText('Approved history and corrections');
    expect(queue.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(history.closest('details')).not.toHaveAttribute('open');
    expect(history).toHaveTextContent('last 90 days');
  });

  it('AC-UXS-005: All pending counts every eligible kind once and each kind filter uses the same population', async () => {
    expenseState.data = [{ claim: { id: 'ex1', created_at: '2026-06-03', status: 'Submitted', claimant_id: 'other', claim_number: 'EXP-1', title: 'Travel', amount: 250, currency: 'USD', claimant: { full_name: 'Colleague' } }, route: { route: 'project', approvers: [{ id: 'me' }] } }];
    invoiceState.rows = [{ id: 'si1', created_at: '2026-06-04' }];
    renderAs('Project Manager');

    expect(scopeButton(/All pending/i)).toHaveTextContent('3');
    // All eligible decision kinds (procurement, timesheets, expense) appear together in the unified queue.
    const queue = screen.getByRole('region', { name: /Approvals queue/i });
    expect(within(queue).getAllByRole('button', { name: /Steel beams|Anita Rao|Travel/i })).toHaveLength(3);
    expect(scopeButton(/Procurement cases/i)).toHaveTextContent('1');
    expect(scopeButton(/Timesheets/i)).toHaveTextContent('1');
    expect(scopeButton(/Expense claims/i)).toHaveTextContent('1');
    expect(queryScopeButton(/Customer invoices/i)).not.toBeInTheDocument();

    await userEvent.click(scopeButton(/Expense claims/i));
    expect(screen.getByRole('link', { name: /Open claim/i })).toHaveAttribute('href', '/expenses/ex1');
    expect(scopeButton(/Expense claims/i)).toHaveAttribute('aria-pressed', 'true');
  });

  it('Finance All pending includes eligible timesheets in its count and selectable queue', () => {
    procState.data = [];
    expenseState.data = [{ claim: { id: 'ex1', created_at: '2026-06-03', status: 'Submitted', claimant_id: 'other', claim_number: 'EXP-1', title: 'Travel', amount: 250, currency: 'USD', claimant: { full_name: 'Colleague' } }, route: { route: 'project', approvers: [{ id: 'me' }] } }];
    renderAs('Finance');

    expect(scopeButton(/All pending/i)).toHaveTextContent('2');
    const queue = screen.getByRole('region', { name: /Approvals queue/i });
    expect(within(queue).getByRole('button', { name: /Anita Rao/i })).toBeInTheDocument();
  });

  it('keeps the desktop preview loading while an eligible expense read is pending', () => {
    procState.data = [];
    tsState.data = [];
    expenseState.isPending = true;
    renderAs('Project Manager');

    expect(screen.getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Select an approval item/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/No requests awaiting your decision/i)).not.toBeInTheDocument();
  });

  it('L3-APPROVALS: a PM (sees both modules) gets queue filters for All, Procurement, and Timesheets', () => {
    renderAs('Project Manager');
    expect(scopeButton(/All/i)).toBeInTheDocument();
    expect(scopeButton(/Procurement cases/i)).toBeInTheDocument();
    expect(scopeButton(/Timesheets/i)).toBeInTheDocument();
  });

  it('AC-MOBILE-OVERFLOW-001: the scope filter strip lives inside a dedicated horizontal scroller', () => {
    renderAs('Project Manager');
    // The toolbar row wraps inside the card; the scope group inside it scrolls on its own.
    const row = screen.getByTestId('approvals-scope-scroll');
    expect(row.className).toContain('min-w-0');
    expect(row.className).toContain('flex-wrap');
    const group = within(row).getByRole('group', { name: 'Approvals scope' });
    expect(group.className).toContain('overflow-x-auto');
  });

  it('L3-APPROVALS: desktop defaults to the unified triage queue with the first pending item selected', () => {
    renderAs('Project Manager');
    expect(screen.getByRole('region', { name: /Approvals queue/i })).toBeInTheDocument();
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    expect(scopeButton(/All/i)).toHaveAttribute('aria-pressed', 'true');
    expect(within(preview).getByRole('heading', { name: /Steel beams/i })).toBeInTheDocument();
  });

  it('S05: the inbox preview hands the budget panel the project\'s tender stage, so the approver sees it where they decide', () => {
    renderAs('Project Manager');
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    expect(within(preview).getByTestId('decision-support')).toHaveAttribute('data-project-status', 'Tender Submitted');
    // the tight inbox row keeps the figure's label and moves its caption into the tooltip
    expect(within(preview).getByTestId('decision-support')).toHaveAttribute('data-caption-in-tooltip', 'yes');
  });

  it('L3-APPROVALS: clicking the Timesheets filter deep-links straight to that queue and preview', async () => {
    renderAs('Project Manager');
    await userEvent.click(scopeButton(/Timesheets/i));
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    expect(scopeButton(/Timesheets/i)).toHaveAttribute('aria-pressed', 'true');
    expect(within(preview).getByText(/Anita Rao/i)).toBeInTheDocument();
    expect(screen.queryByText(/Steel beams/i)).not.toBeInTheDocument();
  });

  it('the phone scope control selects Expense claims and updates the URL', async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = (() => ({
      matches: false, media: '', onchange: null, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      renderAs('Project Manager', '/approvals?scope=procurement');
      // Four scopes on a phone are one select in the toolbar.
      const scope = screen.getByRole('combobox', { name: 'Approvals scope' });
      await userEvent.selectOptions(scope, 'expense');
      expect(scope).toHaveValue('expense');
      expect(screen.getByTestId('approval-location')).toHaveTextContent('/approvals?scope=expense');
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it('approved history disclosure shows its records and collapses them again', async () => {
    reopenableState.data = [{ id: 'approved-week', user_id: 'other', week_start_date: '2026-05-25', status: 'Approved', owner: { full_name: 'Reviewer' }, entries: [], mirror: null, pushCommandState: null }];
    const user = userEvent.setup();
    renderAs('Project Manager');
    const summary = screen.getByText('Approved history and corrections');
    const details = summary.closest('details') as HTMLElement;
    expect(details).not.toHaveAttribute('open');
    await user.click(summary);
    expect(details).toHaveAttribute('open');
    expect(within(details).getByText('Reviewer')).toBeVisible();
    const reopenButton = within(details).getByRole('button', { name: 'Re-open for correction' });
    expect(reopenButton).toBeVisible();
    await user.click(summary);
    expect(details).not.toHaveAttribute('open');
    expect(reopenButton).not.toBeVisible();
    await user.click(summary);
    expect(within(details).getByText('Reviewer')).toBeVisible();
    expect(reopenButton).toBeEnabled();
  });

  it('procurement row checkbox selects the request and Clear returns to the queue', async () => {
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    await user.click(screen.getByRole('checkbox', { name: 'Select Steel beams' }));
    // The queue header also reads "1 of N selected", so read the count from the bulk bar.
    expect(within(screen.getByRole('group', { name: 'Bulk approve' })).getByText(/1 selected/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('checkbox', { name: 'Select Steel beams' })).not.toBeChecked();
  });

  it('selects purchases and timesheets together with a mixed header and separate totals', async () => {
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=all');
    const header = screen.getByRole('checkbox', { name: 'Select all eligible items' });
    await user.click(screen.getByRole('checkbox', { name: 'Select Steel beams' }));
    expect(header).toHaveAttribute('aria-checked', 'mixed');
    await user.click(screen.getByRole('checkbox', { name: /select Anita Rao/i }));
    expect(header).toBeChecked();
    const bar = screen.getByRole('group', { name: 'Bulk approve' });
    expect(within(bar).getByText(/2 selected/)).toHaveTextContent('8 h');
    expect(within(bar).getByRole('button', { name: 'Approve 2 items' })).toBeEnabled();
    await user.click(within(bar).getByRole('button', { name: 'Clear' }));
    expect(header).not.toBeChecked();
  });

  it.each([
    { amounts: [0.12, 0.95, 0.43], total: /\$2$/ },
    { amounts: [0.12, 0.38], total: /\$0[.]50$/ },
    { amounts: [9007199254740991, 1, 1], total: /\$9,007,199,254,740,993$/ },
  ])('rounds the exact sum of selected purchases: $amounts', async ({ amounts, total }) => {
    procState.data = amounts.map((amount, index) => ({ ...procRows[0], id: `sum-${index}`, title: `Sum ${index}`, total_value: amount }));
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    await user.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
    expect(within(screen.getByRole('group', { name: 'Bulk approve' })).getByText(total)).toBeVisible();
  });

  it('keeps selected currency totals separate and marks invalid cents unknown', async () => {
    procState.data = [
      { ...procRows[0], id: 'usd-a', title: 'Dollar A', currency: 'USD', total_value: 0.12 },
      { ...procRows[0], id: 'usd-b', title: 'Dollar B', currency: 'USD', total_value: 0.38 },
      { ...procRows[0], id: 'idr', title: 'Rupiah', currency: 'IDR', total_value: 1.49 },
      { ...procRows[0], id: 'eur', title: 'Invalid cents', currency: 'EUR', total_value: 1.234 },
    ];
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    await user.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
    const bar = screen.getByRole('group', { name: 'Bulk approve' });
    expect(within(bar).getByText(/\$0[.]50$/)).toBeVisible();
    expect(within(bar).getByText(/IDR\s*1$|Rp\s*1$/)).toBeVisible();
    expect(within(bar).getByText('EUR —')).toBeVisible();
  });

  it('does not present a partial currency sum when an amount is unavailable', async () => {
    procState.data = [procRows[0], { ...procRows[0], id: 'pr4', title: 'Unknown amount', total_value: null }];
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    await user.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
    const bar = screen.getByRole('group', { name: 'Bulk approve' });
    expect(within(bar).getByText('USD —')).toBeVisible();
    expect(bar).not.toHaveTextContent('48,000');
  });

  it('confirms each kind and continues to timesheets after a purchase fails', async () => {
    bulkPurchase.mockRejectedValue(new Error('stale'));
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=all');
    await user.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
    await user.click(screen.getByRole('button', { name: 'Approve 2 items' }));
    const purchaseDialog = await screen.findByRole('dialog');
    expect(purchaseDialog).toHaveTextContent(/purchase request/i);
    await user.click(within(purchaseDialog).getByRole('button', { name: /^Approve 1$/i }));
    const sheetDialog = await screen.findByRole('dialog');
    expect(sheetDialog).toHaveTextContent(/timesheet/i);
    await user.click(within(sheetDialog).getByRole('button', { name: /^Approve 1$/i }));
    expect(bulkPurchase).toHaveBeenCalledTimes(1);
    expect(bulkSheet).toHaveBeenCalledWith({ id: 's1', batch: true });
  });

  it('a failed procurement preview has its own Retry for the detail read', async () => {
    detailRead.isError = true;
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    const retry = within(preview).getByRole('button', { name: 'Retry' });
    await user.click(retry);
    expect(detailRead.refetch).toHaveBeenCalledTimes(1);
  });

  it('Open procurement navigates from the preview to its record', async () => {
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=procurement');
    await user.click(screen.getByRole('link', { name: 'Open procurement' }));
    expect(screen.getByTestId('approval-location')).toHaveTextContent('/procurement/pr1');
  });

  it('the expense claim number opens the claim record', async () => {
    expenseState.data = [{ claim: { id: 'ex1', created_at: '2026-06-03', status: 'Submitted', claimant_id: 'other', claim_number: 'EXP-1', title: 'Travel', amount: 250, currency: 'USD', claimant: { full_name: 'Colleague' } }, route: { route: 'project', approvers: [{ id: 'me' }] } }];
    const user = userEvent.setup();
    renderAs('Project Manager', '/approvals?scope=expense');
    await user.click(screen.getByRole('link', { name: /Open claim/i }));
    expect(screen.getByTestId('approval-location')).toHaveTextContent('/expenses/ex1');
  });

  describe('E06-REQ-13: an approver\'s own submitted claim', () => {
    const ownClaim = { claim: { id: 'own1', created_at: '2026-06-03', status: 'Submitted', claimant_id: 'me', claim_number: 'EXP-9', title: 'My taxi', amount: 90, currency: 'USD', claimant: { full_name: 'Me' } }, route: { route: 'flat', approvers: [] } };
    const otherClaim = { claim: { id: 'ex2', created_at: '2026-06-04', status: 'Submitted', claimant_id: 'other', claim_number: 'EXP-2', title: 'Colleague hotel', amount: 300, currency: 'USD', claimant: { full_name: 'Colleague' } }, route: { route: 'flat', approvers: [] } };

    it('lists the claim, opens it locked with the reason, and leaves nothing else waiting', async () => {
      procState.data = [];
      tsState.data = [];
      expenseState.data = [ownClaim];
      const user = userEvent.setup();
      renderAs('Project Manager');
      expect(screen.getByTestId('approvals-caught-up')).toBeInTheDocument();
      const queue = screen.getByRole('region', { name: /Approvals queue/i });
      const row = within(queue).getByRole('button', { name: /My taxi/i });
      expect(within(queue).getByText('You submitted this claim')).toBeInTheDocument();
      expect(within(queue).getByRole('checkbox', { name: /My taxi/i })).toBeDisabled();
      await user.click(row);
      // The decision bar sits in its own frame below the preview, so these read the whole page.
      expect(screen.getByText('You submitted this claim. Another user must approve it.')).toBeInTheDocument();
      expect(screen.getByText('Approving your own request is not allowed.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Reject$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Approve$/i })).toBeDisabled();
    });

    it('select-all and bulk approval never take it: no box is ticked for it and no decision call names it', async () => {
      expenseState.data = [ownClaim];
      const user = userEvent.setup();
      renderAs('Project Manager', '/approvals?scope=all');
      const own = screen.getByRole('checkbox', { name: /My taxi/i });
      await user.click(screen.getByRole('checkbox', { name: 'Select all eligible items' }));
      expect(own).toBeDisabled();
      expect(own).not.toBeChecked();
      await user.click(screen.getByRole('button', { name: 'Approve 2 items' }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Approve 1$/i }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Approve 1$/i }));
      expect(JSON.stringify([...bulkPurchase.mock.calls, ...bulkSheet.mock.calls])).not.toContain('own1');
    });

    it('has no keyboard decision: pressing Enter or A on the opened claim decides nothing', async () => {
      procState.data = [];
      tsState.data = [];
      expenseState.data = [ownClaim];
      const user = userEvent.setup();
      renderAs('Project Manager');
      await user.click(screen.getByRole('button', { name: /My taxi/i }));
      await user.keyboard('{Enter}a');
      expect(screen.getByRole('button', { name: /^Approve$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^Reject$/i })).toBeDisabled();
    });

    it('the page does not open it by itself when it is the only item', async () => {
      procState.data = [];
      tsState.data = [];
      expenseState.data = [ownClaim];
      renderAs('Project Manager');
      expect(screen.queryByTestId('approvals-preview-region')?.getAttribute('data-return-row') ?? null).not.toBe('expense:own1');
    });

    it('on the phone the opened claim shows both buttons off with the reason', async () => {
      const original = window.matchMedia;
      window.matchMedia = ((query: string) => ({ matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })) as typeof window.matchMedia;
      try {
        procState.data = [];
        tsState.data = [];
        expenseState.data = [ownClaim];
        const user = userEvent.setup();
        renderAs('Project Manager');
        expect(screen.queryByText('Approving your own request is not allowed.')).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /My taxi/i }));
        expect(screen.getByText('Approving your own request is not allowed.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /^Reject$/i })).toBeDisabled();
        expect(screen.getByRole('button', { name: /^Approve$/i })).toBeDisabled();
      } finally { window.matchMedia = original; }
    });

    it('lists it after the items that wait for the person and never counts it', () => {
      procState.data = [];
      expenseState.data = [ownClaim, otherClaim];
      renderAs('Project Manager');
      const queue = screen.getByRole('region', { name: /Approvals queue/i });
      const names = within(queue).getAllByRole('button').map((b) => b.textContent ?? '');
      const own = names.findIndex((n) => /My taxi/.test(n));
      expect(own).toBeGreaterThan(names.findIndex((n) => /Colleague hotel/.test(n)));
      expect(own).toBeGreaterThan(names.findIndex((n) => /Anita Rao/.test(n)));
      expect(screen.getByText(/^2 approvals waiting/)).toBeInTheDocument();
    });
  });

  it('L3-APPROVALS: ?scope=timesheets deep-links straight to the timesheets queue with neutral policy guidance', () => {
    renderAs('Project Manager', '/approvals?scope=timesheets');
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    expect(scopeButton(/Timesheets/i)).toHaveAttribute('aria-pressed', 'true');
    expect(within(preview).getByText(/Anita Rao/i)).toBeInTheDocument();
    expect(within(preview).queryByText('Policy: a different person approves each timesheet.')).not.toBeInTheDocument();
    expect(screen.queryByText(/Steel beams/i)).not.toBeInTheDocument();
  });

  it('procurement queue counts only Requested + not-self (SoD): 1 of 3', () => {
    renderAs('Project Manager', '/approvals?scope=procurement');
    // PR-001 (other, Requested) shows; PR-002 (mine) and PR-003 (Approved) excluded.
    expect(screen.getAllByText('Steel beams').length).toBeGreaterThan(0);
    expect(screen.queryByText('Crane rental')).not.toBeInTheDocument();
    expect(screen.queryByText('Already approved')).not.toBeInTheDocument();
    expect(scopeButton(/Procurement cases/i)).toHaveTextContent('1');
  });

  it('a queue selection opens the preview and keeps actions in the decision bar — no navigation', async () => {
    renderAs('Project Manager', '/approvals?scope=procurement');
    const preview = screen.getByRole('region', { name: /Approval preview/i });
    const queueRow = screen.getByRole('button', { name: /Steel beams/i });
    await userEvent.click(queueRow);
    expect(within(preview).getByRole('heading', { name: 'Steel beams' })).toBeVisible();
    const bar = screen.getByRole('region', { name: 'Decision bar' });
    expect(within(bar).getByRole('button', { name: /Approve/i })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /Return/i })).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('Finance with no eligible timesheets sees the procurement queue', () => {
    tsState.data = [];
    renderAs('Finance');
    expect(screen.getByRole('region', { name: /Approvals queue/i })).toBeInTheDocument();
    // A single-module role gets no tab-switcher (nothing to switch to).
    expect(queryScopeButton(/Timesheets/i)).not.toBeInTheDocument();
  });

  it('Engineer with no eligible timesheets gets the no-access surface', () => {
    tsState.data = [];
    renderAs('Engineer');
    expect(screen.queryByText(/Purchase requests awaiting you/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Timesheets awaiting you/i)).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /don't have access/i })).toBeInTheDocument();
  });

  it('both-empty → a single caught-up page-level empty state', () => {
    procState.data = [];
    tsState.data = [];
    renderAs('Project Manager');
    expect(screen.getByText(/nothing waits for you/i)).toBeInTheDocument();
  });

  it('procurement query error shows a per-section retry (procurement scope active)', () => {
    procState.isError = true;
    procState.data = [];
    renderAs('Project Manager', '/approvals?scope=procurement');
    expect(retryForError(/couldn't load procurement cases/i)).toBeInTheDocument();
  });
});


describe('submitted query drives the rendered action', () => {
  it.each([
    ['Engineer', 'me', 'other', true], ['Engineer', 'another', 'other', false],
    ['Finance', 'me', 'other', true], ['Project Manager', 'another', 'other', false],
    ['Executive', null, 'other', true], ['Executive', 'another', 'other', false],
    ['Admin', 'another', 'other', true], ['Admin', 'me', 'me', false],
  ] as const)('%s projects record authority to its approval action', async (role, managerId, ownerId, expected) => {
    const row = { id: 'authority', user_id: ownerId, status: 'Submitted', week_start_date: '2026-06-01', owner: { full_name: 'Team member', manager_id: managerId }, entries: [] };
    authorityFrom.mockImplementation(() => {
      const result = { data: [row], error: null };
      const builder: Record<string, unknown> = {};
      for (const op of ['select', 'eq', 'neq', 'order', 'or', 'gt', 'limit']) builder[op] = () => builder;
      builder.then = (resolve: (value: typeof result) => void) => Promise.resolve(result).then(resolve);
      return builder;
    });
    tsState.data = await listTimesheetsAwaitingApproval('me', role);
    procState.data = [];
    renderAs(role);
    expect(Boolean(screen.queryByRole('button', { name: /Team member/i }))).toBe(expected);
    if (expected) expect(await screen.findByRole('button', { name: /^Approve$/i })).toBeInTheDocument();
  });
});


describe('timesheet eligibility availability', () => {
  it.each(['Engineer', 'Finance'] as const)('%s sees loading rather than a settled outcome while eligibility is pending', (role) => {
    procState.data = [];
    tsState.data = [];
    tsState.isPending = true;
    renderAs(role);
    expect(screen.queryByTestId('approvals-caught-up')).not.toBeInTheDocument();
    expect(screen.queryByText(/you don't have access to approvals/i)).not.toBeInTheDocument();
  });

  it.each(['Engineer', 'Finance'] as const)('%s can retry a failed correction eligibility read', async (role) => {
    procState.data = [];
    tsState.data = [];
    reopenableState.isError = true;
    renderAs(role);
    expect(screen.queryByTestId('approvals-caught-up')).not.toBeInTheDocument();
    expect(screen.getByText(/couldn't load approved history/i)).toBeInTheDocument();
    await userEvent.click(retryForError(/couldn't load approved history/i));
    expect(reopenableState.refetch).toHaveBeenCalled();
  });
});


it.each(['Engineer', 'Finance'] as const)('%s can retry a failed pending read even with cached data', async (role) => {
  procState.data = [];
  tsState.isError = true;
  const view = renderAs(role);
  expect(screen.getByText(/couldn't load timesheets/i)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
  await userEvent.click(retryForError(/couldn't load timesheets/i));
  expect(tsRefetch).toHaveBeenCalled();
  tsState.isError = false;
  view.rerender(pageAs(role));
  expect(screen.getByRole('button', { name: /^approve$/i })).toBeInTheDocument();
});

it.each(['Engineer', 'Finance'] as const)('%s sees loading while correction eligibility is pending', (role) => {
  procState.data = [];
  tsState.data = [];
  reopenableState.isPending = true;
  renderAs(role);
  expect(screen.queryByTestId('approvals-caught-up')).not.toBeInTheDocument();
  expect(screen.queryByText(/you don't have access to approvals/i)).not.toBeInTheDocument();
});


it.each(['Engineer', 'Finance'] as const)('%s recovers eligibility after retry and removes failed cached correction actions', async (role) => {
  procState.data = [];
  tsState.data = [];
  reopenableState.data = [{ id: 'approved-week', user_id: 'other', week_start_date: '2026-05-25', status: 'Approved', owner: { full_name: 'Report' }, entries: [], mirror: null, pushCommandState: null }];
  reopenableState.isError = true;
  const view = renderAs(role);
  expect(screen.queryByRole('button', { name: /re-open for correction/i })).not.toBeInTheDocument();
  expect(screen.getByText(/couldn't load approved history/i)).toBeInTheDocument();
  await userEvent.click(retryForError(/couldn't load approved history/i));
  expect(reopenableState.refetch).toHaveBeenCalled();
  reopenableState.isError = false;
  view.rerender(pageAs(role));
  expect(screen.getByRole('button', { name: /re-open for correction/i })).toBeInTheDocument();
});

it.each(['Engineer', 'Finance'] as const)('%s can retry an initial pending eligibility failure', async (role) => {
  procState.data = [];
  tsState.data = [];
  tsState.isError = true;
  renderAs(role);
  expect(screen.queryByTestId('approvals-caught-up')).not.toBeInTheDocument();
  expect(screen.getByText(/couldn't load timesheets/i)).toBeInTheDocument();
  await userEvent.click(retryForError(/couldn't load timesheets/i));
  expect(tsRefetch).toHaveBeenCalled();
});
