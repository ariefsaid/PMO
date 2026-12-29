import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ScopeSection } from './ScopeSection';
import type { ScopeProgress } from '@/src/lib/workOrderProgress';

/** #3191: the work order's scope lines show the rate that applies and the line value, to a person who sees prices. */
const line = (boqItemId: string, itemCode: string, allocated: number) => ({
  id: `l-${boqItemId}`, boqItemId, itemCode, description: `${itemCode} work`, unit: 'm', lumpSum: false, allocated, accepted: 0, percent: 0,
});
const progress: ScopeProgress = { overallPercent: 0, lines: [line('b1', 'L1', 100), line('b2', 'L2', 10), line('b3', 'L3', 4)] };
const base = { projectId: 'p1', workOrderId: 'w1', progress, isPending: false, isError: false, onRetry: vi.fn() };
/** What the gated read returns: both rates of each line, only to a person who sees prices. */
const rates = {
  b1: { areaRate: '8.5', contractRate: '5' }, b2: { areaRate: null, contractRate: '7' }, b3: { areaRate: null, contractRate: '0' },
};
const view = (prices?: React.ComponentProps<typeof ScopeSection>['prices']) =>
  render(<MemoryRouter><ScopeSection {...base} prices={prices} /></MemoryRouter>);
const row = (id: string) => within(screen.getByTestId(`scope-line-${id}`));

describe('AC-WSR-009 ScopeSection rate and value', () => {
  it('shows the area rate, else the contract rate, and the quantity times the rate', () => {
    view({ currency: 'USD', rates, pending: false, error: false });
    expect(row('b1').getByTestId('scope-rate-b1')).toHaveTextContent('8.5');
    expect(row('b1').getByText('Area rate')).toBeInTheDocument();
    expect(row('b1').getByTestId('scope-value-b1')).toHaveTextContent('$850');
    expect(row('b2').getByTestId('scope-rate-b2')).toHaveTextContent('7');
    expect(row('b2').getByText('Contract rate')).toBeInTheDocument();
    expect(row('b2').queryByText('Area rate')).toBeNull();
    expect(row('b1').queryByText('Contract rate')).toBeNull();
    expect(row('b2').getByTestId('scope-value-b2')).toHaveTextContent('$70');
  });
  it('says so and links to the line in the rate list when no rate applies', () => {
    view({ currency: 'USD', rates, pending: false, error: false });
    expect(row('b3').getByText('No rate')).toBeInTheDocument();
    expect(row('b3').getByRole('link', { name: 'Open in the rate list' })).toHaveAttribute('href', '/projects/p1/contract?open=b3&openType=billingBoq');
    expect(row('b3').getByTestId('scope-value-b3')).toHaveTextContent('—');
  });
  it('does not guess a rate while the area rates load, nor when they fail', () => {
    const { unmount } = view({ currency: 'USD', rates: undefined, pending: true, error: false });
    expect(screen.queryByTestId('scope-rate-b1')).toBeNull();
    expect(screen.getAllByText('…').length).toBeGreaterThan(0);
    unmount();
    view({ currency: 'USD', rates: undefined, pending: false, error: true });
    expect(screen.queryByTestId('scope-rate-b1')).toBeNull();
    expect(screen.getAllByText('Rate unavailable').length).toBe(3);
  });
  it('a line the read did not return has an unavailable rate, never "No rate"', () => {
    view({ currency: 'USD', rates: { b1: rates.b1 }, pending: false, error: false });
    expect(row('b2').getByText('Rate unavailable')).toBeInTheDocument();
    expect(row('b2').queryByText('No rate')).toBeNull();
  });
  it('puts the rate and the line value between the accepted quantity and the percent complete', () => {
    view({ currency: 'USD', rates, pending: false, error: false });
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Contract line', 'Accepted', 'Rate (USD)', 'Line value', 'Complete']);
  });
  it('a role without the price right sees the table as before: no rate, no value, no column', () => {
    view(null);
    expect(screen.queryByTestId('scope-rate-b1')).toBeNull();
    expect(screen.queryByTestId('scope-value-b1')).toBeNull();
    expect(screen.queryByText(/Rate/)).toBeNull();
    expect(screen.queryByText('No rate')).toBeNull();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Contract line', 'Accepted', 'Complete']);
    expect(screen.getByTestId('scope-pct-b1')).toBeInTheDocument();
  });
});
