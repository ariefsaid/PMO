import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { FinancesCard, LeftToBillSection } from './FinancesCard';
import type { OwedSplit } from '@/src/components/dashboard/restructure/useCompanyFigures';

const split = (over: Partial<OwedSplit> = {}): OwedSplit => ({
  count: 6, notDue: [{ currency: 'USD', amount: 511_000 }], overdue: [{ currency: 'USD', amount: 640_000 }], overdueCount: 3, unknownBalances: 0, oldestDays: 92, ...over,
});

describe('FinancesCard', () => {
  it('reads each part of the invoice count line whole, so the line can only break at the separator', () => {
    render(
      <MemoryRouter>
        <FinancesCard currency="USD" receivables={split()} receivablesPending={false} receivablesError={false}
          payables={split({ count: 4, oldestDays: 105 })} payablesPending={false} payablesError={false} retry={() => {}} />
      </MemoryRouter>,
    );
    const owedToUs = screen.getByTestId('owed-to-us');
    expect(within(owedToUs).getByText('6 invoices')).toBeInTheDocument();
    expect(within(owedToUs).getByText('oldest 92 days overdue')).toBeInTheDocument();
    expect(within(owedToUs).getByText('6 invoices').parentElement).toHaveTextContent('6 invoices · oldest 92 days overdue');
    expect(within(screen.getByTestId('owed-to-suppliers')).getByText('oldest 105 days')).toBeInTheDocument();
  });
});

describe('LeftToBillSection', () => {
  const rows = Array.from({ length: 7 }, (_, index) => ({ id: `p${index}`, name: `Project ${index + 1}`, amount: 1000 * (7 - index) }));

  it('shows a lone project as a named amount without a completion bar', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={[{ id: 'one', name: 'Canal works', amount: 2500 }]} pending={false} error={false} retry={() => {}} /></MemoryRouter>);
    const section = screen.getByTestId('left-to-bill-projects');
    expect(within(section).getByText('Canal works')).toBeVisible();
    expect(within(section).queryByRole('img')).toBeNull();
    expect(within(section).queryByTestId('rank')).toBeNull();
    expect(within(section).getByTestId('left-to-bill-rank')).toHaveTextContent('The only project with an amount left to bill');
    expect(within(section).getByRole('link', { name: /open reports/i })).toHaveAttribute('href', '/finance/reports');
    expect(section).toHaveTextContent(/2[.,]5/);
  });

  it('draws zero at zero and compares fractional values against their actual maximum', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={[
      { id: 'zero', name: 'Zero remaining', amount: 0 },
      { id: 'small', name: 'Small remaining', amount: 0.1 },
      { id: 'larger', name: 'Larger remaining', amount: 0.2 },
    ]} pending={false} error={false} retry={() => {}} /></MemoryRouter>);
    const bars = within(screen.getByTestId('left-to-bill-projects')).getAllByRole('img');
    expect(bars.map(bar => bar.querySelector('rect:last-child')?.getAttribute('width'))).toEqual(['0%', '50%', '100%']);
  });

  it('names as many projects as it is given room for, with reports one tap away for the rest', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={rows} pending={false} error={false} retry={() => {}} limit={5} /></MemoryRouter>);
    const section = screen.getByTestId('left-to-bill-projects');
    // Each project's bar is a figure named with the project and its amount; the sixth is left to the report.
    const bars = within(section).getAllByRole('img').map((bar) => bar.getAttribute('aria-label'));
    expect(bars).toHaveLength(5);
    expect(within(section).getByTestId('left-to-bill-rank')).toHaveTextContent('Top 5 of 7 projects, most left to bill first');
    expect(within(section).getAllByTestId('rank').map((n) => n.textContent)).toEqual(['1', '2', '3', '4', '5']);
    expect(bars[0]).toMatch(/^Project 1: /);
    expect(bars[4]).toMatch(/^Project 5: /);
    expect(bars.join(' ')).not.toContain('Project 6');
    expect(within(section).getByRole('link', { name: /open reports/i })).toHaveAttribute('href', '/finance/reports');
  });
});
