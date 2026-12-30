/** Return focus (#3586): Cancel on the create form opened from Sales Pipeline lands back there, on the "New project" button. */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { MAIN_SCROLL_CLASS } from '@/src/components/shell/AppShell';

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => ({ data: { stages: [], projects: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useLostDeals: () => ({ data: [] }),
  useWonDeals: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [], isPending: false }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
// The page's own Cancel and back link are what is under test, not the form's fields.
vi.mock('../../components/ProjectFormModal', () => ({
  default: ({ onClose, backLabel }: { onClose: () => void; backLabel?: string }) => <button type="button" onClick={onClose}>Cancel to {backLabel}</button>,
}));

import SalesPipeline from '../SalesPipeline';
import ProjectNew from '../ProjectNew';

const renderAt = (entry: string) => render(
  <ImpersonationProvider realRole="Project Manager">
    <MemoryRouter initialEntries={[entry]}>
      <ToastProvider>
        <main className={MAIN_SCROLL_CLASS}>
          <Routes>
            <Route path="/sales" element={<SalesPipeline />} />
            <Route path="/projects" element={<h1>Projects list</h1>} />
            <Route path="/projects/new" element={<ProjectNew />} />
          </Routes>
        </main>
      </ToastProvider>
    </MemoryRouter>
  </ImpersonationProvider>,
);

describe('New project opened from Sales Pipeline (#3586)', () => {
  it('Cancel returns to Sales Pipeline with focus on its New project button', async () => {
    renderAt('/sales');
    screen.getByRole('button', { name: /new project/i }).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel to Sales Pipeline' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /new project/i })).toHaveFocus());
  });

  it('opened directly, Cancel still goes to Projects', async () => {
    renderAt('/projects/new');
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel to Projects' }));
    expect(await screen.findByRole('heading', { name: 'Projects list' })).toBeInTheDocument();
  });
});
