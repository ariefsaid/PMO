import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProcurementKpiRow } from '../ProcurementKpiRow';

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-20', isPending: false, isError: false, retry: vi.fn() }) }));

/**
 * PERF-1130: the tiles draw the server's figures (procurement_list_figures). Which purchases count and how their
 * balances and the oldest invoice date are found is proved in supabase/tests/2877_procurement_list_server.test.sql.
 * The contract here: the tiles show what they are given, follow new figures, and an engineer never gets the money tile.
 */
const usd = (amount: number) => [{ currency: 'USD', amount, unknown: false, knownAmount: amount, unknownCount: 0 }];
const ordered = { count: 0, totals: [] };

describe('ProcurementKpiRow data contract', () => {
  it('shows the figures it was given, and follows new figures', () => {
    const { rerender } = render(<ProcurementKpiRow unpaid={{ count: 1, oldestInvoiceDate: '2026-10-02', totals: usd(5_000) }} ordered={ordered} role="Finance" />);
    expect(screen.getByText(/^1 procurement/)).toBeInTheDocument();
    expect(screen.getByTestId('summary-total-unpaid')).toHaveTextContent('$5K');

    rerender(<ProcurementKpiRow unpaid={{ count: 2, oldestInvoiceDate: '2026-10-02', totals: usd(12_000) }} ordered={ordered} role="Finance" />);

    expect(screen.getByText(/^2 procurements/)).toBeInTheDocument();
    expect(screen.getByTestId('summary-total-unpaid')).toHaveTextContent('$12K');
  });

  it('states the oldest supplier-invoice age from its date, and none without one', () => {
    const { rerender } = render(<ProcurementKpiRow unpaid={{ count: 1, oldestInvoiceDate: '2026-10-02', totals: usd(5_000) }} ordered={ordered} role="Finance" />);
    expect(screen.getByText(/Invoice age 18 days/)).toBeInTheDocument();

    rerender(<ProcurementKpiRow unpaid={{ count: 1, oldestInvoiceDate: null, totals: usd(7_000) }} ordered={ordered} role="Finance" />);
    expect(screen.queryByText(/Invoice age/)).not.toBeInTheDocument();
  });

  it('re-renders when the viewer changes, so an engineer never keeps the money tiles', () => {
    const unpaid = { count: 1, oldestInvoiceDate: '2026-10-02', totals: usd(5_000) };
    const { rerender } = render(<ProcurementKpiRow unpaid={unpaid} ordered={ordered} role="Finance" />);
    expect(screen.getByTestId('summary-total-unpaid')).toBeInTheDocument();

    rerender(<ProcurementKpiRow unpaid={unpaid} ordered={ordered} role="Engineer" />);

    expect(screen.queryByTestId('summary-total-unpaid')).not.toBeInTheDocument();
    expect(screen.queryByText('Supplier invoices unpaid')).not.toBeInTheDocument();
  });
});
