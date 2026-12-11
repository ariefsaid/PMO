import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { addBuilderFilter, builderChips } from './projectFilterBuilder.helpers';

/**
 * R2 (ux/1110): status/kind/category all live in the URL on the expenses list (status was
 * already URL-owned for the #1461 drill; kind and category join it), so a filtered view
 * survives opening a claim and pressing Back, or a refresh.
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

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderExpenses = (initialEntry = '/expenses') =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ImpersonationProvider realRole="Engineer">
        <ToastProvider>
          <LocationProbe />
          <ExpenseClaims />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  filtersSeen.length = 0;
  claimsState.data = { rows: [], truncated: false };
  claimsState.isPending = false;
  claimsState.isError = false;
});

describe('R2 — expense filters live in the URL', () => {
  it('a refresh of ?kind=advance reopens the advances-only view and asks the server for it', () => {
    renderExpenses('/expenses?kind=advance');
    expect(screen.getByRole('tab', { name: /Advances/ })).toHaveAttribute('aria-selected', 'true');
    expect(filtersSeen.at(-1)).toMatchObject({ kind: 'advance' });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?kind=advance');
  });

  it('adding a budget category filter writes it into the URL and the server filters', async () => {
    const user = userEvent.setup();
    renderExpenses('/expenses');
    await addBuilderFilter(user, 'Budget category', { value: 'Equipment' });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?category=Equipment');
    expect(filtersSeen.at(-1)).toMatchObject({ budgetCategory: 'Equipment' });
  });

  it('adding a status filter writes it into the URL and the server filters', async () => {
    const user = userEvent.setup();
    renderExpenses('/expenses');
    await addBuilderFilter(user, 'Status', { value: 'Submitted' });
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?status=Submitted');
    expect(filtersSeen.at(-1)).toMatchObject({ status: 'Submitted' });
  });

  it('choosing a type writes it into the URL and the server filters', async () => {
    const user = userEvent.setup();
    renderExpenses('/expenses');
    await user.click(screen.getByRole('tab', { name: /Advances/ }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?kind=advance');
    expect(filtersSeen.at(-1)).toMatchObject({ kind: 'advance' });
  });

  it('status and category restore together from a shared link', () => {
    renderExpenses('/expenses?status=Rejected&category=Labor');
    expect(builderChips().getByText(/Returned/)).toBeInTheDocument();
    expect(builderChips().getByText(/Labor/)).toBeInTheDocument();
    expect(filtersSeen.at(-1)).toMatchObject({ status: 'Rejected', budgetCategory: 'Labor' });
  });

  it('keeps the true-empty copy and omits Clear filters when all filters use their defaults', () => {
    renderExpenses('/expenses');
    expect(screen.getByText('No expenses here yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it.each([
    ['status', 'Submitted'],
    ['kind', 'advance'],
    ['category', 'Labor'],
  ])('shows the filtered-empty state when %s differs from its default', (key, value) => {
    renderExpenses(`/expenses?${key}=${value}`);
    expect(screen.getByText('No expenses match these filters')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    expect(screen.queryByText('No expenses here yet')).not.toBeInTheDocument();
  });

  it('keeps the filtered-empty state to zero matches, not merely to a filter being set', () => {
    claimsState.data = {
      rows: [{
        id: 'c1', claim_number: 'EXP-1', kind: 'claim', title: 'Site visit', claimant: { full_name: 'Budi Field' },
        project: { name: 'Harbour Upgrade' }, budget_category: 'Special expenses', amount: 750000,
        currency: 'IDR', status: 'Submitted',
      }],
      truncated: false,
    };
    renderExpenses('/expenses?status=Submitted');

    expect(screen.getByRole('row', { name: /Site visit/ })).toBeInTheDocument();
    expect(screen.queryByText('No expenses match these filters')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
  });

  it('Clear filters restores every default and preserves unrelated query parameters', async () => {
    const user = userEvent.setup();
    renderExpenses('/expenses?status=Submitted&kind=advance&category=Labor&source=report');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?source=report');
    expect(screen.getByRole('tab', { name: /All expenses/ })).toHaveAttribute('aria-selected', 'true');
    expect(builderChips().queryByText(/Submitted/)).not.toBeInTheDocument();
    expect(builderChips().queryByText(/Labor/)).not.toBeInTheDocument();
    expect(filtersSeen.at(-1)).toEqual({});
    expect(screen.getByText('No expenses here yet')).toBeInTheDocument();
  });
});
