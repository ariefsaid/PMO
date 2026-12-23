/**
 * AC-IXD-PIPE-W5-C5 — Projects toolbar: Engineer scope (N19)
 *
 * The Projects toolbar currently leads with manager-oriented filter chrome
 * (customer dropdown, PM dropdown) even for an Engineer who manages nothing
 * and only cares about their assigned projects.
 *
 * For the Engineer scope: hide the customer filter dropdown and PM filter
 * dropdown (manager-browse tools). The status SegFilter and search remain.
 * For non-Engineer roles (PM, Finance, Admin, Exec): toolbar is unchanged.
 *
 * TESTS:
 * 1. Engineer toolbar does NOT show the "Filter by customer" dropdown.
 * 2. Engineer toolbar does NOT show the "Filter by project manager" dropdown.
 * 3. Engineer toolbar STILL shows the status SegFilter tabs.
 * 4. Engineer toolbar STILL shows the search input.
 * 5. PM toolbar shows the customer filter dropdown (unchanged).
 * 6. PM toolbar shows the PM filter dropdown (unchanged).
 * 7. Finance toolbar shows both manager-oriented dropdowns (unchanged).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';

const { projectsState, myTasksState } = vi.hoisted(() => ({
  projectsState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  myTasksState: { data: [] as Array<Record<string, unknown>> },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('../../components/ProjectStatusControl', () => ({
  default: () => null,
}));

vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  useClientCompanies: () => ({
    data: [{ id: 'c1', name: 'Northwind Corp' }],
  }),
  useProjectManagers: () => ({
    data: [{ id: 'pm-1', full_name: 'Alice PM' }],
  }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
}));

vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasks: () => myTasksState,
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => ({ data: {} }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-eng', org_id: 'org-1' }, role: 'Engineer' }),
}));

import Projects from '../Projects';

const sampleProjects = [
  {
    id: 'p1',
    name: 'Northwind ERP',
    code: 'P-001',
    status: 'Ongoing',
    project_manager_id: 'pm-1',
    client_id: 'c1',
    contract_value: 100_000, currency: 'USD',
    budget: 80_000,
    spent: 40_000,
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Northwind Corp' },
    pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
];

beforeEach(() => {
  projectsState.data = sampleProjects;
  projectsState.isPending = false;
  projectsState.isError = false;
  myTasksState.data = [{ id: 't1', project_id: 'p1', assignee_id: 'u-eng' }];
});

const renderAs = (role: Role) =>
  render(
    <ImpersonationProvider realRole={role}>
      <MemoryRouter>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

const openFields = async () => {
  await userEvent.click(await screen.findByRole('button', { name: /^Add filter$/i }, { timeout: 5000 }));
  await screen.findByRole('option', { name: 'Status' });
};

describe('AC-IXD-PIPE-W5-C5 — Projects toolbar Engineer scope (N19)', () => {
  it('AC-IXD-PIPE-W5-C5-N19-1: Engineer filter builder does NOT offer the Customer field', async () => {
    renderAs('Engineer');
    await openFields();
    expect(screen.queryByRole('option', { name: 'Customer' })).not.toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-2: Engineer filter builder does NOT offer the Project manager field', async () => {
    renderAs('Engineer');
    await openFields();
    expect(screen.queryByRole('option', { name: 'Project manager' })).not.toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-3: Engineer toolbar STILL shows the status filter (not removed)', () => {
    renderAs('Engineer');
    // The approved list has one toolbar row, so the views are the options of one select.
    expect(screen.getByRole('combobox', { name: 'Status filter' })).toHaveValue('My Projects');
    expect(screen.getByRole('option', { name: /^all( \d+)?$/i })).toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-4: Engineer toolbar STILL shows the search input', () => {
    renderAs('Engineer');
    expect(screen.getByRole('searchbox', { name: /search projects/i })).toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-5: PM filter builder offers the Customer field', async () => {
    renderAs('Project Manager');
    await openFields();
    expect(screen.getByRole('option', { name: 'Customer' })).toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-6: PM filter builder offers the Project manager field', async () => {
    renderAs('Project Manager');
    await openFields();
    expect(screen.getByRole('option', { name: 'Project manager' })).toBeInTheDocument();
  });

  it('AC-IXD-PIPE-W5-C5-N19-7: Finance filter builder offers both manager-oriented fields', async () => {
    renderAs('Finance');
    await openFields();
    expect(screen.getByRole('option', { name: 'Customer' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Project manager' })).toBeInTheDocument();
  });
});
