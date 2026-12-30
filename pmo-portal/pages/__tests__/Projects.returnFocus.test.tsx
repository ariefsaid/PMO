vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) }));
vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isPending: false, isError: false }) }));
/**
 * Return focus (#3591): Cancel on the full-page create form lands back on the list with focus on the
 * "New project" button that opened it; a direct visit has no opener, so focus goes to <main>.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => 'exclusive' };
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { useListReturn } from '@/src/hooks/useListReturn';
import { MAIN_SCROLL_CLASS } from '@/src/components/shell/AppShell';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import Projects from '../Projects';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const seed = [
  { id: 'p1', name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001', status: 'Ongoing Project',
    client_id: 'c2', project_manager_id: 'u-alice', contract_value: 5000000, currency: 'USD', budget: 4700000,
    spent: 2100000, end_date: '2026-12-18', client: { name: 'Innovate Corp' }, pm: { full_name: 'Alice Manager' },
    customer_contract_ref: null, contract_date: null, decided_at: null },
];

const projectsState = { data: seed as unknown as ProjectWithRefs[], isPending: false, isError: false, refetch: vi.fn() };
const { roleBox, projectMutations, deliverySummaryState } = vi.hoisted(() => ({
  roleBox: { value: 'Admin' },
  projectMutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  },
  deliverySummaryState: {
    p1: { deliveryPct: 50, committedSpend: 2_100_000, budget: 4_700_000 },
  },
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isError: false }),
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
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: roleBox.value, realRole: roleBox.value, canImpersonate: false, viewAs: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isError: false, error: null, isPending: false }),
}));

function NewStub() {
  const { returnToList } = useListReturn({ list: 'projects' });
  return <button type="button" onClick={() => returnToList()}>Cancel</button>;
}

const renderAt = (entry: string) => {
  roleBox.value = 'Admin';
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <ToastProvider>
        <main className={MAIN_SCROLL_CLASS}>
        <Routes>
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/new" element={<NewStub />} />
        </Routes>
        </main>
      </ToastProvider>
    </MemoryRouter>,
  );
};

describe('New project return focus (#3591)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    projectsState.data = seed as unknown as ProjectWithRefs[];
    projectsState.isPending = false;
    projectsState.isError = false;
  });

  it('Cancel from /projects/new puts focus back on the New project button', async () => {
    renderAt('/projects');
    const opener = screen.getAllByRole('button', { name: /new project/i })[0];
    opener.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /new project/i })[0]).toHaveFocus());
  });

  it('Cancel puts focus back on the New project button of the empty list (#3586)', async () => {
    projectsState.data = [];
    renderAt('/projects');
    expect(await screen.findByText('No projects yet')).toBeInTheDocument();
    const opener = screen.getByRole('button', { name: /new project/i });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /new project/i })).toHaveFocus());
  });

  // Main-landmark focus on a route change is AppShell's job (useListReturn.test.tsx AC #879).
  it('opened directly (no opener): Cancel lands on the list without error', async () => {
    renderAt('/projects/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findAllByRole('button', { name: /new project/i })).not.toHaveLength(0);
  });
});
