/**
 * C-PR-1 — Procurement board empty-filter state.
 * AC-C-PR-1: when filtered.length===0 in board view, renders a single ListState
 * "No procurements match these filters" instead of empty stage columns.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const { procState } = vi.hoisted(() => ({
  procState: {
    // One Requested row; filtering by Paid will yield 0 matches
    data: [
      {
        id: 'pr1',
        title: 'Crane hire',
        code: 'PR-001',
        status: 'Requested',
        total_value: 5000, currency: 'USD',
        created_at: '2026-06-01T00:00:00Z',
        project: { name: 'Harbour', code: 'H001', project_manager_id: 'u1' },
        requested_by_id: 'u1',
        requested_by: { full_name: 'Alice' },
      },
    ] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Project Manager' }),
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
vi.mock('@/src/hooks/useProcurementCrud', () => ({
  useCreateProcurement: () => ({ mutateAsync: vi.fn() }),
}));
import Procurement from '../Procurement';

// list-working-set-return (#682): view is URL-owned now — force board view via `?view=board`
// (previously done by mocking the whole useProcurementView module, which also shadowed the
// DEFAULT_PROCUREMENT_VIEW/PROCUREMENT_VIEWS exports listWorkingSet.ts imports directly).
const renderPage = (search = '') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[`/procurement?view=board${search.replace(/^\?/, '&')}`]}>
        <ImpersonationProvider realRole="Project Manager">
          <ToastProvider>
            <Procurement />
          </ToastProvider>
        </ImpersonationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

describe('AC-C-PR-1: board view empty-filter state (no empty columns)', () => {
  it('AC-C-PR-1: board view with zero filter results shows "No procurements match these filters"', () => {
    // URL param ?status=Paid filters the single Requested row out → 0 rows
    renderPage('?status=Paid');

    // The empty ListState must be shown, not empty stage columns
    expect(screen.getByText(/No procurements match these filters/i)).toBeInTheDocument();
    // The stage columns must NOT be rendered
    expect(screen.queryByTestId('prstage-request')).toBeNull();
    expect(screen.queryByTestId('prstage-paid')).toBeNull();
  });

  it('AC-C-PR-1: board view with matching results renders stage columns (not empty state)', () => {
    // No filter → all rows show → board renders
    renderPage();

    // With no filter the single Requested row is present → board columns render
    // "No procurements match these filters" must NOT appear when there are results
    expect(screen.queryByText(/No procurements match these filters/i)).toBeNull();
    // The board stage column for the Requested row ("Request") should render
    expect(screen.getByTestId('prstage-request')).toBeInTheDocument();
  });
});
