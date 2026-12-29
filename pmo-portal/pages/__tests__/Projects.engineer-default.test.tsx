import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { addBuilderFilter } from './projectFilterBuilder.helpers';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * B-11 (AC-W2-IXD-009): When an Engineer opens the Projects page the status
 * filter defaults to "My Projects" (not "All"), so they immediately see their
 * own assigned projects rather than the entire org list.
 *
 * Non-Engineer roles (e.g. PM, Finance) default to "All" (unscoped view).
 *
 * Owning layer: component (RTL) — AC-W2-IXD-009.
 */

// vi.hoisted must be first to avoid TDZ errors when referenced in vi.mock factories.
const { projectsState, myTasksState, milestoneState, clientsState } = vi.hoisted(() => ({
  projectsState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: true,
    isError: false,
    refetch: vi.fn(),
  },
  milestoneState: { data: undefined as undefined | Array<{ id: string; projectId: string; name: string; targetDate: string }>, isPending: false, isError: false, refetch: vi.fn() },
  clientsState: { data: [] as Array<{ id: string; name: string }>, isPending: false, isError: false, refetch: vi.fn() },
  // B-11 fix: the Engineer's "My Projects" derives from their assigned tasks.
  myTasksState: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() },
}));

// Stub the ProjectStatusControl — B-11 is about filter defaults, not status transitions.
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
  useClientCompanies: () => clientsState,
  useProjectManagers: () => ({ data: [] }),
  useProjectsMilestoneDates: () => milestoneState,
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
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

const renderAsEngineer = () =>
  render(
    <ImpersonationProvider realRole="Engineer">
      <MemoryRouter>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

const renderAsPM = (url = '/projects') =>
  render(
    <ImpersonationProvider realRole="Project Manager">
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

// The toolbar loads its filter builder on demand. Load it first, so a slow load does not use up a test's wait.
await import('../projects/ProjectFilterBuilder');

beforeEach(() => {
  // Populated state — the filter tab is only rendered when data exists.
  projectsState.isPending = false;
  projectsState.isError = false;
  projectsState.data = [
    {
      id: 'p1',
      name: 'Northwind ERP',
      code: 'P-001',
      status: 'Ongoing',
      project_manager_id: 'pm-1',
      client_id: 'c1',
      contract_value: 100000, currency: 'USD',
      spent: 40000,
      customer_contract_ref: null,
      client: { id: 'c1', name: 'Northwind' },
      pm: { id: 'pm-1', full_name: 'Alice PM' },
    },
    {
      id: 'p2',
      name: 'Acme Internal',
      code: 'P-002',
      status: 'Ongoing',
      project_manager_id: 'pm-1',
      client_id: 'c1',
      contract_value: 50000, currency: 'USD',
      spent: 10000,
      customer_contract_ref: null,
      client: { id: 'c1', name: 'Northwind' },
      pm: { id: 'pm-1', full_name: 'Alice PM' },
    },
  ];
  // The Engineer (u-eng) is assigned a task on p1 only — so "My Projects" must show p1, hide p2.
  milestoneState.data = undefined;
  milestoneState.refetch.mockClear();
  milestoneState.isPending = false;
  milestoneState.isError = false;
  clientsState.data = [];
  clientsState.isError = false;
  clientsState.refetch.mockClear();
  myTasksState.isPending = false;
  myTasksState.isError = false;
  myTasksState.refetch.mockClear();
  myTasksState.data = [{ id: 't1', project_id: 'p1', assignee_id: 'u-eng' }];
});

describe('Projects page — Engineer default filter (B-11, AC-W2-IXD-009)', () => {
  it('waits for assignments before showing My Projects results', () => {
    myTasksState.isPending = true;
    myTasksState.data = [];
    renderAsEngineer();
    expect(screen.queryByText(/no projects match these filters/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Northwind ERP')).not.toBeInTheDocument();
  });

  it('allows an Engineer to view all projects while assignments are pending', () => {
    myTasksState.isPending = true;
    myTasksState.data = [];
    renderAsEngineer();
    fireEvent.change(screen.getByRole('combobox', { name: 'Status filter' }), { target: { value: 'All' } });
    expect(screen.getByText('Northwind ERP')).toBeInTheDocument();
    expect(screen.getByText('Acme Internal')).toBeInTheDocument();
  });

  it('blocks both exports for failed cached assignments and restores fresh ownership on recovery', async () => {
    myTasksState.isError = true;
    const { rerender } = renderAsEngineer();
    fireEvent.click(screen.getByRole('button', { name: /^(export and import|options)$/i }));
    const exports = await screen.findAllByRole('button', { name: /^export$/i }, { timeout: 10000 });
    expect(exports).toHaveLength(1);
    exports.forEach((button) => expect(button).toBeDisabled());
    myTasksState.isError = false;
    myTasksState.data = [{ id: 't2', project_id: 'p2' }];
    rerender(<ImpersonationProvider realRole="Engineer"><MemoryRouter><ToastProvider><Projects /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    expect(screen.getByText('Acme Internal')).toBeInTheDocument();
    expect(screen.queryByText('Northwind ERP')).not.toBeInTheDocument();
    screen.getAllByRole('button', { name: /^export$/i }).forEach((button) => expect(button).toBeEnabled());
  }, 15000);

  it('allows retry when assignments cannot be read', () => {
    myTasksState.isError = true;
    myTasksState.data = [];
    const { rerender } = renderAsEngineer();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(myTasksState.refetch).toHaveBeenCalledOnce();
    myTasksState.isError = false;
    myTasksState.data = [{ id: 't1', project_id: 'p1' }];
    rerender(<ImpersonationProvider realRole="Engineer"><MemoryRouter><ToastProvider><Projects /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    expect(screen.getByText('Northwind ERP')).toBeInTheDocument();
    expect(screen.queryByText('Acme Internal')).not.toBeInTheDocument();
  });

  it('shows loading while calendar milestone dates are pending', () => {
    milestoneState.isPending = true;
    renderAsPM('/projects?view=calendar');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText(/no events this month/i)).not.toBeInTheDocument();
  });

  it('shows the empty calendar when no projects match and the dates query is disabled', async () => {
    milestoneState.isPending = true;
    renderAsPM('/projects?view=calendar&q=unmatched');
    expect(await screen.findByText(/no events this month/i)).toBeInTheDocument();
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
  });

  it('shows recovered calendar dates after retry', async () => {
    milestoneState.isError = true;
    const { rerender } = renderAsPM('/projects?view=calendar&month=2026-10');
    fireEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(milestoneState.refetch).toHaveBeenCalledOnce();
    milestoneState.isError = false;
    milestoneState.data = [{ id: 'm1', projectId: 'p1', name: 'Design review', targetDate: '2026-10-15' }];
    rerender(<ImpersonationProvider realRole="Project Manager"><MemoryRouter initialEntries={['/projects?view=calendar&month=2026-10']}><ToastProvider><Projects /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    expect(screen.getByRole('button', { name: /Northwind ERP \(Phase: Design review\)/i })).toBeInTheDocument();
    expect(screen.queryByText(/no events this month/i)).not.toBeInTheDocument();
  });

  it.each([false, true])('recovers customer filter options on mobile=%s', async (mobile) => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({ matches: !mobile, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn() })));
    clientsState.isError = true;
    const { rerender } = renderAsPM();
    if (mobile) fireEvent.click(screen.getByRole('button', { name: /^Options/i }));
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(clientsState.refetch).toHaveBeenCalledOnce();
    clientsState.isError = false;
    clientsState.data = [{ id: '11111111-1111-1111-1111-111111111111', name: 'Recovered Customer' }];
    rerender(<ImpersonationProvider realRole="Project Manager"><MemoryRouter><ToastProvider><Projects /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
    await addBuilderFilter(userEvent.setup(), 'Customer', { value: 'Recovered Customer' });
    expect(within(screen.getByRole('toolbar', { name: /active filters/i })).getByText('Recovered Customer')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('AC-W2-IXD-009: Engineer sees "My Projects" selected by default', () => {
    renderAsEngineer();
    // The approved list has one toolbar row, so the views are the options of one select.
    expect(screen.getByRole('combobox', { name: 'Status filter' })).toHaveValue('My Projects');
  });

  it('AC-W2-IXD-009: "All" is NOT selected by default for Engineer', () => {
    renderAsEngineer();
    expect(screen.getByRole('combobox', { name: 'Status filter' })).not.toHaveValue('All');
  });

  it('AC-W2-IXD-009: PM defaults to "All" (not "My Projects")', () => {
    renderAsPM();
    expect(screen.getByRole('combobox', { name: 'Status filter' })).toHaveValue('All');
  });

  it('AC-W2-IXD-009: Engineer "My Projects" shows projects they are ASSIGNED to (via tasks), not an empty PM-owned set', () => {
    renderAsEngineer();
    // p1 — Engineer has a task on it → shown under the default "My Projects" filter.
    expect(screen.getByText('Northwind ERP')).toBeInTheDocument();
    // p2 — no assigned task → hidden. (Pre-fix, "My Projects" was project_manager_id===self,
    // which is ALWAYS empty for an IC, so the default landed on an empty list.)
    expect(screen.queryByText('Acme Internal')).not.toBeInTheDocument();
  });
});

describe('#3541 first content of the project list', () => {
  it.each([
    ['slow', { data: null, isPending: true, isError: false }, 'pending'],
    ['empty', { data: [], isPending: false, isError: false }, 'ready'],
    ['failed', { data: null, isPending: false, isError: true }, undefined],
    ['answered', { data: [{ id: 'p1', name: 'Tower A', status: 'Ongoing Project', currency: 'USD', contract_value: 1 }], isPending: false, isError: false }, 'ready'],
  ])('%s project read', (_name, read, expected) => {
    Object.assign(projectsState, read);
    renderAsPM();
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
  it('is pending while an own-projects list still reads the tasks that decide it', () => {
    Object.assign(projectsState, { data: [{ id: 'p1', name: 'Tower A', status: 'Ongoing Project', currency: 'USD', contract_value: 1 }], isPending: false, isError: false });
    Object.assign(myTasksState, { isPending: true });
    renderAsEngineer();
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe('pending');
    Object.assign(myTasksState, { isPending: false });
  });
});
