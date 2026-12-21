import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';

/**
 * B-2 (AC-W2-IXD-003 part 2 / D5): Finance's Procurement view offers a
 * "Needs approval" segment surfacing Requested PRs awaiting their approval.
 *
 * Finance (and PM) can approve procurement requests (Requested → Approved/Rejected).
 * Without this segment they must hunt the mixed status table to find actionable items.
 * The segment filter shows only Requested-status PRs (the ones needing approval action).
 *
 * Journey (restructured list): an approver lands on the "Needs you" tab, which lists the Requested
 * PRs awaiting their approval, and the Status filter also offers "Needs approval". An Engineer
 * cannot approve, so gets neither.
 */

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

const { procState, auth } = vi.hoisted(() => ({
  auth: { role: 'Finance' as string },
  procState: {
    data: [
      { id: 'pr1', title: 'Pending PR', code: 'PR-001', status: 'Requested', total_value: 5000, currency: 'USD', created_at: '2026-01-01', project: { name: 'Project A', project_manager_id: 'u-self' }, requested_by_id: 'u-alice', requested_by: { full_name: 'Alice' } },
      { id: 'pr2', title: 'Draft PR', code: 'PR-002', status: 'Draft', total_value: 1000, currency: 'USD', created_at: '2026-01-02', project: { name: 'Project B', project_manager_id: 'u-self' }, requested_by_id: 'u-self', requested_by: { full_name: 'Bob' } },
    ] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: auth.role }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
  useVendorOptions: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [] }), useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useScopedPurchaseList', () => ({ useScopedPurchaseList: () => ({
  ...procState, first: procState.isPending || procState.isError ? undefined : { rows: procState.data, total: procState.data.length, mayOrder: false, mayReadAllCases: false, totals: [] },
}) }));
vi.mock('@/src/hooks/useProcurementCrud', () => ({ useCreateProcurement: () => ({ mutateAsync: vi.fn(), isPending: false }) }));
import ProcurementPage from '../Procurement';

const renderAs = (realRole: Role, path = '/') => {
  auth.role = realRole; // the signed-in session role the shared list block reads
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpersonationProvider realRole={realRole}>
        <MemoryRouter initialEntries={[path]}>
          <ToastProvider>
            <ProcurementPage />
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );
};

const statusOptionNames = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: /^add filter$/i }));
  const nonSelectOptions = async (name?: string | RegExp) =>
    (await screen.findAllByRole('option', name ? { name } : undefined)).filter((el) => !el.closest('select'));
  await user.click((await nonSelectOptions(/^Status$/))[0]);
  const op = (await nonSelectOptions(/^is$/i).catch(() => []))[0];
  if (op) await user.click(op);
  else await user.click(await screen.findByRole('button', { name: /^select…$/i }));
  if (op) await waitFor(() => expect(screen.queryByRole('option', { name: /^is$/i })).not.toBeInTheDocument());
  const names = (await nonSelectOptions()).map((option) => option.textContent);
  await user.keyboard('{Escape}');
  return names;
};

describe('Procurement — approver reaches requests needing approval (B-2, AC-W2-IXD-003)', () => {
  it.each<Role>(['Finance', 'Project Manager'])(
    'AC-W2-IXD-003: %s opens "Needs you" from its tab with the Requested PR awaiting their approval, and can filter Status to "Needs approval"',
    async (role) => {
      renderAs(role, '/?tab=needs-you');
      const needsYou = screen.getByRole('option', { name: /^Needs you 1/ }) as HTMLOptionElement;
      expect(needsYou.selected).toBe(true);
      // The queue holds the pending request only — not the Draft that needs no approval.
      expect(screen.getAllByText('Pending PR').length).toBeGreaterThan(0);
      expect(screen.queryByText('Draft PR')).not.toBeInTheDocument();
      expect(await statusOptionNames()).toContain('Needs approval');
    },
  );

  it('AC-W2-IXD-003: an Engineer has an empty "Needs you" queue and no "Needs approval" status (cannot approve)', async () => {
    renderAs('Engineer');
    expect(screen.getByRole('option', { name: /^Needs you 0/ })).toBeInTheDocument();
    expect((screen.getByRole('option', { name: /^All/ }) as HTMLOptionElement).selected).toBe(true);
    expect(await statusOptionNames()).not.toContain('Needs approval');
    // Engineer only sees their own request, never the approval-pending one raised by someone else.
    expect(screen.queryByText('Pending PR')).not.toBeInTheDocument();
    expect(screen.getAllByText('Draft PR').length).toBeGreaterThan(0);
  });
});

describe('CW-6: Procurement keeps "Needs approval" as the single approvals doorway in the toolbar', () => {
  it('CW-6: an approver does not see a redundant "See all approvals" toolbar link', () => {
    renderAs('Finance');
    expect(screen.queryByRole('link', { name: /all approvals/i })).not.toBeInTheDocument();
  });

  it('CW-6: an Engineer (non-approver) also sees no approvals toolbar link', () => {
    renderAs('Engineer');
    expect(screen.queryByRole('link', { name: /all approvals/i })).not.toBeInTheDocument();
  });
});
