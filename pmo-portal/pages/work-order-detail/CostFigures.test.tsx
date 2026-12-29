import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { rollupProject, type CostAmountLine, type PvaWorkOrder, type PlanLine } from '@/src/lib/workOrderPlanVsActual';
import { formatTableMoney, formatTileMoney } from '@/src/lib/format';
import { PlanVsActualSection } from './PlanVsActualSection';
import { CostFigures } from './CostFigures';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
const work: PvaWorkOrder = { id: 'w', woNumber: 'W1', title: 'Work', status: 'Issued', currency: 'IDR', revenue: '0.00', revenueComplete: true };
const line = (extra: Partial<CostAmountLine> = {}): CostAmountLine => ({ source: 'vendor_bill', recordId: '1', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: null, reference: 'Invoice', currency: 'IDR', amount: '100.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra });
const plan: PlanLine = { id: 'p', workOrderId: 'w', disciplineId: null, kind: 'direct_budget', value: '120.00', note: null };
function show(w = work, lines = [line()], plans = [plan]) {
  const workOrders = [w];
  const query = { data: { workOrders, plans, split: null, rollup: rollupProject({ workOrders, lines, plans, split: null, restricted: false }) }, isPending: false, isError: false, refetch: vi.fn() };
  return render(<MemoryRouter><PlanVsActualSection workOrderId="w" query={query} disciplines={[]} /></MemoryRouter>);
}
describe('cost figures states', () => {
  it('every tile keeps an icon, and a loading tile shows a skeleton with no number', () => {
    render(<MemoryRouter><CostFigures loading retry={vi.fn()} /></MemoryRouter>);
    const tiles = within(screen.getByTestId('wo-cost-figures')).getAllByTestId(/^wo-cost-figure-/);
    expect(tiles).toHaveLength(6);
    tiles.forEach((tile) => { expect(tile.querySelector('svg')).not.toBeNull(); expect(within(tile).getByTestId('kpi-skeleton')).toBeInTheDocument(); expect(tile.textContent).not.toMatch(/\d|—/); });
    expect(screen.queryByTestId('wo-cost-figures-recovery')).toBeNull();
  });
  it('a failed read keeps six tiles with Retry and no number', () => {
    const retry = vi.fn();
    render(<MemoryRouter><CostFigures failed retry={retry} /></MemoryRouter>);
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(6);
    expect(screen.getByTestId('wo-cost-figures').textContent).not.toMatch(/\d|—/);
  });
});
describe('cost figures and footer', () => {
  it('shows six figures with canonical values and explains a real zero', () => {
    show();
    const figures = screen.getByTestId('wo-cost-figures');
    expect(within(figures).getAllByTestId(/^wo-cost-figure-/)).toHaveLength(6);
    expect(screen.getByTestId('wo-cost-figure-plan')).toHaveTextContent(formatTableMoney('120.00', 'IDR')!.replace(/\s/g, ' '));
    expect(screen.getByTestId('wo-cost-figure-actual')).toHaveTextContent(formatTableMoney('100.00', 'IDR')!.replace(/\s/g, ' '));
    expect(screen.getByTestId('wo-cost-figure-difference')).toHaveTextContent(formatTableMoney('20.00', 'IDR')!.replace(/\s/g, ' '));
    expect(screen.getByTestId('wo-cost-figure-revenue')).toHaveTextContent(formatTableMoney('0.00', 'IDR')!.replace(/\s/g, ' '));
    expect(screen.getByTestId('wo-cost-figure-revenue')).toHaveTextContent('Billed revenue is zero');
  });
  it('shows a large figure short, with the full amount on hover (#3849)', () => {
    show(work, [line()], [{ ...plan, value: '97271964000.00' }]);
    const short = screen.getByTestId('wo-cost-figure-plan').querySelector('[title]')!;
    expect(short.textContent).toBe(formatTileMoney('97271964000.00', 'IDR'));
    expect(short).toHaveAttribute('title', formatTableMoney('97271964000.00', 'IDR')!);
  });
  it('names unknown figures once with a working review link, never zero', () => {
    show({ ...work, revenue: null, revenueComplete: false }, [line({ reason: 'unresolved-direct', amount: null })], []);
    expect(screen.getByTestId('wo-cost-figure-revenue')).toHaveTextContent('—');
    expect(screen.getByTestId('wo-cost-figure-revenue')).toHaveTextContent('Unknown');
    const recovery = screen.getByTestId('wo-cost-figures-recovery');
    expect(recovery).toHaveTextContent('Billed revenue');
    expect(recovery).toHaveTextContent('Direct margin');
    expect(within(recovery).getByRole('link')).toHaveAttribute('href', '#work-order-cost-ledger');
  });
  it('keeps commitments excluded, shared cost and foreign currency separate', () => {
    show(work, [line(), line({ source: 'purchase_order', recordId: 'po', reason: 'commitment', amount: '200.00' }), line({ recordId: 'foreign', currency: 'USD', amount: '25.00' })]);
    expect(screen.getByTestId('wo-cost-commitments')).toHaveTextContent('Not counted until the supplier bill is recorded');
    expect(screen.getByTestId('wo-page-pva-allocated')).toBeVisible();
    expect(screen.getByTestId('wo-page-pva-other-USD')).toHaveTextContent(formatTableMoney('25.00', 'USD')!.replace(/\s/g, ' '));
  });
  it('keeps six failed tiles and the section retry when the section read fails', () => {
    const refetch = vi.fn();
    render(<MemoryRouter><PlanVsActualSection workOrderId="w" query={{ isPending: false, isError: true, refetch }} disciplines={[]} /></MemoryRouter>);
    expect(screen.getAllByTestId(/^wo-cost-figure-/)).toHaveLength(6);
    const retry = screen.getAllByRole('button', { name: /retry/i });
    expect(retry).toHaveLength(7);
    retry[retry.length - 1].click();
    expect(refetch).toHaveBeenCalled();
  });
  it('names how many categories are over plan in the difference caption, once category plans are known', () => {
    const over = { plan: { direct_budget: '100.00' }, direct: '150.00', directMargin: { amount: null }, result: { amount: null } } as never;
    const { unmount } = render(<MemoryRouter><CostFigures work={work} figures={over} overCategories={3} retry={vi.fn()} /></MemoryRouter>);
    expect(screen.getByTestId('wo-cost-figure-difference')).toHaveTextContent('Over plan, 3 categories');
    unmount();
    render(<MemoryRouter><CostFigures work={work} figures={over} retry={vi.fn()} /></MemoryRouter>);
    expect(screen.getByTestId('wo-cost-figure-difference')).toHaveTextContent('Over the direct cost plan');
  });
});
