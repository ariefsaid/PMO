import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const { state, healthState, moneyState } = vi.hoisted(() => ({
  state: {
    data: [
      {
        id: 'p1',
        name: 'Zulu Pipeline',
        status: 'Ongoing Project',
        pmo_project_number: 'PMO-001',
        currency: 'USD',
        contract_value: 200_000,
        client: null,
        end_client: null,
        project_manager_id: 'pm-1',
        pm: { full_name: 'Zara' },
      },
      {
        id: 'p2',
        name: 'Alpha Terminal',
        status: 'Close-Out',
        pmo_project_number: 'PMO-002',
        currency: 'USD',
        contract_value: 900_000,
        client: null,
        end_client: null,
        project_manager_id: 'pm-2',
        pm: { full_name: 'Ben' },
      },
    ] as unknown as ProjectWithRefs[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  healthState: { data: undefined as Record<string, unknown> | undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn() },
  moneyState: { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() },
}));

const exportSpy = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exportSpy, busy: false }) }));
vi.mock('../projects/projectExportData', () => ({ readProjectExportData: async () => ({ money: {}, delivery: {} }) }));

vi.mock('@/src/hooks/useProjectListHealth', () => ({
  useProjectListHealth: () => healthState,
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => state,
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectsMilestoneDates: () => ({ data: [] }),
  useProjectMutations: () => ({ create: {}, updateHeader: {}, archive: {} }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectsDeliverySummary: () => ({ data: {} }) }));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({
  useProjectsMoneyCollection: () => moneyState,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ role: 'Project Manager', currentUser: { id: 'pm-viewer' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('../../components/ProjectStatusControl', () => ({ default: () => null }));

import Projects from '../Projects';
import { pickView } from '@/src/test/pickView';

beforeEach(() => {
  Object.assign(healthState, { data: undefined, isPending: false, isError: false, fetchStatus: 'idle' });
  Object.assign(moneyState, { data: {}, isPending: false, isError: false });
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const LocationProbe = () => <output data-testid="location">{useLocation().pathname}</output>;

function renderProjects(route = '/projects?view=table') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ToastProvider>
        <LocationProbe />
        <Projects />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Projects on assembled ListPage block (#3278)', () => {
  it('exports the filtered projects and opens the selected record', async () => {
    exportSpy.mockClear();
    const user = userEvent.setup();
    renderProjects();
    await user.type(screen.getByRole('searchbox', { name: /search projects/i }), 'Zulu');
    await user.click(screen.getByRole('button', { name: /export and import/i }));
    await user.click(await screen.findByRole('button', { name: /^export$/i }, { timeout: 10000 }));
    await waitFor(() => expect(exportSpy).toHaveBeenCalledOnce());
    expect((exportSpy.mock.calls[0] as unknown as [ProjectWithRefs[]])[0].map((p) => p.id)).toEqual(['p1']);
    await user.click(screen.getByRole('link', { name: 'Zulu Pipeline' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/projects/p1');
  });
  it('shows project rows while health is in flight, with individual pending cells that resolve in place', () => {
    Object.assign(healthState, { isPending: true, fetchStatus: 'fetching' });
    const { rerender } = renderProjects();
    const table = screen.getByTestId('projects-table-container');
    expect(within(table).getByText('Zulu Pipeline')).toBeInTheDocument();
    expect(within(table).getByText('Alpha Terminal')).toBeInTheDocument();
    const row = within(table).getByText('Zulu Pipeline').closest('tr')!;
    expect(within(row).getAllByLabelText(/loading/i).length).toBeGreaterThanOrEqual(2);
    const headers = within(table).getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toContain('Progress');

    Object.assign(healthState, { isPending: false, fetchStatus: 'idle', data: {
      p1: { currency: 'USD', budgetCurrency: 'USD', atRisk: true, overBudget: false, hasBudget: true, hasBudgetUsed: true, hasActual: true, hasDelivery: false },
      p2: { currency: 'USD', budgetCurrency: 'USD', atRisk: false, overBudget: false, hasBudget: true, hasBudgetUsed: true, hasActual: true, hasDelivery: false },
    } });
    Object.assign(moneyState, { data: { p1: { hasActiveBudget: true, activeBudgetAmount: '1000', activeBudgetCurrency: 'USD', actuals: { currency: 'USD', total: '950', complete: true, categories: [], excludesRestrictedRows: false }, budgetPosition: { currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000', spent: '950', usedPercent: '95', atRisk: true } } } });
    rerender(<MemoryRouter initialEntries={['/projects?view=table']}><ToastProvider><LocationProbe /><Projects /></ToastProvider></MemoryRouter>);
    expect(within(table).getByText('Zulu Pipeline')).toBeInTheDocument();
    expect(within(table).getByText('Alpha Terminal')).toBeInTheDocument();
    expect(within(row).queryByLabelText(/loading/i)).not.toBeInTheDocument();
    expect(within(table).getByText(/over budget|at risk/i)).toBeInTheDocument();
    expect(within(row).getByText(/950/)).toBeInTheDocument();
    // Health confirms that neither project has delivery data, so the provisional
    // Progress column is omitted while the remaining columns keep their order.
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent))
      .toEqual(headers.filter((header) => header !== 'Progress'));
  });

  it('does not show unconfirmed rows in a risk-filtered list while health is pending', () => {
    Object.assign(healthState, { isPending: true, fetchStatus: 'fetching' });
    renderProjects('/projects?view=table&filter=at-risk');
    expect(screen.getByTestId('projects-table-container')).toBeInTheDocument();
    expect(screen.queryByText('Zulu Pipeline')).not.toBeInTheDocument();
  });
  it('sorts rows when clicking any column header and hides/shows columns via Columns chooser with persistence', async () => {
    const user = userEvent.setup();
    const { unmount } = renderProjects();

    // Header has count, layout switch, Export & import, and primary action
    const header = screen.getByTestId('list-page-header');
    expect(within(screen.getByTestId('projects-toolbar-row')).getByTestId('list-page-count')).toHaveTextContent('2 projects');
    expect(within(header).queryByTestId('list-page-count')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('projects-toolbar-row')).getByRole('combobox', { name: /status filter/i })).toBeInTheDocument();
    expect(within(screen.getByTestId('list-page-toolbar')).getByRole('tablist', { name: /projects view/i })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /export and import/i })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /new project/i })).toBeInTheDocument();

    await pickView(/status filter/i, 'Ongoing');
    expect(within(screen.getByTestId('projects-toolbar-row')).getByTestId('list-page-count')).toHaveTextContent('1 of 2 projects');
    expect(screen.queryByText('Alpha Terminal')).not.toBeInTheDocument();
    await pickView(/status filter/i, 'All');

    const getProjectOrder = () =>
      screen.getAllByRole('row').slice(1).map((row) => within(row).getAllByRole('link')[0].textContent);

    // Click Project column header -> ascending
    const projectHeader = screen.getByRole('columnheader', { name: 'Project' });
    await user.click(within(projectHeader).getByRole('button'));
    expect(projectHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(getProjectOrder()).toEqual(['Alpha Terminal', 'Zulu Pipeline']);

    // Click again -> descending
    await user.click(within(projectHeader).getByRole('button'));
    expect(projectHeader).toHaveAttribute('aria-sort', 'descending');
    expect(getProjectOrder()).toEqual(['Zulu Pipeline', 'Alpha Terminal']);

    // Click Contract column header -> ascending numerically
    const contractHeader = screen.getByRole('columnheader', { name: 'Contract' });
    await user.click(within(contractHeader).getByRole('button'));
    expect(getProjectOrder()).toEqual(['Zulu Pipeline', 'Alpha Terminal']);

    // Group by PM via the toolbar Group control (between + Add filter and Columns)
    const groupSelect = screen.getByLabelText(/group by/i);
    expect(groupSelect).toBeInTheDocument();
    await user.selectOptions(groupSelect, 'pm');
    expect(screen.getByRole('button', { name: /Zara/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ben/i })).toBeInTheDocument();
    await user.selectOptions(groupSelect, 'none');

    // Hide PM column via toolbar Columns chooser
    expect(screen.getByRole('columnheader', { name: 'PM' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'PM' }));
    expect(screen.queryByRole('columnheader', { name: 'PM' })).not.toBeInTheDocument();

    // Persists across reload
    unmount();
    renderProjects();
    expect(screen.queryByRole('columnheader', { name: 'PM' })).not.toBeInTheDocument();
  });
});
