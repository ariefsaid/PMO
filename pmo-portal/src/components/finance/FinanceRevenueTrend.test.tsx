import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import FinanceRevenueTrend from './FinanceRevenueTrend';

const repo = vi.hoisted(() => ({ invoices: vi.fn(), payments: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'test' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { revenue: { listMonthlyInvoiceFacts: repo.invoices, listPaidPaymentFacts: repo.payments } } }));

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }) }));

const renderTrend = (enabled = true) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><FigureScope><FigureHiddenLine /><FinanceRevenueTrend today="2026-11-11" enabled={enabled} /></FigureScope></MemoryRouter></QueryClientProvider>,
);

const sharedClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const renderTrendOn = (today: string | null) => render(
  <QueryClientProvider client={sharedClient}><MemoryRouter><FigureScope><FigureHiddenLine /><FinanceRevenueTrend today={today} enabled /></FigureScope></MemoryRouter></QueryClientProvider>,
);

const months = ['2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'];

describe('FinanceRevenueTrend', () => {
  it('starts both reads before the organisation day is known, and shows nothing of them until it is', async () => {
    sharedClient.clear();
    const view = renderTrendOn(null);
    await vi.waitFor(() => { expect(repo.payments).toHaveBeenCalledTimes(1); expect(repo.invoices).toHaveBeenCalledTimes(1); });
    await Promise.resolve();
    expect(screen.queryByRole('img', { name: /invoiced and collected/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('finance-revenue-trend-gap')).not.toBeInTheDocument();
    view.rerender(<QueryClientProvider client={sharedClient}><MemoryRouter><FigureScope><FigureHiddenLine /><FinanceRevenueTrend today="2026-11-11" enabled /></FigureScope></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByRole('img', { name: /invoiced and collected/i })).toBeInTheDocument();
  });

  it('a failed read is not announced before the organisation day is known', async () => {
    repo.invoices.mockRejectedValue(new Error('unavailable'));
    repo.payments.mockRejectedValue(new Error('unavailable'));
    sharedClient.clear();
    renderTrendOn(null);
    await vi.waitFor(() => expect(repo.invoices).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('The monthly totals could not be loaded.')).not.toBeInTheDocument();
  });

  beforeEach(() => {
    repo.invoices.mockReset().mockResolvedValue(months.map((date, i) => ({ invoice_date: date, currency: 'USD', net: (i + 1) * 100, recovery: 0 })));
    repo.payments.mockReset().mockResolvedValue(months.map((date, i) => ({ date, status: 'Paid', currency: 'USD', amount: (i + 1) * 100 })));
  });

  it('renders invoiced and collected series on a cold mount', async () => {
    renderTrend();
    const chart = await screen.findByRole('img', { name: /invoiced and collected/i });
    expect(chart).toHaveAccessibleName(/Invoiced, excl. tax/);
    expect(chart).toHaveAccessibleName(/Collected \$600/);
    expect(repo.invoices).toHaveBeenCalledWith('2026-05-01', '2026-11-01');
  });

  it('shows invoiced and explains an unavailable collections series', async () => {
    repo.payments.mockRejectedValue(new Error('unavailable'));
    renderTrend();
    expect(await screen.findByTestId('finance-revenue-trend-gap')).toHaveTextContent('Collected is incomplete');
    expect(screen.getByRole('img', { name: /invoiced and collected/i })).toBeInTheDocument();
  });

  it('keeps the panel with one message and Retry when both series fail to load', async () => {
    repo.invoices.mockRejectedValue(new Error('unavailable'));
    repo.payments.mockRejectedValue(new Error('unavailable'));
    renderTrend();
    expect(await screen.findByText('The monthly totals could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText(/monthly series aren't available yet/i)).not.toBeInTheDocument();
    repo.invoices.mockResolvedValue(months.map((date, i) => ({ invoice_date: date, currency: 'USD', net: (i + 1) * 100, recovery: 0 })));
    repo.payments.mockResolvedValue(months.map((date, i) => ({ date, status: 'Paid', currency: 'USD', amount: (i + 1) * 100 })));
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('img', { name: /invoiced and collected/i })).toBeInTheDocument();
  });

  it('draws all six months with activity in one month', async () => {
    repo.invoices.mockResolvedValue([{ invoice_date: months[0], currency: 'USD', net: 100, recovery: 0 }]);
    repo.payments.mockResolvedValue([]);
    renderTrend();
    expect(await screen.findByRole('img', { name: /invoiced and collected/i })).toHaveAccessibleName(/Oct/);
  });

  it('keeps billing links in the chart header when there is no chart activity', async () => {
    repo.invoices.mockResolvedValue([]);
    repo.payments.mockResolvedValue([]);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><FigureScope><FigureHiddenLine /><FinanceRevenueTrend today="2026-11-11" enabled actions={<a href="/finance/billing-board">Claims board</a>} /></FigureScope></MemoryRouter></QueryClientProvider>);
    const link = await screen.findByRole('link', { name: 'Claims board' });
    await vi.waitFor(() => expect(screen.getByTestId('figures-hidden')).toHaveTextContent(/figure/i));
    expect(link.closest('[data-testid="finance-revenue-trend"]')).not.toBeNull();
    expect(screen.queryByRole('img', { name: /invoiced and collected/i })).not.toBeInTheDocument();
  });
});
