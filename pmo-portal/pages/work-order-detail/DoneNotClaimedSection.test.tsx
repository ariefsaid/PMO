import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { PlanCandidate } from '@/src/lib/billingPlan';

/** #3130: the work order's accepted work not yet claimed, line by line with its value, from the billing plan's one read. */
const h = vi.hoisted(() => ({ args: [] as unknown[], state: { data: undefined as unknown, fetchStatus: 'fetching' as string, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useBillingPlan', () => ({ useBillingPlanCandidates: (...args: unknown[]) => { h.args = args; return h.state; } }));

import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { DoneNotClaimedSection } from './DoneNotClaimedSection';

const cand = (over: Partial<PlanCandidate>): PlanCandidate => ({
  key: 'k', kind: 'line', projectId: 'p1', projectName: 'P', currency: 'IDR', workOrderId: 'w1', woNumber: 'WO-1', boqItemId: 'b1',
  itemCode: 'TR-01', description: 'Trench', unit: 'm', earningBasis: 'unit_rate', contractQuantity: 100, acceptedQuantity: 12,
  claimedQuantity: 5, unclaimedQuantity: 7, value: 700_000, acceptedOn: '2026-11-20', today: '2026-11-30', ...over,
});

const renderIt = () => render(<MemoryRouter><DoneNotClaimedSection projectId="p1" workOrderId="w1" /></MemoryRouter>);

beforeEach(() => { h.state = { data: undefined, fetchStatus: 'fetching', isPending: false, isError: false, refetch: vi.fn() }; });

describe('DoneNotClaimedSection', () => {
  it('shows a loading placeholder while the read runs, and none while it is held back until the opening screen is ready', () => {
    h.state.isPending = true;
    const { unmount } = renderIt();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    unmount();
    h.state.fetchStatus = 'idle';
    renderIt();
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
  });

  it('#3130 lists this work order\'s accepted lines not yet claimed, each with its quantity and value, and the total left to claim', () => {
    h.state.data = { truncated: false, rows: [
      cand({ key: 'a' }),
      cand({ key: 'b', boqItemId: 'b2', itemCode: 'PI-02', description: 'Pipe', unclaimedQuantity: 3, value: 300_000 }),
      cand({ key: 'c', workOrderId: 'w-other', description: 'Other order line', value: 999_000 }),
    ] };
    renderIt();
    const list = screen.getByRole('list', { name: 'Done, not yet claimed' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('TR-01 Trench');
    expect(items[0]).toHaveTextContent('7 m accepted, not claimed');
    expect(items[0]).toHaveTextContent(/IDR\s?700,000/);
    expect(screen.getByTestId('wo-done-not-claimed-total')).toHaveTextContent(/IDR\s?1,000,000/);
    expect(screen.queryByText('Other order line')).not.toBeInTheDocument();
  });

  it('#3130 reads only this work order, and a capped read never says "all claimed" but how many lines it covers', () => {
    h.state.data = { truncated: true, rows: [cand({ key: 'a' }), cand({ key: 'b', boqItemId: 'b2', value: 300_000 })] };
    renderIt();
    expect(h.args).toEqual(['p1', true, 'w1']);
    expect(screen.getByTestId('wo-done-not-claimed-capped')).toHaveTextContent('Showing the first 2 lines only; more accepted work is waiting to be claimed.');
    expect(screen.getByTestId('wo-done-not-claimed-total')).toHaveTextContent(/Left to claim on the lines shown/);
    expect(screen.queryByText('All accepted work on this work order is claimed.')).not.toBeInTheDocument();
  });

  it('#3130 a capped read with no line of this order still never says "all claimed"', () => {
    h.state.data = { truncated: true, rows: [] };
    renderIt();
    expect(screen.queryByText('All accepted work on this work order is claimed.')).not.toBeInTheDocument();
    expect(screen.getByTestId('wo-done-not-claimed-capped')).toBeInTheDocument();
  });

  it('#3130 says plainly when nothing accepted is waiting to be claimed', () => {
    h.state.data = { truncated: false, rows: [] };
    renderIt();
    expect(screen.getByText('All accepted work on this work order is claimed.')).toBeInTheDocument();
  });

  it('#3130 a failed read offers a retry, never an empty list', () => {
    h.state = { data: undefined, fetchStatus: 'fetching', isPending: false, isError: true, refetch: vi.fn() };
    renderIt();
    expect(screen.queryByText('All accepted work on this work order is claimed.')).not.toBeInTheDocument();
    screen.getByRole('button', { name: /retry/i }).click();
    expect(h.state.refetch).toHaveBeenCalled();
  });
});

it('waits for first data before starting its read', () => {
  const view = render(<MemoryRouter><AfterFirstDataContext.Provider value={false}><DoneNotClaimedSection projectId="p1" workOrderId="w1" /></AfterFirstDataContext.Provider></MemoryRouter>);
  expect(h.args).toEqual(['p1', false, 'w1']);
  view.rerender(<MemoryRouter><AfterFirstDataContext.Provider value={true}><DoneNotClaimedSection projectId="p1" workOrderId="w1" /></AfterFirstDataContext.Provider></MemoryRouter>);
  expect(h.args).toEqual(['p1', true, 'w1']);
});
