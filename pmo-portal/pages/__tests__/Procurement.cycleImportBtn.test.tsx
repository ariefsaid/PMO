/**
 * AC-E15-E17: "Import cycle data" button — render assertion (ADR-0010 unit layer).
 *
 * The e2e journey covers the import flow end-to-end; this unit test asserts
 * the button renders and is enabled for a canCreate role (ADR-0010 rule: each AC
 * at the lowest sufficient layer — render assertion belongs here, journey in e2e).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/ui';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import type { Role } from '@/src/auth/AuthContext';

const { procState, createState, auth } = vi.hoisted(() => ({
  auth: { role: 'Admin' as string },
  procState: {
    data: [
      {
        id: 'pr1',
        title: 'Test Request',
        code: 'PR-001',
        status: 'Requested',
        total_value: 5000, currency: 'USD',
        created_at: '2026-06-01T00:00:00Z',
        project: { name: 'Harbour' },
        requested_by_id: 'u-admin',
        requested_by: { full_name: 'Admin User' },
      },
    ] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  createState: { mutateAsync: vi.fn() },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-admin', org_id: 'org-1' }, role: auth.role }),
}));
vi.mock('@/src/hooks/useFkOptions', () => ({
  useProjectOptions: () => ({ data: [] }),
  useVendorOptions: () => ({ data: [] }),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => ({ data: [] }), useProject: () => ({ data: null }) }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => procState, useProjectProcurements: () => procState }));
vi.mock('@/src/hooks/useProcurementServerList', () => import('@/pages/__tests__/helpers/procurementServerListFake'));
vi.mock('@/src/hooks/useProcurementCrud', () => ({ useCreateProcurement: () => createState }));
import ProcurementPage from '../../pages/Procurement';

const renderAs = (realRole: Role) => {
  auth.role = realRole; // the signed-in session role the shared list block reads
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ImpersonationProvider realRole={realRole}>
        <MemoryRouter>
          <ToastProvider>
            <ProcurementPage />
          </ToastProvider>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  procState.isPending = false;
  procState.isError = false;
});

describe('Procurement — Import cycle data button (AC-E15-E17)', () => {
  it('AC-E15-E17: renders "Import cycle data" button (not "Import cycle") in More for a canCreate Admin role', async () => {
    renderAs('Admin');
    await userEvent.setup().click(screen.getByRole('button', { name: /^More$/i }));
    // E15: new label "Import cycle data"
    expect(screen.getByRole('button', { name: /import cycle data/i })).toBeInTheDocument();
    // Confirm the old label is gone
    expect(screen.queryByRole('button', { name: /^import cycle$/i })).not.toBeInTheDocument();
  });

  it('AC-E15-E17: "Import cycle data" button is enabled for a canCreate Admin', async () => {
    renderAs('Admin');
    await userEvent.setup().click(screen.getByRole('button', { name: /^More$/i }));
    const btn = screen.getByRole('button', { name: /import cycle data/i });
    expect(btn).toBeEnabled();
  });

  it('AC-E15-E17: "Import cycle data" button is also visible for Engineer (any member can raise)', async () => {
    renderAs('Engineer');
    await userEvent.setup().click(screen.getByRole('button', { name: /^More$/i }));
    // Engineers CAN create procurement (any member may raise a PR — policy.test line 30).
    // The button is shown (canCreate=true for Engineer).
    expect(screen.getByRole('button', { name: /import cycle data/i })).toBeInTheDocument();
  });
});
