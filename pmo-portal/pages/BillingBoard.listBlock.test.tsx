import '@/test/stubGetAnimations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import React from 'react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import type { BoardRow } from '@/src/lib/billingBoard';
import { addBuilderFilter } from './__tests__/projectFilterBuilder.helpers';

/**
 * #3286 role-job test — Billing board, job role Finance Manager.
 *
 * The person who chases claims finds one by its project or work order, and narrows the board to one project.
 */

const h = vi.hoisted(() => ({
  rows: [] as BoardRow[],
  truncated: false,
}));

const claim = (over: Partial<BoardRow> & { claimId: string }): BoardRow => ({
  projectId: 'p-1', projectName: 'Northwind ERP', workOrderId: null, woNumber: null,
  claimCreatedAt: '2026-11-01', claimValue: '1000.00', currency: 'IDR', stepCount: 2, stepsDone: 1,
  currentPosition: 1, currentName: 'Senior review', ownerRole: 'finance_manager', startedOn: '2026-11-02',
  lastCompletedOn: null, dueOn: null, allDone: false, today: '2026-12-01', ...over,
});

vi.mock('@/src/hooks/useBillingBoard', () => ({
  useBillingBoard: (projectId: string | null, enabled = true) => {
    if (projectId && enabled) {
      const rows = h.rows.filter((row) => row.projectId === projectId);
      return { data: { rows, truncated: false }, isPending: false, isError: false, isSuccess: true, refetch: vi.fn() };
    }
    return { data: { rows: h.rows, truncated: h.truncated }, isPending: false, isError: false, isSuccess: true, refetch: vi.fn() };
  },
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-fm', org_id: 'org-1', built_in_role: 'finance_manager' },
    role: 'Finance',
  }),
}));

import BillingBoard from './BillingBoard';

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const mount = (entry = '/finance/billing-board') => render(
  <MemoryRouter initialEntries={[entry]}>
    <LocationProbe />
    <Routes>
      <Route path="/finance/billing-board" element={<BillingBoard />} />
    </Routes>
  </MemoryRouter>,
);

const stubWideViewport = () => {
  // The assembled block switches to its compact toolbar below 1280px; a real desktop is assumed here.
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(() => {
    stubWideViewport();
  h.rows = [
    claim({ claimId: 'c1', projectName: 'Northwind ERP', woNumber: 'WO-12' }),
    claim({ claimId: 'c2', projectName: 'Garuda depot', projectId: 'p-2', currentName: 'Invoiced', allDone: true }),
  ];
  h.truncated = false;
});

describe('a Finance Manager runs the billing board', () => {
  it('finds a claim by its work order and narrows the board to one project', async () => {
    mount();
    expect(await screen.findByText('Northwind ERP')).toBeInTheDocument();
    expect(screen.getByText('Garuda depot')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search claims'), 'wo-12');
    await waitFor(() => expect(screen.queryByText('Garuda depot')).not.toBeInTheDocument());
    expect(screen.getByText('Northwind ERP')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Search claims'));
    await addBuilderFilter(userEvent.setup(), 'Project', { value: /Garuda depot/i });
    await waitFor(() => expect(screen.getByTestId('location-probe').getAttribute('data-search')).toBe('?project=p-2'));
    await waitFor(() => expect(screen.queryByText('Northwind ERP')).not.toBeInTheDocument());
    expect(screen.getAllByText('Garuda depot').length).toBeGreaterThan(0);
  });

  it('shows the board’s own step headings, with an empty step still headed', async () => {
    h.rows = [claim({ claimId: 'c1' })];
    mount();
    expect(await screen.findByText('Northwind ERP')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Claim steps' })).toBeInTheDocument();
    expect(screen.getByText('Senior review')).toBeInTheDocument();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
