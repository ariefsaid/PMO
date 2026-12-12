import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const { state } = vi.hoisted(() => ({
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
}));

vi.mock('@/src/hooks/useProjectListHealth', () => ({
  useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }),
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
  useProjectsMoneyCollection: () => ({ data: {}, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ role: 'Project Manager', currentUser: { id: 'pm-viewer' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('../../components/ProjectStatusControl', () => ({ default: () => null }));

import Projects from '../Projects';

beforeEach(() => {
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

function renderProjects() {
  return render(
    <MemoryRouter initialEntries={['/projects?view=table']}>
      <ToastProvider>
        <Projects />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Projects on assembled ListPage block (#3278)', () => {
  it('sorts rows when clicking any column header and hides/shows columns via Columns chooser with persistence', async () => {
    const user = userEvent.setup();
    const { unmount } = renderProjects();

    // Header has count, layout switch, Export & import, and primary action
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByTestId('list-page-count')).toHaveTextContent('2');
    expect(within(screen.getByTestId('list-page-toolbar')).getByRole('tablist', { name: /projects view/i })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /export and import/i })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: /new project/i })).toBeInTheDocument();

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
