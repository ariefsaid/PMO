import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { Constants } from '@/src/lib/supabase/database.types';
import { FinanceI18nTestProvider } from '@/test/financeI18nTestProvider';
import { financeTestI18n, financeTestI18nReady } from '@/test/financeI18nTestInstance';

const h = vi.hoisted(() => ({ readiness: 'ready', chart: vi.fn() }));

vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({
  useExpensePostingReadiness: () => ({ state: h.readiness, retry: vi.fn() }),
}));
vi.mock('@/src/lib/repositories/budgetProjection', () => ({
  listBudgetCategoryAccountMap: vi.fn(),
  listBudgetPostingAccountCatalogue: h.chart,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'fixture-org' } }) }));

import AccountingStatus from './AccountingStatus';

const CHART_KEY = ['uxs11', 'account-catalogue', 'fixture-org'];
const CATEGORIES = Constants.public.Enums.budget_category;

/** Stands in for the panel below that owns the chart read and fills the cache the status line watches. */
function ChartOwner() {
  useQuery({ queryKey: CHART_KEY, queryFn: h.chart });
  return null;
}
function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}{l.hash}</output>;
}

function renderStatus(queryClient: QueryClient, withChart = false) {
  return render(
    <FinanceI18nTestProvider>
      <MemoryRouter initialEntries={['/administration/accounting']}>
        <QueryClientProvider client={queryClient}>
          {withChart && <ChartOwner />}
          <AccountingStatus />
          <Where />
        </QueryClientProvider>
      </MemoryRouter>
    </FinanceI18nTestProvider>,
  );
}
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const mappedRows = (categories: readonly string[]) => categories.map((category, i) => ({
  id: `m-${i}`, category, erpAccount: `Account ${i}`, isPushTarget: true,
}));

beforeEach(async () => {
  await financeTestI18nReady;
  await financeTestI18n.changeLanguage('en');
  vi.clearAllMocks();
  h.readiness = 'ready';
  h.chart.mockResolvedValue({ accounts: [], source: 'mirror' });
});

it('AC-ADMIA-011 an Admin sees unmapped categories and posting off, and each link opens where it is fixed', async () => {
  const queryClient = newClient();
  queryClient.setQueryData(['budget-category-account-map'], mappedRows(CATEGORIES.slice(4)));
  h.readiness = 'inactive';
  renderStatus(queryClient);
  const user = userEvent.setup();

  await user.click(await screen.findByRole('link', { name: '4 categories not mapped' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/administration/accounting#budget-account-map');
  await user.click(screen.getByRole('link', { name: 'Expense posting off' }));
  expect(screen.getByTestId('where')).toHaveTextContent('/administration/integrations#erp-setup-domains');
});

it('AC-ADMIA-011 says nothing when every category is mapped and posting is on', () => {
  const queryClient = newClient();
  queryClient.setQueryData(['budget-category-account-map'], mappedRows(CATEGORIES));
  renderStatus(queryClient);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});

it('AC-ADMIA-012 a failed chart read shows once, and Retry recovers it', async () => {
  h.chart.mockRejectedValueOnce(new Error('Temporary chart read failure')).mockResolvedValue({ accounts: [], source: 'mirror' });
  renderStatus(newClient(), true);
  const user = userEvent.setup();

  expect(await screen.findByText('The account chart is unavailable.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.queryByText('The account chart is unavailable.')).not.toBeInTheDocument());
  expect(h.chart).toHaveBeenCalledTimes(2);
});

it('AC-ADMIA-012 a normal load starts no extra chart request and shows no Retry', async () => {
  renderStatus(newClient(), true);
  await waitFor(() => expect(h.chart).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});
