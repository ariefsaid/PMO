import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { PlanFiguresProvider } from './PlanFiguresProvider';
import { PlanFiguresStrip } from './PlanFiguresStrip';
import { RevenuePlanSection } from './RevenuePlanSection';
import { DailyTargetView } from './DailyTargetView';
import { PerformanceFigures } from './PerformanceIndices';
import type { Performance } from '@/src/lib/workOrderPerformance';

const state = vi.hoisted(() => ({ planTotal: '456.00', revenueError: false as boolean | 'restricted', revenuePending: false, revenuePlan: true, dailyHasTarget: true, retry: vi.fn() }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/hooks/useWorkOrderRevenuePlan', () => ({ useWorkOrderRevenuePlan: () => ({ data: state.revenueError ? undefined : { currency: 'USD', asOf: '2026-12-03', hasPlan: state.revenuePlan, planToDate: '123.00', actualToDate: '0.00', gap: '-123.00', planTotal: state.planTotal, pendingReports: 0, series: [] }, isPending: state.revenuePending, isError: Boolean(state.revenueError), error: state.revenueError === 'restricted' ? { code: '42501' } : null, refetch: state.retry }) }));
vi.mock('@/src/hooks/useWorkOrderDailyTarget', () => ({ useWorkOrderDailyTarget: () => ({ data: { currency: 'USD', month: '2026-12-01', asOf: '2026-12-03', hasTarget: state.dailyHasTarget, mtdTarget: '31.00', monthTarget: '90.00', mtdActual: '0.00', mtdGap: '-31.00', projection: null, projectedGap: null, days: [] }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-03' }));
const performance: Performance = { ev: '1.00', pv: '75.00', ac: '1.00', cpi: { state: 'value', value: '1.00', reading: 'within' }, spi: { state: 'value', value: '0.01', reading: 'below' }, costVariance: '0.00', scheduleVariance: '-74.00' };
function App({ revenue = true, scheduled = true, pv = performance.pv }: { revenue?: boolean; scheduled?: boolean; pv?: string | null }) {
  return <MemoryRouter><PlanFiguresProvider><PlanFiguresStrip />
    {revenue && <RevenuePlanSection workOrderId="w" woLabel="WO" frozen={false} />}
    {scheduled && <PerformanceFigures performance={{ ...performance, pv }} currency="USD" bands={{ low: '0.90', high: '1.10' }} idPrefix="wo-page-performance" workOrderLabels />}
    <DailyTargetView workOrderId="w" monthOnly />
  </PlanFiguresProvider></MemoryRouter>;
}
describe('shared plan and target strip', () => {
  it('is one card headed "Plan and targets" with the date its figures stand at', async () => {
    state.revenueError = false;
    render(<App />);
    const strip = await screen.findByTestId('wo-plan-figures');
    expect(within(strip).getByRole('heading', { name: 'Plan and targets' })).toBeInTheDocument();
    expect(strip).toHaveTextContent('As of 3 Dec 2026');
  });
  it('combines the five independently read values in approved order and keeps one visible copy', async () => {
    state.revenueError = false;
    render(<App />);
    const strip = await screen.findByTestId('wo-plan-figures');
    const figures = within(strip).getAllByTestId(/^wo-plan-figure-/);
    expect(figures).toHaveLength(5);
    expect(figures.map((x) => x.getAttribute('data-testid'))).toEqual(['wo-plan-figure-revenueToDate', 'wo-plan-figure-revenueTotal', 'wo-plan-figure-scheduled', 'wo-plan-figure-targetToDate', 'wo-plan-figure-targetMonth']);
    expect(figures.map((x) => x.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('123'), expect.stringContaining('456'), expect.stringContaining('75'), expect.stringContaining('31'), expect.stringContaining('90')]));
    expect(figures[0]).toHaveTextContent('Schedule as of');
    expect(figures[1]).toHaveTextContent('Entire schedule to completion');
    expect(figures[2]).toHaveTextContent('Straight line from start to finish');
    expect(figures[3]).toHaveTextContent('This month, daily targets summed');
    expect(figures[4]).toHaveTextContent('Daily targets in');
    expect(screen.getByTestId('wo-revenue-plan-plan')).not.toBeVisible();
    expect(screen.getByTestId('wo-daily-mtd-target')).not.toBeVisible();
    expect(screen.getByTestId('wo-page-performance-pv')).not.toBeVisible();
  });
  it('shows a large figure short, with the full amount on hover (#3849)', async () => {
    state.revenueError = false;
    state.planTotal = '97271964000.00';
    render(<App />);
    const figure = within(await screen.findByTestId('wo-plan-figures')).getByTestId('wo-plan-figure-revenueTotal');
    expect(within(figure).getByText('$97.3B')).toHaveAttribute('title', '$97,271,964,000');
    state.planTotal = '456.00';
  });
  it('shows a large scheduled value short, with the full amount on hover', async () => {
    state.revenueError = false;
    render(<App pv="97271964000.00" />);
    const figure = within(await screen.findByTestId('wo-plan-figures')).getByTestId('wo-plan-figure-scheduled');
    expect(within(figure).getByText('$97.3B')).toHaveAttribute('title', '$97,271,964,000');
  });
  it('keeps loading and unknown amounts distinct and preserves the basis', async () => {
    state.revenueError = false;
    state.revenuePending = true;
    const { rerender } = render(<App />);
    const strip = await screen.findByTestId('wo-plan-figures');
    expect(within(strip.getElementsByTagName('section')[0] ?? strip).getAllByTestId('kpi-skeleton').length).toBeGreaterThanOrEqual(2);
    state.revenuePending = false;
    state.revenuePlan = false;
    state.dailyHasTarget = false;
    rerender(<App />);
    const revenue = within(strip).getByTestId('wo-plan-figure-revenueTotal');
    expect(revenue).toHaveTextContent('—');
    expect(revenue).toHaveTextContent('Unknown');
    // Tile state 10: a dash and the one word, with no second reason line.
    expect(revenue).not.toHaveTextContent('Entire schedule to completion');
    expect(within(strip).getByTestId('wo-plan-figure-targetMonth')).toHaveTextContent('Unknown');
    state.revenuePlan = true;
    state.dailyHasTarget = true;
  });
  it('removes previously visible figures when the revenue read becomes restricted', async () => {
    state.revenueError = false;
    const { rerender } = render(<App />);
    expect(within(await screen.findByTestId('wo-plan-figures')).getAllByTestId(/^wo-plan-figure-/)).toHaveLength(5);
    state.revenueError = 'restricted';
    rerender(<App />);
    const strip = screen.getByTestId('wo-plan-figures');
    expect(within(strip).queryByTestId('wo-plan-figure-revenueToDate')).toBeNull();
    expect(within(strip).queryByTestId('wo-plan-figure-revenueTotal')).toBeNull();
    expect(within(strip).getAllByTestId(/^wo-plan-figure-/)).toHaveLength(3);
    expect(screen.getByRole('status')).toHaveTextContent('restricted');
    rerender(<App scheduled={false} />);
    expect(within(strip).queryByTestId('wo-plan-figure-scheduled')).toBeNull();
    expect(within(strip).getAllByTestId(/^wo-plan-figure-/)).toHaveLength(2);
  });
  it('keeps the other allowed figures when one read fails and another surface is hidden', async () => {
    state.revenueError = true;
    render(<App scheduled={false} />);
    const strip = await screen.findByTestId('wo-plan-figures');
    expect(within(strip).getAllByRole('alert')).toHaveLength(2);
    expect(within(strip).queryByTestId('wo-plan-figure-scheduled')).toBeNull();
    expect(within(strip).getByTestId('wo-plan-figure-targetMonth')).toHaveTextContent('90');
    within(strip).getAllByRole('button', { name: /retry/i })[0].click();
    expect(state.retry).toHaveBeenCalled();
  });
});
