import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addBuilderFilter, builderChips } from './projectFilterBuilder.helpers';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';

/**
 * #1461 — the dashboard "Expense claims returned" figure counts the viewer's Rejected claims;
 * its drill carries `?status=Rejected`, and the list must open exactly that set (server-side
 * filter, shareable URL).
 */

const { claimsState, filtersSeen } = vi.hoisted(() => ({
  claimsState: {
    data: {
      rows: [] as Array<Record<string, unknown>>,
      truncated: false,
    },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  filtersSeen: [] as unknown[],
}));

vi.mock('@/src/hooks/useExpenseClaims', async () => {
  const { asPagedQuery } = await import('@/src/test/pagedQueryMock');
  return {
    useExpenseClaimPages: (filters?: unknown) => {
      filtersSeen.push(filters);
      return asPagedQuery(claimsState);
    },
    useExpenseClaimMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false } }),
  };
});
vi.mock('@/src/hooks/usePermission', () => ({
  usePermission: () => () => true,
}));
vi.mock('../expenses/useProjectChoices', () => ({
  useProjectChoices: () => ({ options: [] }),
}));
vi.mock('../expenses/useOwnAdvanceOptions', () => ({
  useOwnAdvanceOptions: () => ({ options: [] }),
}));
vi.mock('../expenses/AdvanceAgingCard', () => ({
  AdvanceAgingCard: () => null,
}));

import ExpenseClaims from '../ExpenseClaims';

const renderExpenses = (initialEntry = '/expenses') =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ImpersonationProvider realRole="Engineer">
        <ToastProvider>
          <ExpenseClaims />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  filtersSeen.length = 0;
  claimsState.isPending = false;
  claimsState.isError = false;
});

describe('#1461 — Expense claims ?status= drill', () => {
  it('passes the URL status to the server-side filters so the drill lands on exactly that set', () => {
    renderExpenses('/expenses?status=Rejected');
    expect(filtersSeen.at(-1)).toMatchObject({ status: 'Rejected' });
    // The shared status filter names a rejected expense "Returned".
    expect(builderChips().getByText(/Returned/)).toBeInTheDocument();
  });

  it('without a status param the list stays unfiltered', () => {
    renderExpenses('/expenses');
    expect(filtersSeen.at(-1)).toEqual({});
    expect(screen.queryByRole('button', { name: 'Status filter options' })).not.toBeInTheDocument();
  });

  it('names a rejected expense as Returned in the shared status filter', async () => {
    renderExpenses('/expenses');
    await addBuilderFilter(userEvent.setup(), 'Status', { value: 'Returned' });
    expect(filtersSeen.at(-1)).toMatchObject({ status: 'Rejected' });
  });
});
