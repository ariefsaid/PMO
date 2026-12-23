import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor, act } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import ProjectDetailHeader from '../ProjectDetailHeader';
import { currencySymbol } from '@/src/lib/format';
import { BahasaProvider } from '@/test/bahasa';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { formatDay } from '@/src/lib/format';
const detailLoads = vi.hoisted(() => ({ status: 0, erp: 0, approvals: 0 }));
vi.mock('../../../components/ProjectStatusControl', () => { detailLoads.status += 1; return { default: () => <span data-testid="detail-status">Status control</span> }; });
vi.mock('../ProjectErpLink', () => { detailLoads.erp += 1; return { ProjectErpLink: () => <span data-testid="detail-erp">Accounting link</span> }; });
vi.mock('../ProjectApprovalPins', () => { detailLoads.approvals += 1; return { ProjectApprovalPins: () => <span data-testid="detail-approvals">Approvals</span> }; });

// The toast library's store replays still-active toasts into the next provider — clear them.
afterEach(() => {
  act(() => { sonnerToast.dismiss(); });
});


vi.mock('@/src/components/fx/FxEquivalent', () => ({
  default: () => (
    <span data-testid="fx-equivalent">
      <span aria-hidden="true" title="≈ Rp 81,500,000 (JISDOR 2026-01-10)" className="block truncate whitespace-nowrap">
        ≈ Rp 81,500,000 (JISDOR 2026-01-10)
      </span>
      <span className="sr-only">≈ Rp 81,500,000 (JISDOR 2026-01-10)</span>
    </span>
  ),
}));

// Mutable real-role box + project mutations (hoisted) — drive the edit/archive/value gating.
const { roleBox, desktopBox, projectMutations } = vi.hoisted(() => ({
  roleBox: { value: 'Project Manager' },
  desktopBox: { value: true, inline: undefined as boolean | undefined },
  projectMutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  },
}));
const orgTodayBox = vi.hoisted(() => ({ value: '2026-11-11' }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => orgTodayBox.value }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: (width?: number) => width === 640 ? desktopBox.inline ?? desktopBox.value : desktopBox.value }));
// B-0.2: useProjectBudget is now called from ProjectDetailHeader to get the DERIVED
// budget (Σ Active-version line-items). Default: 4_200_000 (real budget, not the
// stale stored budget 4_700_000 on the onHand fixture).
const { budgetBox } = vi.hoisted(() => ({ budgetBox: { data: 4_200_000 as number | undefined, isPending: false, isError: false } }));
const { budgetPositionsBox } = vi.hoisted(() => ({ budgetPositionsBox: { data: {} as Record<string, unknown> } }));
const { financeBox } = vi.hoisted(() => ({
  financeBox: {
    isPending: false,
    isError: false,
    refetch: vi.fn(),
    data: {
      actuals: {
        currency: 'USD', total: '1800000.00', excludes_restricted_rows: false,
        categories: [{ category: 'Labor', mapped: true, amount: '1800000.00' as string | null }],
      },
    },
  },
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ ...financeBox }) }));
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => budgetBox,
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({ data: budgetPositionsBox.data, isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn() }),
}));
// VAT editability comes from the scoped server reader, never an invoice list in the UI.
const { vatBox } = vi.hoisted(() => ({ vatBox: { data: { eligible: true, reason: null as string | null, hasInvoices: false }, isPending: false, isFetching: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useProjectVatEditability', () => ({ useProjectVatEditability: () => vatBox }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectMutations: () => projectMutations,
  useClientCompanies: () => ({ data: [{ id: 'c2', name: 'Innovate Corp', type: 'Client' }] }),
  useProjectManagers: () => ({ data: [{ id: 'u-alice', full_name: 'Alice Manager' }] }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: roleBox.value }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: roleBox.value, realRole: roleBox.value, canImpersonate: false, viewAs: vi.fn() }),
}));

const onHand = {
  id: 'p1',
  name: 'Innovate Corp HQ Fit-Out',
  code: 'CLIENT-81',
  pmo_project_number: 'PMO-26-7711',
  status: 'Ongoing Project',
  client_id: 'c2',
  project_manager_id: 'u-alice',
  // ⚑ THE BACKFILL ARTIFACT, present on purpose (DD-TAX-2). 0197 wrote 'exclusive' onto EVERY
  // existing project, so a stored marker on an old row may be something nobody chose. Without it
  // on this fixture the assertion below cannot fail — seeding the editor from the row would look
  // identical to leaving it empty, which is exactly how DD-TAX-2's only guard went dead.
  tax_treatment: 'exclusive',
  tax_amount: 550000,
  contract_value: 5000000,
  currency: 'USD',
  budget: 4700000,
  spent: 2100000,
  start_date: '2026-01-01',
  end_date: '2026-12-18',
  contract_date: '2026-01-10',
  customer_contract_ref: 'CPO-2026-001',
  client: { name: 'Innovate Corp' },
  pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

const preWin = { ...onHand, status: 'Leads', customer_contract_ref: null } as ProjectWithRefs;

const setBudgetPosition = (input: { budget: number; spent: number; openCommitment: number; usedPercent: number }) => {
  budgetPositionsBox.data = { p1: {
    projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD',
    activeBudgetAmount: `${input.budget}.00`, spent: `${input.spent}.00`, openCommitment: `${input.openCommitment}.00`,
    consumption: `${input.spent + input.openCommitment}.00`, complete: true,
    usedRatio: String(input.usedPercent / 100), usedPercent: String(input.usedPercent),
    consumptionVariance: `${input.spent + input.openCommitment - input.budget}.00`, riskEligible: true, atRisk: input.usedPercent >= 90,
  } };
};

const RouteProbe = () => <output data-testid="route-path">{useLocation().pathname}</output>;

const renderHeader = (role = 'Project Manager', project: ProjectWithRefs = onHand, committedSpend = 2_100_000, commitmentSource: 'pmo' | 'not-tracked' | 'unavailable' = 'not-tracked', ledgerBasis: 'pmo' | 'erp' | 'unavailable' = 'erp') => {
  roleBox.value = role;
  return render(
    <MemoryRouter>
      <ToastProvider>
        <ProjectDetailHeader project={project} committedSpend={committedSpend} commitmentSource={commitmentSource} ledgerBasis={ledgerBasis} />
      </ToastProvider>
    </MemoryRouter>,
  );
};

beforeEach(() => {
  orgTodayBox.value = '2026-11-11';
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  roleBox.value = 'Project Manager';
  financeBox.data = { actuals: { currency: 'USD', total: '1800000.00', excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '1800000.00' }] } };
  vatBox.data = { eligible: true, reason: null, hasInvoices: false };
  vatBox.isPending = false;
  vatBox.isFetching = false;
  vatBox.isError = false;
  vatBox.refetch.mockReset();
  desktopBox.value = true;
  desktopBox.inline = undefined;
  budgetBox.data = 4_200_000;
  budgetBox.isPending = false;
  budgetBox.isError = false;
  budgetPositionsBox.data = {};
  Object.values(projectMutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
});
afterEach(() => resetActiveLocale());

it('loads project detail actions only when the details popover opens', async () => {
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact menuContent={<span>Details</span>} /></ToastProvider></MemoryRouter>);
  expect(detailLoads).toEqual({ status: 0, erp: 0, approvals: 0 });
  await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
  expect(await screen.findByTestId('detail-erp')).toBeVisible();
  expect(await screen.findByTestId('detail-approvals')).toBeVisible();
  expect(detailLoads).toEqual({ status: 1, erp: 1, approvals: 1 });
});

describe('ProjectDetailHeader — content', () => {
  it('R2-P1b #14 keeps one status pill; the days past the end date show under the dates in the facts row', () => {
    const pastEnd = { ...onHand, end_date: '2026-06-30' } as ProjectWithRefs;
    renderHeader('Project Manager', pastEnd);

    expect(screen.getByText('Ongoing')).toBeInTheDocument();
    expect(screen.queryByText(/past end date/i)).not.toBeInTheDocument();
  });

  it('#1339: the status pill names the project status in the viewer\'s language', () => {
    render(
      <BahasaProvider>
        <MemoryRouter>
          <ToastProvider>
            <ProjectDetailHeader project={onHand} />
          </ToastProvider>
        </MemoryRouter>
      </BahasaProvider>,
    );
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Berjalan')).toBeInTheDocument();
    expect(within(header).queryByText('Ongoing')).not.toBeInTheDocument();
  });

  it('AC-MONEY-DISPLAY: actual figures show rounded whole currency units', () => {
    financeBox.data = { actuals: { currency: 'USD', total: '1800000.49', excludes_restricted_rows: false,
      categories: [{ category: 'Labor', mapped: true, amount: '1800000.49' }] } };
    renderHeader('Finance');
    const actualTile = screen.getAllByTestId('stat-tile').find((tile) => tile.textContent?.includes('Actual'))!;
    expect(actualTile).toHaveTextContent('$1,800,000');
    expect(actualTile).not.toHaveTextContent('$1,800,000.49');
  });

  it.each(['Project Manager', 'Finance'])('UIP-006: %s sees one idle contract amount and one tax-basis presentation', (role) => {
    renderHeader(role);
    expect(screen.getAllByText('$5,000,000')).toHaveLength(1);
    expect(screen.getAllByText(/excl\. tax/)).toHaveLength(1);
    const contractTile = screen.getAllByTestId('stat-tile')[0];
    if (role === 'Finance') {
      expect(within(contractTile).getByRole('button', { name: /Edit contract value/i })).toBeInTheDocument();
    } else {
      expect(within(contractTile).queryByText('Read-only')).not.toBeInTheDocument();
    }
  });

  it('UIP-005: phone keeps all financial metrics collapsed by default and discloses them on demand', async () => {
    desktopBox.value = false;
    setBudgetPosition({ budget: 4_200_000, spent: 1_800_000, openCommitment: 500_000, usedPercent: 55 });
    renderHeader('Finance', onHand, 2_100_000, 'pmo', 'pmo');
    const disclosure = screen.getByText('Financial summary').closest('details');
    expect(disclosure).not.toHaveAttribute('open');
    expect(screen.getByText('$5,000,000')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit contract value' })).not.toBeVisible();
    await userEvent.click(screen.getByText('Financial summary'));
    expect(disclosure).toHaveAttribute('open');
    expect(screen.getByText('$5,000,000')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit contract value' })).toBeVisible();
    expect(disclosure).toHaveTextContent('PMO purchase orders$2,100,000');
    // #1739: Actual is recorded spend (the project-finances read), not the committed purchase-order total.
    expect(disclosure).toHaveTextContent('Actual$1,800,000');
    expect(disclosure).toHaveTextContent('Contract remaining after cost$3,200,000');
    expect(disclosure).toHaveTextContent('Budget used43%');
  });

  it('UIP-006: the PM sees the contract value without a lock label; edit remains unavailable', () => {
    renderHeader('Project Manager');
    const contractTile = screen.getAllByTestId('stat-tile')[0];
    expect(within(contractTile).getByTestId('contract-value-amount')).toHaveTextContent('$5,000,000');
    expect(within(contractTile).queryByText(/read-only/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit contract value/i })).not.toBeInTheDocument();
  });

  it('UIP-006: explicit edit keeps the editor and audit explanation; Cancel restores the single read', async () => {
    renderHeader('Finance');
    expect(screen.queryByText(/Changing the value on a won project/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    expect(screen.getByRole('textbox', { name: /Contract value/i })).toHaveValue('5,000,000');
    expect(screen.getByText(/Changing the value on a won project/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.getAllByText('$5,000,000')).toHaveLength(1);
    expect(projectMutations.setContractValue.mutateAsync).not.toHaveBeenCalled();
  });
  it('UX-007/RF-057: leads with customer and order context; codes live in the rail, not a second header disclosure (PD-A)', async () => {
    renderHeader();
    expect(screen.getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    expect(screen.getByText('Ongoing')).toBeInTheDocument();
    expect(screen.getByText('Innovate Corp')).toBeInTheDocument();
    expect(screen.getByText(`PO CPO-2026-001 (${formatDay('2026-01-10')})`)).toBeInTheDocument();
    expect(screen.queryByText('More project details')).not.toBeInTheDocument();
    expect(screen.queryByText(/PMO-26-7711/)).not.toBeInTheDocument();
  });

  it('keeps phone identity focused on status and customer', () => {
    desktopBox.value = false;
    render(
      <MemoryRouter>
        <ToastProvider>
          <ProjectDetailHeader project={onHand} compact commitmentSource="not-tracked" ledgerBasis="erp" />
        </ToastProvider>
      </MemoryRouter>,
    );
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    expect(within(header).getByText('Ongoing')).toBeInTheDocument();
    expect(within(header).getByText('Innovate Corp')).toBeInTheDocument();
    expect(within(header).queryByText('PM Alice Manager')).not.toBeInTheDocument();
    expect(within(header).queryByText('Jan 1, 2026 – Dec 18, 2026')).not.toBeInTheDocument();
    expect(within(header).queryByText('PO CPO-2026-001')).not.toBeInTheDocument();
  });

  it('2057: Edit invokes its action directly and stays one click away when a state action is shown', async () => {
    const onEditProject = vi.fn();
    const { unmount } = render(
      <MemoryRouter>
        <ToastProvider>
          <ProjectDetailHeader project={onHand} compact onEditProject={onEditProject} commitmentSource="not-tracked" ledgerBasis="erp" />
        </ToastProvider>
      </MemoryRouter>,
    );
    const edit = within(screen.getByTestId('record-header')).getByRole('button', { name: /^Edit$/i });
    await userEvent.click(edit);
    expect(onEditProject).toHaveBeenCalledOnce();
    unmount();

    const onEditAgain = vi.fn();
    render(
      <MemoryRouter>
        <ToastProvider>
          <ProjectDetailHeader project={onHand} compact onEditProject={onEditAgain} primaryAction={<button type="button">Raise invoice</button>} commitmentSource="not-tracked" ledgerBasis="erp" />
        </ToastProvider>
      </MemoryRouter>,
    );
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByRole('button', { name: 'Raise invoice' })).toBeInTheDocument();
    // One filled button: the state verb. Edit moves into the ⋯ menu.
    expect(header.queryByRole('button', { name: /^Edit$/i })).not.toBeInTheDocument();
    await userEvent.click(header.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(onEditAgain).toHaveBeenCalledOnce();
  });

  it('keeps the JISDOR caption on one compact line after the original amount', () => {
    renderHeader('Finance');
    const tile = screen.getAllByTestId('stat-tile')[0];
    const amount = within(tile).getByTestId('contract-value-amount');
    const equivalent = within(tile).getByTestId('fx-equivalent');
    const clipped = equivalent.querySelector('[aria-hidden="true"]');
    const edit = within(tile).getByRole('button', { name: 'Edit contract value' });
    expect(amount.compareDocumentPosition(equivalent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(clipped).toHaveClass('truncate', 'whitespace-nowrap');
    expect(clipped).toHaveAttribute('title', clipped?.textContent?.trim());
    expect(equivalent.querySelector('.sr-only')).toHaveTextContent(clipped?.textContent?.trim() ?? '');
    expect(equivalent.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders a 5-stat strip with contract/actual figures (AC-G)', () => {
    renderHeader();
    expect(screen.getByText('Contract')).toBeInTheDocument();
    expect(screen.getByText('Actual')).toBeInTheDocument();
    expect(screen.getByText('Contract remaining after cost')).toBeInTheDocument();
    expect(screen.getAllByText('$5,000,000').length).toBeGreaterThan(0);
    expect(screen.getByText('$3,200,000')).toBeInTheDocument();
  });

  it('does not call an unknown contract value zero or claim no active budget while its read is pending', () => {
    budgetBox.data = undefined;
    budgetBox.isPending = true;
    renderHeader('Project Manager', { ...onHand, contract_value: null } as unknown as ProjectWithRefs);
    expect(screen.getByTestId('contract-value-amount')).toHaveTextContent("The contract value hasn't been entered.");
    expect(screen.queryByText('Loading budget…')).not.toBeInTheDocument();
    expect(screen.queryByText('No active budget')).not.toBeInTheDocument();
  });

  it('DD-MONEY-3 does not show zero PMO commitments when procurement is ERP-owned', () => {
    renderHeader('Project Manager', onHand, 0, 'not-tracked');
    expect(screen.queryByText('PMO purchase orders')).not.toBeInTheDocument();
    expect(screen.queryByText('Not tracked in PMO yet')).not.toBeInTheDocument();
    expect(screen.queryByText('$0')).not.toBeInTheDocument();
  });

  it('uses a named contract-after-cost measure and never calls it margin (UX-022, DD-MONEY-2)', () => {
    budgetBox.data = undefined;
    renderHeader('Project Manager', onHand, 0);
    expect(screen.getByText('Contract remaining after cost')).toBeInTheDocument();
    expect(screen.queryByText('On-hand margin')).not.toBeInTheDocument();
    expect(screen.queryByText('No active budget')).not.toBeInTheDocument();
    expect(screen.queryByText('Spend')).not.toBeInTheDocument();
  });

  it('shows a negative contract-after-cost figure with a true minus glyph and destructive tone (edge)', () => {
    financeBox.data.actuals.total = '6000000.00';
    renderHeader('Project Manager', onHand, 6_000_000);
    expect(screen.getByText(/−\$1,000,000/)).toBeInTheDocument();
  });

  it('C3: renders no disabled "Edit Project" stub action', () => {
    renderHeader();
    expect(screen.queryByRole('button', { name: /Edit Project/i })).toBeNull();
  });

  it('AC-002 #1325: delivery and pipeline headers display a short name with contractual hover and NULL fallback', () => {
    const delivery = { ...onHand, short_name: 'Harbor Operations' } as ProjectWithRefs;
    const pipeline = { ...preWin, short_name: 'Tender package' } as ProjectWithRefs;
    const { rerender } = renderHeader('Project Manager', delivery);
    const deliveryName = within(screen.getByTestId('record-header')).getByRole('heading', { name: 'Harbor Operations' });
    expect(within(deliveryName).getByTitle('Innovate Corp HQ Fit-Out')).toHaveTextContent('Harbor Operations');
    rerender(<MemoryRouter><ToastProvider><ProjectDetailHeader project={pipeline} commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
    const pipelineName = within(screen.getByTestId('record-header')).getByRole('heading', { name: 'Tender package' });
    expect(within(pipelineName).getByTitle('Innovate Corp HQ Fit-Out')).toHaveTextContent('Tender package');
    rerender(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
    expect(within(screen.getByTestId('record-header')).getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
  });

  it('CW-3a: the Project detail opens with the shared RecordHeader (icon + name + status + action zone)', () => {
    renderHeader();
    const header = screen.getByTestId('record-header');
    expect(header).toBeInTheDocument();
    // identity + status live in the one shared header
    expect(within(header).getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    expect(within(header).getByText('Ongoing')).toBeInTheDocument();
    // the standardized top-right action zone holds the record actions (Edit, etc.)
    expect(within(header).getByTestId('record-header-actions')).toBeInTheDocument();
  });
});

// ── AC-PRJ-004 edit-header / AC-PRJ-005 archive gating ───────────────────────
describe('ProjectDetailHeader — Edit + Archive affordances (gating)', () => {
  it('AC-PRJ-004: a delivery role (PM) sees the header Edit action', () => {
    renderHeader('Project Manager');
    expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument();
  });

  it('AC-PRJ-004: Finance does NOT see Edit (FE stricter than RLS)', () => {
    renderHeader('Finance');
    expect(screen.queryByRole('button', { name: /^Edit$/i })).not.toBeInTheDocument();
  });

  it('AC-PRJ-004: Engineer does NOT see Edit', () => {
    renderHeader('Engineer');
    expect(screen.queryByRole('button', { name: /^Edit$/i })).not.toBeInTheDocument();
  });

  it('AC-PRJ-005: Executive sees Archive (archive = Admin·Exec)', async () => {
    renderHeader('Executive');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: /Archive/i })).toBeInTheDocument();
  });

  it('AC-PRJ-005: PM does NOT see Archive (archive = Admin·Exec)', () => {
    renderHeader('Project Manager');
    expect(screen.queryByRole('button', { name: /Archive/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Archive/i })).not.toBeInTheDocument();
  });

  it('AC-PRJ-007: Admin sees the hard-Delete action', async () => {
    renderHeader('Admin');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: /^Delete$/i })).toBeInTheDocument();
  });

  it.each(['Executive', 'Project Manager', 'Finance', 'Engineer'])(
    'AC-PRJ-007: %s does NOT see the hard-Delete action (Admin-only)',
    (role) => {
      renderHeader(role);
      expect(screen.queryByRole('button', { name: /^Delete$/i })).not.toBeInTheDocument();
    },
  );

  it('AC-PRJ-007: Delete routes through a destructive confirm and calls the delete mutation (nothing on a single click)', async () => {
    renderHeader('Admin');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Delete$/i }));
    // Nothing is deleted on the trigger click — only after the confirm.
    expect(projectMutations.remove.mutateAsync).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete project/i }));
    await waitFor(() => expect(projectMutations.remove.mutateAsync).toHaveBeenCalledWith('p1'));
  });

  it('AC-PRJ-007: a referenced-project delete (23503) surfaces a classified warning toast, suggesting Archive', async () => {
    projectMutations.remove.mutateAsync.mockRejectedValue(new AppError('referenced', '23503'));
    renderHeader('Admin');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /^Delete$/i }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete project/i }));
    const toast = await findToastAnnouncement('alert', /Still in use|Archive/i);
    expect(toast).toBeInTheDocument();
  });

  it('AC-PRJ-004: Edit delegates to the shared page-level edit flow host', async () => {
    const onEditProject = vi.fn();
    roleBox.value = 'Admin';
    render(
      <MemoryRouter>
        <ToastProvider>
          <ProjectDetailHeader project={onHand} committedSpend={2_100_000} onEditProject={onEditProject} />
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Edit$/i }));
    expect(onEditProject).toHaveBeenCalledTimes(1);
  });

  it('AC-PRJ-005: Archive routes through a destructive confirm and calls the archive mutation', async () => {
    renderHeader('Executive');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Archive/i }));
    // The mutation is NOT called until the confirm is pressed (nothing writes on a single click).
    expect(projectMutations.archive.mutateAsync).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /Archive project/i }));
    await waitFor(() => expect(projectMutations.archive.mutateAsync).toHaveBeenCalledWith('p1'));
  });
});

/**
 * #513: a contract value may not be restated without restating its tax basis (migration 0197's RPC
 * demands it on EVERY set). The journey therefore gained a step — the GOAL these tests assert (the
 * value reaching the SoD RPC behind an audit confirm) is unchanged; only the steps to reach it are.
 */
async function stateTaxBasis() {
  await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
  await userEvent.type(screen.getByLabelText(/tax amount/i), '565400');
}

// ── AC-PRJ-006 contract_value SoD (ADR-0019) ─────────────────────────────────
describe('ProjectDetailHeader — contract_value SoD treatment', () => {
  // Model B (ADR-0020, AC-IXD-PROJ-004): a pre-win (pipeline) deal renders the DealBand,
  // NOT the delivery header — so the delivery contract-value SoD editor (and the StatTiles
  // spend summary) are not mounted on a pre-win record. The deal's value is captured at
  // create-time and surfaced as the DealBand "Value" stat; the on-hand SoD lock/edit
  // distinction (the goal-oracle) is asserted on the on-hand record below.
  it('AC-IXD-PROJ-004: PRE-WIN, the delivery contract-value editor + spend summary are NOT mounted', () => {
    renderHeader('Project Manager', preWin);
    expect(screen.queryByTestId('contract-value-sod')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit contract value/i })).not.toBeInTheDocument();
    // the delivery StatTiles strip (Contract / Committed / Actual / margin / Spend) is gone too
    expect(screen.queryByText('On-hand margin')).not.toBeInTheDocument();
  });

  describe('QA PMO-012: a lead keeps an editable estimated value', () => {
    const lead = (role: string, project = preWin) => {
      roleBox.value = role;
      return render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={project} compact commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
    };
    const openMenu = async () => userEvent.click(screen.getByRole('button', { name: /project actions|more/i }));

    it('a project manager changes it from the menu, with its tax basis and no audit confirm', async () => {
      projectMutations.setContractValue.mutateAsync.mockResolvedValue(undefined);
      lead('Project Manager');
      await openMenu();
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit estimated value' }));
      const value = screen.getByRole('textbox', { name: 'Estimated value' });
      expect(value).toHaveValue('5,000,000');
      await userEvent.clear(value);
      await userEvent.type(value, '6000000');
      const save = screen.getByRole('button', { name: 'Save estimate' });
      expect(save).toBeDisabled();
      await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
      await userEvent.type(screen.getByLabelText(/tax amount/i), '660000');
      await userEvent.click(save);
      expect(projectMutations.setContractValue.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', value: 6000000, taxTreatment: 'exclusive', taxAmount: 660000 }));
      expect(await findToastAnnouncement('status', /Estimated value updated/)).toBeInTheDocument();
    });

    it('a request from the page opens the editor and puts the cursor in it', async () => {
      roleBox.value = 'Project Manager';
      render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={preWin} compact editValueRequest={1} commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
      expect(await screen.findByRole('textbox', { name: 'Estimated value' })).toHaveFocus();
    });

    it.each(['Finance', 'Engineer'])('%s gets no way to change it', async (role) => {
      lead(role);
      const menu = screen.queryByRole('button', { name: /project actions|more/i });
      if (menu) await userEvent.click(menu);
      expect(screen.queryByRole('menuitem', { name: 'Edit estimated value' })).not.toBeInTheDocument();
    });

    it('a lost deal keeps its value as it was', async () => {
      lead('Project Manager', { ...preWin, status: 'Loss Tender' } as ProjectWithRefs);
      await openMenu();
      expect(screen.queryByRole('menuitem', { name: 'Edit estimated value' })).not.toBeInTheDocument();
    });
  });

  it('CMP-010: route leave warns on changed contract value and tax basis, and Stay keeps both drafts', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    roleBox.value = 'Finance';
    render(
      <MemoryRouter initialEntries={['/projects/p1']}>
        <RouteProbe />
        <Link to="/next">Next page</Link>
        <ToastProvider>
          <ProjectDetailHeader project={onHand} commitmentSource="not-tracked" ledgerBasis="erp" />
        </ToastProvider>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const value = screen.getByRole('textbox', { name: /Contract value/i });
    await userEvent.clear(value);
    await userEvent.type(value, '5140000');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '565400');

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByRole('link', { name: 'Next page' }));
    const leavePrompt = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await userEvent.click(within(leavePrompt).getByRole('button', { name: 'Keep editing' }));

    expect(screen.getByTestId('route-path')).toHaveTextContent('/projects/p1');
    expect(screen.getByRole('textbox', { name: /Contract value/i })).toHaveValue('5,140,000');
    expect(screen.getByLabelText(/tax treatment/i)).toHaveValue('exclusive');
    expect(screen.getByLabelText(/tax amount/i)).toHaveValue('565,400');
    expect(projectMutations.setContractValue.mutateAsync).not.toHaveBeenCalled();
  });

  it('CMP-011: Cancel confirms before discarding a changed contract value and Keep editing preserves it', async () => {
    const user = userEvent.setup();
    renderHeader('Finance');
    await user.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const value = screen.getByRole('textbox', { name: /Contract value/i });
    await user.clear(value);
    await user.type(value, '5140000');
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));

    const discardPrompt = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(discardPrompt).getByRole('button', { name: /keep editing/i }));
    expect(screen.getByRole('textbox', { name: /Contract value/i })).toHaveValue('5,140,000');
    expect(projectMutations.setContractValue.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-PRJ-006: on a WON/on-hand project, a PM sees the contract value without an edit control', () => {
    renderHeader('Project Manager', onHand);
    expect(screen.getByTestId('contract-value-amount')).toHaveTextContent('$5,000,000');
    expect(screen.queryByText(/Read-only/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit contract value/i })).not.toBeInTheDocument();
  });

  it('AC-PRJ-006: on a WON/on-hand project, Finance CAN edit the value (money authority)', () => {
    renderHeader('Finance', onHand);
    expect(screen.getByRole('button', { name: /Edit contract value/i })).toBeInTheDocument();
    expect(screen.queryByText(/Read-only/i)).not.toBeInTheDocument();
  });

  it('AC-PRJ-006: editing the value on a WON project commits through an audit confirm naming the SoD', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const input = screen.getByRole('textbox', { name: /Contract value/i });
    await userEvent.clear(input);
    await userEvent.type(input, '5140000');
    await stateTaxBasis();
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    // Audit confirm appears; the RPC is NOT called until confirmed.
    expect(projectMutations.setContractValue.mutateAsync).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('dialog');
    expect(confirm).toHaveTextContent(/segregation of duties/i);
    await userEvent.click(within(confirm).getByRole('button', { name: /record/i }));
    await waitFor(() =>
      expect(projectMutations.setContractValue.mutateAsync).toHaveBeenCalledWith({
        id: 'p1',
        value: 5140000,
        taxTreatment: 'exclusive',
        taxAmount: 565400,
        taxRate: null, taxBaseNumerator: 1, taxBaseDenominator: 1,
      }),
    );
  });

  it('AC-PLC-009: does not open SoD confirmation for an en-US value with excess precision', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    await userEvent.clear(screen.getByRole('textbox', { name: /Contract value/i }));
    await userEvent.type(screen.getByRole('textbox', { name: /Contract value/i }), '1.234');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));

    expect(await screen.findByText(/valid|decimal/i, { selector: 'span[role="alert"]' })).toHaveTextContent(/valid|decimal/i);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(projectMutations.setContractValue.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-PLC-009: records id-ID grouped contract value as 1234 after SoD confirmation', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    await userEvent.clear(screen.getByRole('textbox', { name: /Contract value/i }));
    await userEvent.type(screen.getByRole('textbox', { name: /Contract value/i }), '1.234');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    const confirm = await screen.findByRole('dialog');
    await userEvent.click(within(confirm).getByRole('button', { name: /record/i }));

    await waitFor(() =>
      expect(projectMutations.setContractValue.mutateAsync).toHaveBeenCalledWith({
        id: 'p1', value: 1234, taxTreatment: 'exclusive', taxAmount: 0,
        taxRate: null, taxBaseNumerator: 1, taxBaseDenominator: 1,
      }),
    );
  });

  // ── #513: the ceiling may not be restated without restating what it means ──
  it('#513: Save is blocked until the tax treatment is chosen, and the reason is on screen', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    await userEvent.type(screen.getByLabelText(/tax amount/i), '565400');
    // A value is present and the tax amount is stated, but nobody has said what the value MEANS.
    expect(screen.getByRole('button', { name: /^Save$/i })).toBeDisabled();
    expect(screen.getByTestId('contract-tax-required-hint')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    expect(screen.getByRole('button', { name: /^Save$/i })).toBeEnabled();
    expect(screen.queryByTestId('contract-tax-required-hint')).not.toBeInTheDocument();
  });

  it('#513: the treatment select opens with NOTHING chosen — never the backfilled value', async () => {
    // 0197 backfilled every existing row to 'exclusive' to keep the arithmetic inert. Pre-selecting
    // from the row would re-assert a marker no human ever stated — the defect, not the fix.
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    expect((screen.getByLabelText(/tax treatment/i) as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('button', { name: /^Save$/i })).toBeDisabled();
  });

  it('#513: the SoD confirm names the basis the new value is stated on, not just the number', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const input = screen.getByRole('textbox', { name: /Contract value/i });
    await userEvent.clear(input);
    await userEvent.type(input, '5140000');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'inclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '509000');
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    const confirm = await screen.findByRole('dialog');
    // ⚑ The basis now renders as the SAME label every other money figure uses ("incl. tax"),
    // not the raw `inclusive` enum — #575, because interpolating the English column value drops
    // an untranslated word into an Indonesian sentence. The GOAL of this test is unchanged: the
    // confirm must name the basis the new value is stated on. Asserting the OPPOSITE basis is
    // absent is what keeps it an oracle rather than a substring sighting — a confirm that always
    // said "excl. tax" would otherwise pass.
    expect(confirm).toHaveTextContent(/incl\. tax/i);
    expect(confirm).not.toHaveTextContent(/excl\. tax/i);
    expect(confirm).toHaveTextContent(/509,000/);
  });

  it('polish#4: the inline editor shows formatted thousands ($5,000,000) on open, not the raw number', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const input = screen.getByRole('textbox', { name: /Contract value/i }) as HTMLInputElement;
    // On open the draft reads the formatted figure, NOT the raw "5000000".
    expect(input.value).toBe('5,000,000');
  });

  it('polish#4: typing reformats with thousands separators while editing', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const input = screen.getByRole('textbox', { name: /Contract value/i }) as HTMLInputElement;
    await userEvent.clear(input);
    await userEvent.type(input, '5140000');
    // The visible value is grouped; the committed number is still unformatted.
    expect(input.value).toBe('5,140,000');
  });

  it('AC-PRJ-006: an RPC SoD rejection (42501) surfaces a classified warning toast', async () => {
    projectMutations.setContractValue.mutateAsync.mockRejectedValue(new AppError('not authorized', '42501'));
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    const input = screen.getByRole('textbox', { name: /Contract value/i });
    await userEvent.clear(input);
    await userEvent.type(input, '99');
    await stateTaxBasis();
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    const confirm = await screen.findByRole('dialog');
    await userEvent.click(within(confirm).getByRole('button', { name: /record/i }));
    const toast = await findToastAnnouncement('alert', /don't have permission/i);
    expect(toast).toHaveTextContent(/don't have permission/i);
  });
});

// ── AC-B-0-2: Spend% uses derived budget (not dead projects.budget) ──────────
describe('ProjectDetailHeader — Spend% uses derived budget (AC-B-0-2)', () => {
  it('AC-B-0-2: Spend% is computed from useProjectBudget (derived), not projects.budget', () => {
    // Project with stored budget=0 (dead column) but derivedBudget=1_000_000 (line-items).
    // committedSpend=500_000 → real Spend% = 50%; if dead column used → 0%.
    const zeroStoredBudget = { ...onHand, budget: 0 } as unknown as ProjectWithRefs;
    budgetBox.data = 1_000_000; // derived budget from useProjectBudget
    setBudgetPosition({ budget: 1_000_000, spent: 500_000, openCommitment: 0, usedPercent: 50 });
    financeBox.data.actuals.total = '500000.00';
    financeBox.data.actuals.categories[0].amount = '500000.00';

    renderHeader('Project Manager', zeroStoredBudget, 500_000);

    // Locate the Spend stat tile
    const tiles = document.querySelectorAll('[data-testid="stat-tile"]');
    const spendTile = Array.from(tiles).find((el) => el.textContent?.includes('Budget used'));
    expect(spendTile).toBeTruthy();
    // Must show 50% (derived basis), NOT "0%" (dead stored projects.budget renders as Spend0%).
    // Use regex word-boundary to avoid false match: "50%" contains "0%" literally, so we
    // check for the exact string "0%" preceded by "Spend" to detect the false-zero case.
    expect(spendTile!.textContent).toContain('50%');
    expect(spendTile!.textContent).not.toMatch(/^Spend0%$/);
  });

  afterEach(() => {
    budgetBox.data = 4_200_000; // reset to default
  });
});

// ── DD-MONEY-1: Actual follows complete mapped project-finances data ──
describe('ProjectDetailHeader — Actual tile derives from mapped project finances (DD-MONEY-1)', () => {
  // The dead stored project.spent field and separate committed PO total must not drive Actual.
  const deadSpentProject = {
    ...onHand,
    spent: 0, // as in production — the dead stored column
  } as unknown as ProjectWithRefs;

  it('DD-MONEY-1/A3 keeps the PMO purchase-order total out of Actual (#1739)', () => {
    roleBox.value = 'Finance';
    const { rerender } = render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} committedSpend={2_100_000}
      commitmentSource="pmo" ledgerBasis="pmo" /></ToastProvider></MemoryRouter>);
    const tile = (label: string) => Array.from(document.querySelectorAll('[data-testid="stat-tile"]'))
      .find((element) => element.textContent?.startsWith(label));
    // The committed purchase-order total is its own tile; Actual is recorded spend (the Budget tab's Spent basis),
    // so a half-paid order can never read as fully spent (#1739).
    expect(tile('PMO purchase orders')).toHaveTextContent('$2,100,000');
    expect(tile('Actual')).toHaveTextContent('$1,800,000');
    expect(tile('Actual')).not.toHaveTextContent('$2,100,000');
    // While the purchase-order read is still pending, that tile withholds — and Actual is unaffected by it.
    rerender(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} committedSpend={2_100_000}
      commitmentSource="pmo" ledgerBasis="pmo" commitmentPending /></ToastProvider></MemoryRouter>);
    expect(tile('PMO purchase orders')).toHaveTextContent('Loading Actual…');
    expect(tile('Actual')).toHaveTextContent('$1,800,000');
  });

  it('DD-MONEY-1/A3 withholds PMO Actual until the project-finances read succeeds (#1739)', () => {
    roleBox.value = 'Finance';
    financeBox.isPending = true;
    try {
      render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} committedSpend={2_100_000}
        commitmentSource="pmo" ledgerBasis="pmo" /></ToastProvider></MemoryRouter>);
      const actual = Array.from(document.querySelectorAll('[data-testid="stat-tile"]')).find((tile) => tile.textContent?.includes('Actual'));
      expect(within(actual as HTMLElement).getByTestId('stat-skeleton')).toBeInTheDocument();
      expect(actual).not.toHaveTextContent('$1,800,000');
      expect(actual).not.toHaveTextContent('$2,100,000');
    } finally {
      financeBox.isPending = false;
    }
  });

  it('a failed project-finances read shows Retry on the Actual tile and no number', async () => {
    roleBox.value = 'Finance';
    financeBox.isError = true;
    financeBox.isPending = false;
    financeBox.data = undefined as unknown as typeof financeBox.data;
    try {
      renderHeader('Finance', onHand, 2_100_000, 'not-tracked');
      const actual = Array.from(document.querySelectorAll('[data-testid="stat-tile"]')).find((tile) => tile.textContent?.includes('Actual')) as HTMLElement;
      expect(actual).toHaveTextContent('Could not be loaded');
      expect(actual).not.toHaveTextContent('$1,800,000');
      await userEvent.click(within(actual).getByRole('button', { name: 'Retry' }));
      expect(financeBox.refetch).toHaveBeenCalled();
    } finally {
      financeBox.isError = false;
    }
  });

  it('AC-CAT-016 names attributed cost under the Actual tile only when there is some', () => {
    financeBox.data = { actuals: { currency: 'USD', total: '1800000.00', tagged_total: '1500000.00', attributed_total: '300000.00',
      excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '1800000.00' }] } } as typeof financeBox.data;
    renderHeader('Finance', onHand, 2_100_000, 'not-tracked');
    const actual = Array.from(document.querySelectorAll('[data-testid="stat-tile"]')).find((tile) => tile.textContent?.includes('Actual'));
    expect(actual).toHaveTextContent('Includes $300,000 attributed');
  });

  it('AC-CAT-016 leaves the Actual tile unchanged when attributed cost is zero', () => {
    financeBox.data = { actuals: { currency: 'USD', total: '1800000.00', tagged_total: '1800000.00', attributed_total: '0.00',
      excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '1800000.00' }] } } as typeof financeBox.data;
    renderHeader('Finance', onHand, 2_100_000, 'not-tracked');
    const actual = Array.from(document.querySelectorAll('[data-testid="stat-tile"]')).find((tile) => tile.textContent?.includes('Actual'));
    expect(actual?.textContent).not.toMatch(/attributed/i);
  });

  it('DD-MONEY-1: ERP Actual keeps its source currency and withholds project-currency ratios', () => {
    financeBox.data = { actuals: { currency: 'IDR', total: '1800000.00', excludes_restricted_rows: false,
      categories: [{ category: 'Labor', mapped: true, amount: '1800000.00' }] } };
    renderHeader('Finance', onHand, 2_100_000, 'not-tracked');
    const tiles = Array.from(document.querySelectorAll('[data-testid="stat-tile"]'));
    const actual = tiles.find((tile) => tile.textContent?.includes('Actual'));
    expect(actual?.textContent).toContain('IDR');
    expect(actual?.textContent).toContain('Complete category coverage');
    expect(screen.queryByText('Contract remaining after cost')).not.toBeInTheDocument();
    expect(screen.queryByText('Spend')).not.toBeInTheDocument();
  });

  it('DD-MONEY-1: incomplete Actuals are never shown as a complete headline amount', () => {
    financeBox.data.actuals.total = '1780000.00';
    financeBox.data.actuals.categories.push({ category: 'Materials', mapped: false, amount: null });
    renderHeader();
    const actualTile = Array.from(document.querySelectorAll('[data-testid="stat-tile"]')).find((el) => el.textContent?.includes('Actual'));
    expect(actualTile?.textContent).toContain('Partial');
    expect(actualTile?.textContent).not.toContain('$1,780,000');
  });

  it('DD-MONEY-1: Actual shows complete mapped costs and stays distinct from committed spend', () => {
    financeBox.data.actuals.total = '3700000.00';
    financeBox.data.actuals.categories[0].amount = '3700000.00';
    renderHeader('Project Manager', deadSpentProject, 4_000_000);
    // Locate the "Actual" stat-tile, which is deliberately not the separate PO total.
    const tiles = document.querySelectorAll('[data-testid="stat-tile"]');
    const actualTile = Array.from(tiles).find((el) => el.textContent?.includes('Actual'));
    expect(actualTile).toBeTruthy();
    // The tile shows mapped actuals ($3,700,000), not the dead stored $0 or $4m committed amount.
    expect(actualTile!.textContent).toContain('$3,700,000');
    expect(actualTile!.textContent).not.toContain('$4,000,000');
    expect(actualTile!.textContent).not.toContain('$0');
  });
});

// ─────────────────────────────────────────────────────────────────────────────────────────────
// #548 / OD-TAX-1 §2 — every contract figure states its basis, and states the ROW's basis
// ─────────────────────────────────────────────────────────────────────────────────────────────
describe('#548 (OD-TAX-1): the contract value renders its tax basis', () => {
  const inclusive = { ...onHand, tax_treatment: 'inclusive', tax_amount: 495000 } as unknown as ProjectWithRefs;
  const exclusive = { ...onHand, tax_treatment: 'exclusive', tax_amount: 550000 } as unknown as ProjectWithRefs;
  const unstated = { ...onHand, contract_value: 0, tax_treatment: null, tax_amount: null } as unknown as ProjectWithRefs;

  it('#548: an INCLUSIVE contract has one visible basis presentation', () => {
    renderHeader('Finance', inclusive);
    expect(screen.getAllByTestId('contract-tile-tax-basis')).toHaveLength(1);
    expect(screen.getByTestId('contract-tile-tax-basis')).toHaveTextContent('incl. tax');
  });

  it('#548: an EXCLUSIVE contract reads "excl. tax" — the label is derived from the row, not fixed', () => {
    // ⚑ The pair is the oracle. One-treatment fixtures cannot distinguish a derived label from a
    // hardcoded one (the DD-CUR-6 / #529 blind spot named in this issue's own test note).
    renderHeader('Finance', exclusive);
    expect(screen.getAllByTestId('contract-tile-tax-basis')).toHaveLength(1);
    expect(screen.getByTestId('contract-tile-tax-basis')).toHaveTextContent('excl. tax');
  });

  it('#548: a project with NO stated treatment renders NO basis — never a guessed one', () => {
    // 0197 pairs a NULL treatment with a zero contract value: there is no figure to qualify, so a
    // label here would be a claim the database deliberately does not make.
    renderHeader('Finance', unstated);
    expect(screen.queryByTestId('contract-tile-tax-basis')).not.toBeInTheDocument();
  });

  it('#548: the basis follows the RECORD even when it differs from what other records use', () => {
    // The point of OD-TAX-1: a government/SOE contract quoted inclusive sits in the same org as
    // commercial contracts quoted exclusive, and each states its own basis.
    const { unmount } = renderHeader('Finance', inclusive);
    expect(screen.getByTestId('contract-tile-tax-basis')).toHaveAttribute('data-tax-basis', 'inclusive');
    unmount();
    renderHeader('Finance', exclusive);
    expect(screen.getByTestId('contract-tile-tax-basis')).toHaveAttribute('data-tax-basis', 'exclusive');
  });

  it('AC-S39-002: an unknown stored rate stays informational while the real contract prerequisite remains explicit', async () => {
    const user = userEvent.setup();
    const rateUnknown = {
      ...onHand,
      tax_rate: null,
      tax_base_numerator: 11,
      tax_base_denominator: 12,
    } as unknown as ProjectWithRefs;
    renderHeader('Finance', rateUnknown);

    const basis = screen.getByTestId('contract-tile-tax-basis');
    expect(basis).toHaveTextContent('excl. tax');
    expect(screen.queryByTestId('contract-tax-required-hint')).not.toBeInTheDocument();
    const trigger = within(basis).getByRole('button', { name: 'Show tax details' });
    const details = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    expect(details).not.toBeVisible();
    expect(details).toHaveTextContent('rate not recorded');
    await user.click(trigger);
    expect(details).toBeVisible();
    expect(details).toHaveTextContent('rate not recorded');
    expect(details).toHaveTextContent('DPP 11/12');
    expect(screen.queryByTestId('contract-tax-required-hint')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit contract value' }));
    expect(screen.getByTestId('contract-tax-required-hint')).toHaveTextContent(/State the tax treatment and the tax amount/);
    expect(screen.getByText(/Leave blank when the rate is not recorded; enter the tax amount instead/)).toBeInTheDocument();
  });
});

describe('#694 ProjectDetailHeader — contract-value adornment is the project currency', () => {
  const idrProject = { ...onHand, currency: 'IDR' } as ProjectWithRefs;
  const adornmentOf = (label: RegExp) => screen.getByLabelText(label).parentElement!.textContent;

  it('#694: an IDR project shows the IDR glyph beside Contract value and Tax amount, never $', async () => {
    renderHeader('Finance', idrProject);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    expect(adornmentOf(/^Contract value/i)).toBe(currencySymbol('IDR'));
    expect(adornmentOf(/tax amount/i)).toBe(currencySymbol('IDR'));
    expect(adornmentOf(/^Contract value/i)).not.toContain('$');
  });

  it('#694: a USD project still shows $', async () => {
    renderHeader('Finance', onHand);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
    expect(adornmentOf(/^Contract value/i)).toBe('$');
  });
});

describe('OD-TAX-4 / #856: the project VAT flag in the contract-value editor', () => {
  const openEditor = async (role: string, project: ProjectWithRefs = onHand) => {
    renderHeader(role, project);
    await userEvent.click(screen.getByRole('button', { name: /Edit contract value/i }));
  };

  it('AC-856-9 Finance sees the flag (on by default) and can switch it off with the value', async () => {
    await openEditor('Finance');
    const flag = screen.getByRole('checkbox', { name: /Subject to VAT/i });
    expect(flag).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(flag);
    await userEvent.clear(screen.getByRole('textbox', { name: /Contract value/i }));
    await userEvent.type(screen.getByRole('textbox', { name: /Contract value/i }), '100');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /record/i }));
    await waitFor(() =>
      expect(projectMutations.setContractValue.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', subjectToVat: false })),
    );
  });

  it('AC-856-9 an Executive edits the value but is not offered the flag', async () => {
    await openEditor('Executive');
    expect(screen.queryByRole('checkbox', { name: /Subject to VAT/i })).not.toBeInTheDocument();
  });

  it('AC-PPNC-013 a live invoice disables the VAT flag with a clear reason', async () => {
    vatBox.data = { eligible: false, reason: 'vat-live-invoice', hasInvoices: true };
    await openEditor('Finance');
    expect(screen.getByRole('checkbox', { name: /Subject to VAT/i })).toBeDisabled();
    expect(screen.getByTestId('contract-vat-flag-hint')).toHaveTextContent(/invoice that is not cancelled/i);
  });

  it('AC-PPNC-014 stale-save refusal retains the selected flag, shows one stable remedy, refetches, and never succeeds', async () => {
    projectMutations.setContractValue.mutateAsync.mockRejectedValueOnce(new AppError('diagnostic text', '42501', 'vat-live-invoice'));
    await openEditor('Finance');
    await userEvent.click(screen.getByRole('checkbox', { name: /Subject to VAT/i }));
    await userEvent.clear(screen.getByRole('textbox', { name: /Contract value/i }));
    await userEvent.type(screen.getByRole('textbox', { name: /Contract value/i }), '100');
    await userEvent.selectOptions(screen.getByLabelText(/tax treatment/i), 'exclusive');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    await userEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /record/i }));
    const remedy = await findToastAnnouncement('alert', /PPN was not changed.*invoice state changed/i);
    expect(remedy).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Subject to VAT/i })).toHaveAttribute('aria-checked', 'false');
    expect(vatBox.refetch).toHaveBeenCalled();
    expect(screen.queryByText(/Contract value updated/i)).not.toBeInTheDocument();
  });

  it('AC-PPNC-013 loading and unavailable reader states fail closed while preserving the stored flag', async () => {
    vatBox.isPending = true;
    await openEditor('Finance');
    expect(screen.getByRole('checkbox', { name: /Subject to VAT/i })).toBeDisabled();
    expect(screen.getByTestId('contract-vat-flag-hint')).toHaveTextContent(/checking whether PPN can be changed/i);
  });
});

// ── AC-RD-HDR-001 (PD-A): compact strip, no prose in figure slots ─────────────────────
describe('ProjectDetailHeader — compact strip (AC-RD-HDR-001)', () => {
  it('shows phone facts without opening a menu', () => {
    desktopBox.value = false;
    const factReads = vi.fn();
    const Fact = () => { factReads(); return <span>Phone project fact</span>; };
    render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact facts={<Fact />} /></ToastProvider></MemoryRouter>);
    expect(screen.getByText('Phone project fact')).toBeVisible();
    expect(factReads).toHaveBeenCalled();
  });
  it('keeps inline facts at the small-screen breakpoint even before desktop layout', () => {
    desktopBox.value = false;
    desktopBox.inline = true;
    render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact facts={<span>Inline project fact</span>} /></ToastProvider></MemoryRouter>);
    expect(screen.getByText('Inline project fact')).toBeVisible();
  });
  const tileLabels = () => screen.getAllByTestId('stat-tile').map((tile) => tile.firstElementChild?.textContent);
  const tileFor = (label: string) => screen.getAllByTestId('stat-tile').find((tile) => tile.firstElementChild?.textContent === label)!;

  it('AC-TH-007: keyboard opening project details keeps tooltips closed and Escape restores the menu trigger', async () => {
    desktopBox.value = false;
    render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact
      menuContent={<Tooltip content="Explanation"><span tabIndex={0}>Details</span></Tooltip>}
      /></ToastProvider></MemoryRouter>);
    const trigger = screen.getByRole('button', { name: 'Project actions' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Project details' });
    await userEvent.click(item);
    expect(await screen.findByText('Details')).toBeVisible();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('AC-1402-M2: the compact project details menu does not repeat the contract-value edit rule', async () => {
    render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact /></ToastProvider></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    expect(screen.queryByTestId('contract-value-read-explanation')).not.toBeInTheDocument();
    expect(screen.queryByText(/Contract value · read-only/i)).not.toBeInTheDocument();
  });

  it('AC-RD-HDR-001: PMO purchase orders get a tile only when PMO owns purchasing', () => {
    for (const source of ['not-tracked', 'unavailable'] as const) {
      const { unmount } = renderHeader('Finance', onHand, 0, source);
      expect(tileLabels()).not.toContain('PMO purchase orders');
      expect(screen.queryByText(/Not tracked in PMO/i)).not.toBeInTheDocument();
      unmount();
    }
    renderHeader('Finance', onHand, 2_100_000, 'pmo', 'pmo');
    expect(tileLabels()).toContain('PMO purchase orders');
  });

  it('AC-MONEY-DISPLAY: an incomplete Actual omits the figure and states why once', () => {
    financeBox.data.actuals.categories.push({ category: 'Materials', mapped: false, amount: null });
    renderHeader('Finance');
    const tile = tileFor('Actual');
    const value = tile.children[1];
    expect(value.textContent).toBe('');
    expect(tile.children[2]).toHaveTextContent(/^Partial$/);
    expect(tile).not.toHaveTextContent(/coverage|Updated/i);
  });

  it('AC-MONEY-DISPLAY: an unknown contract value omits the figure and says what is missing', () => {
    renderHeader('Finance', { ...onHand, contract_value: null } as unknown as ProjectWithRefs);
    const amount = screen.getByTestId('contract-value-amount');
    expect(amount).toHaveTextContent("The contract value hasn't been entered.");
    expect(amount).not.toHaveTextContent('—');
    expect(amount).not.toHaveTextContent('$');
  });

  it('AC-RD-HDR-001: contract-remaining and spend appear only when they have a value — no "No active budget" prose', () => {
    budgetBox.data = undefined;
    financeBox.data.actuals.categories.push({ category: 'Materials', mapped: false, amount: null });
    renderHeader('Finance');
    expect(tileLabels()).toEqual(['Contract', 'Actual']);
    expect(screen.queryByText(/No active budget/)).not.toBeInTheDocument();
  });

  it('AC-RD-HDR-001: a budget still loading shows no Spend tile (not a claim of no budget)', () => {
    budgetBox.data = undefined;
    budgetBox.isPending = true;
    renderHeader('Finance');
    expect(tileLabels()).not.toContain('Spend');
    expect(screen.queryByText(/Loading budget/)).not.toBeInTheDocument();
  });

  it('AC-RD-HDR-001: with a budget and complete Actual the strip carries every known figure', () => {
    setBudgetPosition({ budget: 4_200_000, spent: 1_800_000, openCommitment: 500_000, usedPercent: 55 });
    renderHeader('Finance', onHand, 2_100_000, 'pmo', 'pmo');
    expect(tileLabels()).toEqual(['Contract', 'PMO purchase orders', 'Actual', 'Contract remaining after cost', 'Budget used']);
  });

  it('AC-RD-HDR-001: "excl. tax" lives in the Contract tile; rate/DPP toggle only when DPP is not 1/1 or the rate is missing', () => {
    const { unmount } = renderHeader('Finance', { ...onHand, tax_rate: 11, tax_base_numerator: 1, tax_base_denominator: 1 } as unknown as ProjectWithRefs);
    expect(within(tileFor('Contract')).getByTestId('contract-tile-tax-basis')).toHaveTextContent(/^excl\. tax$/);
    expect(screen.queryByRole('button', { name: /tax details/i })).not.toBeInTheDocument();
    unmount();
    renderHeader('Finance', { ...onHand, tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12 } as unknown as ProjectWithRefs);
    expect(within(tileFor('Contract')).getByRole('button', { name: /show tax details/i })).toBeInTheDocument();
  });

  it('AC-RD-HDR-001 / RD-059: PMO number and client code are not duplicated in the header — the rail owns them', () => {
    renderHeader('Finance');
    expect(screen.queryByText('More project details')).not.toBeInTheDocument();
    expect(screen.queryByText(/PMO Project Number/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Client Project Code/)).not.toBeInTheDocument();
    expect(screen.getByText('Innovate Corp')).toBeInTheDocument();
    expect(screen.getByText(`PO CPO-2026-001 (${formatDay('2026-01-10')})`)).toBeInTheDocument();
  });
});

it('places project facts in the phone header and Edit in its menu, with no bar over the page', async () => {
  desktopBox.value = false;
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact onEditProject={vi.fn()} facts={<span>Project facts visible</span>} menuContent={<span>Sales history</span>} /></ToastProvider></MemoryRouter>);
  expect(within(screen.getByTestId('record-header')).getByText('Project facts visible')).toBeVisible();
  expect(screen.queryByTestId('record-mobile-primary')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
  expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
});

it('opens the project details from the project action menu', async () => {
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact menuContent={<span>Sales history</span>} /></ToastProvider></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
  expect(await screen.findByText('Sales history')).toBeVisible();
});

it('does not show an empty phone bar when the state action resolves to nothing and Edit is unavailable', () => {
  desktopBox.value = false;
  roleBox.value = 'Engineer';
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact primaryAction={<></>} /></ToastProvider></MemoryRouter>);
  expect(screen.getByTestId('record-mobile-primary')).not.toBeVisible();
});

it('docks the actual state action on phone and keeps Edit in the menu', async () => {
  desktopBox.value = false;
  const edit = vi.fn();
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact onEditProject={edit} primaryAction={<button type="button">Chase payment</button>} /></ToastProvider></MemoryRouter>);
  expect(within(screen.getByTestId('record-mobile-primary')).getByRole('button', { name: 'Chase payment' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  expect(edit).toHaveBeenCalledOnce();
});

it('#3709 REQ-06: the customer name in the identity line opens the company page for a person who may open companies', () => {
  roleBox.value = 'Project Manager';
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
  const link = within(screen.getByTestId('record-header')).getByRole('link', { name: 'Open Innovate Corp' });
  expect(link).toHaveAttribute('href', '/companies/c2');
});

it('#3709 REQ-08: a person who may not open companies sees the customer name in the identity line as plain text', () => {
  roleBox.value = 'Engineer';
  render(<MemoryRouter><ToastProvider><ProjectDetailHeader project={onHand} compact commitmentSource="not-tracked" ledgerBasis="erp" /></ToastProvider></MemoryRouter>);
  const identity = screen.getByTestId('project-identity-line');
  expect(within(identity).queryByRole('link')).toBeNull();
  expect(identity).toHaveTextContent('Innovate Corp');
});
