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
  const rows = Array.from({ length: 7 }, (_, index) => ({ id: `p${index}`, name: `Project ${index + 1}`, amount: 1000 * (7 - index), contract: 10_000 }));

  it('names as many projects as it is given room for, with reports one tap away for the rest', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={rows} pending={false} error={false} retry={() => {}} limit={5} /></MemoryRouter>);
    const section = screen.getByTestId('left-to-bill-projects');
    // Each project's bar is a figure named with the project and its amount; the sixth is left to the report.
    const bars = within(section).getAllByRole('img').map((bar) => bar.getAttribute('aria-label'));
    expect(bars).toHaveLength(5);
    expect(bars[0]).toMatch(/^Project 1: /);
    expect(bars[4]).toMatch(/^Project 5: /);
    expect(bars.join(' ')).not.toContain('Project 6');
    expect(within(section).getByRole('link', { name: /open reports/i })).toHaveAttribute('href', '/finance/reports');
  });

  it('draws each project as the share of its contract already billed: filled part billed, empty part left', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={[{ id: 'p1', name: 'Solo', amount: 2_000_000, contract: 8_000_000 }, { id: 'p2', name: 'Untouched', amount: 5_000_000, contract: 5_000_000 }]} pending={false} error={false} retry={() => {}} /></MemoryRouter>);
    const [solo, untouched] = within(screen.getByTestId('left-to-bill-projects')).getAllByRole('img');
    expect(solo).toHaveAccessibleName(/^Solo: .*2.*left of .*8.*, 75% billed$/);
    // Three quarters of the signed work is billed, so the filled mark is three quarters of the track.
    expect(solo.querySelectorAll('rect')[1]).toHaveAttribute('width', '75%');
    // Nothing billed: the track alone, never a full bar, and it says so.
    expect(untouched.querySelectorAll('rect')).toHaveLength(1);
    expect(untouched).toHaveAccessibleName(/0% billed$/);
  });

  it('draws no bar when the contract value is unknown: unknown is neither empty nor full', () => {
    render(<MemoryRouter><LeftToBillSection currency="USD" rows={[{ id: 'a', name: 'A', amount: 400, contract: null }, { id: 'b', name: 'B', amount: 100, contract: 1000 }]} pending={false} error={false} retry={() => {}} /></MemoryRouter>);
    const section = screen.getByTestId('left-to-bill-projects');
    expect(within(section).getAllByRole('img')).toHaveLength(1);
    expect(within(section).getByRole('img')).toHaveAccessibleName(/^B: /);
    // The unknown row still names its amount in text a reader can reach.
    expect(within(section).getByText('A')).toBeVisible();
  });
});
