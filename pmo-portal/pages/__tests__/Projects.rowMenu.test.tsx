vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) }));
vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isPending: false, isError: false }) }));
/**
 * AC-PJ-RM-001..005 — Projects list rowMenu (Edit + Archive)
 *
 * T15opt: Add a rowMenu to the Projects DataTable matching Companies.tsx pattern:
 *   Edit  → ProjectFormModal mode=editHeader
 *   Archive → ConfirmDialog then archive mutation
 * Gated by the SAME can() checks the detail-header uses (edit | archive project).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// OD-TAX-1 (#548): the money forms now PRE-SELECT the org's `default_tax_treatment`, which is a
// live org read (`useOrgTaxDefault` → react-query + AuthContext). Only the READ is stubbed here —
// `useTaxTreatmentPreselect` stays the real implementation, so this suite renders the shipped
// seeding behaviour without needing a QueryClientProvider/AuthProvider it otherwise has no use for.
// The pre-selection rule itself is owned by src/hooks/useOrgTaxDefault.test.tsx.
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => 'exclusive' };
});

import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Projects from '../Projects';
// The page's lazy parts load before the tests so the first open is not cold (#3524).
await Promise.all([import('../projects/ProjectListActions'), import('../../components/ProjectFormModal')]);
import type { ProjectWithRefs } from '@/src/lib/db/projects';

// ── hoisted mocks ────────────────────────────────────────────────────────────
const { roleBox, projectMutations, deliverySummaryState } = vi.hoisted(() => ({
  roleBox: { value: 'Project Manager' },
  projectMutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  },
  deliverySummaryState: {
    p1: { deliveryPct: 50, committedSpend: 2_100_000, budget: 4_700_000 },
  },
}));

const projectsState = {
  data: [] as ProjectWithRefs[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

const seed = [
  {
    id: 'p1',
    name: 'Innovate Corp HQ Fit-Out',
    code: 'PRJ-001',
    status: 'Ongoing Project',
    client_id: 'c2',
    project_manager_id: 'u-alice',
    contract_value: 5000000, currency: 'USD',
    budget: 4700000,
    spent: 0,
    client: { name: 'Innovate Corp' },
    pm: { full_name: 'Alice Manager' },
    customer_contract_ref: null,
    contract_date: null,
    decided_at: null,
    start_date: null,
    end_date: '2026-12-18',
    org_id: 'org-1',
    archived_at: null,
    created_at: '',
  },
] as unknown as ProjectWithRefs[];

// FR-L10N-020: this tree reads the organisation currency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [{ id: 'c9', name: 'Asset Owner', type: 'Client' }], isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  useClientCompanies: () => ({ data: [{ id: 'c2', name: 'Innovate Corp', type: 'Client' }] }),
  useProjectManagers: () => ({ data: [{ id: 'u-alice', full_name: 'Alice Manager' }] }),
  useProjectMutations: () => projectMutations,
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: roleBox.value }),
}));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => ({ data: deliverySummaryState }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({
    effectiveRole: roleBox.value,
    realRole: roleBox.value,
    canImpersonate: false,
    viewAs: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

// ── helpers ──────────────────────────────────────────────────────────────────

const renderPage = (role = 'Project Manager') => {
  roleBox.value = role;
  return render(
    <MemoryRouter>
      <ToastProvider>
        <Projects />
      </ToastProvider>
    </MemoryRouter>,
  );
};

const openRowMenu = async () => {
  const rowActionsBtn = screen.getByRole('button', { name: /Row actions/i });
  await userEvent.click(rowActionsBtn);
};

beforeEach(() => {
  projectsState.data = seed as unknown as ProjectWithRefs[];
  projectsState.isPending = false;
  projectsState.isError = false;
  projectsState.refetch.mockClear();
  projectMutations.updateHeader.mutateAsync.mockReset();
  projectMutations.updateHeader.mutateAsync.mockResolvedValue({ id: 'p1', name: 'Updated' });
  projectMutations.archive.mutateAsync.mockReset();
  projectMutations.archive.mutateAsync.mockResolvedValue(undefined);
  roleBox.value = 'Project Manager';
});

// ── AC-PJ-RM-001: row-menu visibility gating ─────────────────────────────────

describe('AC-PJ-RM-001: Projects rowMenu RBAC gating', () => {
  it('AC-PJ-RM-001a: Project Manager sees "Row actions" button on each row', () => {
    renderPage('Project Manager');
    expect(screen.getByRole('button', { name: /Row actions/i })).toBeInTheDocument();
  });

  it('AC-PJ-RM-001b: Admin sees "Row actions" button (can edit + archive + delete)', () => {
    renderPage('Admin');
    expect(screen.getByRole('button', { name: /Row actions/i })).toBeInTheDocument();
  });

  it('AC-PJ-RM-001c: Engineer does NOT see a row menu (read-only index)', () => {
    renderPage('Engineer');
    // Engineers default to "My Projects"; but in the table view no row actions exist
    // Switch to All to ensure rows show
    // Engineers actually see the table but no row actions
    expect(screen.queryByRole('button', { name: /Row actions/i })).not.toBeInTheDocument();
  });

  it('AC-PJ-RM-001d: Finance does NOT see a row menu (cannot edit/archive projects)', () => {
    renderPage('Finance');
    expect(screen.queryByRole('button', { name: /Row actions/i })).not.toBeInTheDocument();
  });
});

it('QA PMO-013: "View tasks" is first in the row menu and opens the task list of that project', async () => {
  renderPage('Project Manager');
  await openRowMenu();
  const items = screen.getAllByRole('menuitem');
  expect(items[0]).toHaveTextContent('View tasks');
  await userEvent.click(items[0]);
  expect(navigate.mock.calls[0][0]).toBe('/projects/p1/tasks');
});

// ── AC-PJ-RM-002: Edit opens ProjectFormModal in editHeader mode ──────────────

describe('AC-PJ-RM-002: Edit via rowMenu opens the edit-header modal', () => {
  it('AC-PJ-RM-002a: clicking Edit in the row menu opens the ProjectFormModal with mode=editHeader', async () => {
    renderPage('Project Manager');
    await openRowMenu();
    expect(screen.getByRole('menuitem', { name: /Edit/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit/i }));
    // The edit modal title should appear
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Edit project/i })).toBeInTheDocument();
  });

  it('AC-PJ-RM-002b: the edit modal is pre-populated with the project name', async () => {
    renderPage('Project Manager');
    await openRowMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit/i }));
    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText(/project name/i);
    expect(nameInput).toHaveValue('Innovate Corp HQ Fit-Out');
  });

  it('AC-PJ-RM-002c: a valid edit submit calls updateHeader mutation', async () => {
    renderPage('Project Manager');
    await openRowMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Edit/i }));
    const dialog = await screen.findByRole('dialog');
    // Clear and re-type name
    const nameInput = within(dialog).getByLabelText(/project name/i);
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Renamed Project');
    await userEvent.click(within(dialog).getByRole('button', { name: /Save project/i }));
    await waitFor(() =>
      expect(projectMutations.updateHeader.mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'p1',
          input: expect.objectContaining({ name: 'Renamed Project' }),
        }),
      ),
    );
  });
});

// ── AC-PJ-RM-003: Archive via rowMenu ────────────────────────────────────────

describe('AC-PJ-RM-003: Archive via rowMenu shows confirm then calls archive mutation', () => {
  it('AC-PJ-RM-003a: PM sees Edit but NOT Archive (only Admin/Exec can archive)', async () => {
    renderPage('Project Manager');
    await openRowMenu();
    // PM can edit but cannot archive (ARCHIVE_ROLES = Admin·Exec)
    expect(screen.getByRole('menuitem', { name: /Edit/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Archive/i })).not.toBeInTheDocument();
  });

  it('AC-PJ-RM-003b: Admin sees both Edit and Archive in the row menu', async () => {
    renderPage('Admin');
    await openRowMenu();
    expect(screen.getByRole('menuitem', { name: /Edit/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Archive/i })).toBeInTheDocument();
  });

  it('AC-PJ-RM-003c: clicking Archive opens a confirmation dialog', async () => {
    renderPage('Admin');
    await openRowMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Archive/i }));
    // Confirm dialog should be open
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    // The dialog title contains "Archive"
    expect(dialog).toHaveTextContent(/Archive/i);
  });

  it('AC-PJ-RM-003d: confirming archive calls the archive mutation with the project id', async () => {
    renderPage('Admin');
    await openRowMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Archive/i }));
    await userEvent.click(screen.getByRole('button', { name: /Archive project/i }));
    await waitFor(() =>
      expect(projectMutations.archive.mutateAsync).toHaveBeenCalledWith('p1'),
    );
  });

  it('AC-PJ-RM-003e: cancelling the archive confirm does NOT call the mutation', async () => {
    renderPage('Admin');
    await openRowMenu();
    await userEvent.click(screen.getByRole('menuitem', { name: /Archive/i }));
    await userEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(projectMutations.archive.mutateAsync).not.toHaveBeenCalled();
  });
});
