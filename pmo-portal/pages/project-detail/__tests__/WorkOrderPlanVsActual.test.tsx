import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { formatDay } from '@/src/lib/format';
import { rollupProject, type CostAmountLine, type PvaWorkOrder, type PlanLine, type SplitPercent } from '@/src/lib/workOrderPlanVsActual';

/**
 * #2519 — the plan-vs-actual card renders what `rollupProject` derived, in words: overspend as "Over plan by X"
 * (AC-WPVA-014), a stale split as such (AC-WPVA-007), a restricted read as restricted (AC-WPVA-009), equipment
 * days apart from hours (AC-WPVA-013), and a role without the permission sees nothing.
 */
vi.unmock('@/pages/project-detail/WorkOrderPlanVsActual'); // test/setup.ts stubs it for the contract-area suites
const h = vi.hoisted(() => ({ query: {} as Record<string, unknown>, role: 'Finance' as string }));
vi.mock('@/src/hooks/useWorkOrderPlanVsActual', () => ({
  useProjectPlanVsActual: () => h.query,
  useSaveWorkOrderPlan: () => ({ mutateAsync: vi.fn() }),
  useSetSharedSplit: () => ({ mutateAsync: vi.fn() }),
  useClearSharedSplit: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({
  useCostDisciplines: () => ({ data: [{ id: 'civ', code: 'CIV', name: 'Civil' }] }),
}));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role as never }) };
});

import { MemoryRouter } from 'react-router';
import WorkOrderPlanVsActual from '../WorkOrderPlanVsActual';

const wo = (id: string, n: string, extra: Partial<PvaWorkOrder> = {}): PvaWorkOrder =>
  ({ id, woNumber: n, title: `Title ${n}`, status: 'Issued', currency: 'IDR', revenue: '1000.00', revenueComplete: true, ...extra });
let seq = 0;
const line = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'vendor_bill', recordId: `r${++seq}`, projectId: 'p1', workOrderId: null, disciplineId: null, occurredOn: null,
  reference: null, currency: 'IDR', amount: '0.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra,
});

function setData(input: { workOrders: PvaWorkOrder[]; lines: CostAmountLine[]; plans?: PlanLine[]; split?: SplitPercent[] | null; restricted?: boolean; projectRevenue?: Array<{ currency: string; work_revenue: string | null; missing_work: number }> }) {
  const plans = input.plans ?? [];
  const split = input.split ?? null;
  h.query = {
    isPending: false, isError: false, refetch: vi.fn(),
    data: { workOrders: input.workOrders, plans, split, rollup: rollupProject({ workOrders: input.workOrders, lines: input.lines, plans, split, restricted: input.restricted ?? false, projectRevenue: input.projectRevenue }) },
  };
}

beforeEach(() => { h.role = 'Finance'; });

describe('WorkOrderPlanVsActual', () => {
  it('states the total once when all cost is unassigned', () => {
    setData({ workOrders: [wo('A', 'WO-1', { revenue: null })], lines: [line({ amount: '7200000.00', reason: 'unassigned' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const row = screen.getByTestId('wo-pva-not-assigned-IDR');
    expect(row).toHaveTextContent('Not assigned');
    expect(row).toHaveTextContent('Total cost, direct and shared');
    expect(row).toHaveTextContent(/7[,.]200[,.]000/);
    expect(screen.queryByTestId('wo-pva-total-cost-IDR')).toBeNull();
  });
  it('AC-WPVA-014 states overspend in words, with direct, shared and both margins', () => {
    setData({
      workOrders: [wo('A', 'WO-1'), wo('B', 'WO-2', { revenue: '500.00' })],
      lines: [line({ workOrderId: 'A', amount: '600.00' }), line({ workOrderId: 'B', amount: '400.00' }), line({ amount: '100.00' })],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '550.00', note: null }],
    });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const a = screen.getByTestId('wo-pva-row-A');
    expect(within(a).getByTestId('wo-pva-direct').textContent).toMatch(/600/);
    const over = within(a).getByTestId('wo-pva-difference');
    expect(over.textContent).toMatch(/Over plan by .*50/);
    expect(over.className).toContain('text-destructive');
    expect(within(a).getByTestId('wo-pva-allocated').textContent).toMatch(/60/);
    expect(within(screen.getByTestId('wo-pva-margin-row-A')).getByTestId('wo-pva-result').textContent).toMatch(/340/);
    expect(screen.getByTestId('wo-pva-total-cost-IDR').textContent).toMatch(/1[.,]100/);
    expect(screen.getAllByTestId('wo-pva-basis-note')[0].textContent).toMatch(/share of direct cost/);
  });

  it('puts labour before the start date on one line under the total, and no total changes', () => {
    const hours = (workOrderId: string | null, amount: string | null, quantity: number, beforeStart = false) => line({ source: 'timesheet_entry', workOrderId, amount, quantity, quantityUnit: 'hours', personId: 'u1',
      currency: amount === null ? null : 'IDR', reason: amount === null ? 'no-rate' : 'counted', ...(beforeStart ? { beforeStart } : {}) });
    const show = (lines: CostAmountLine[]) => {
      setData({ workOrders: [wo('A', 'WO-1'), wo('B', 'WO-2')], lines });
      h.query = { ...h.query, data: { ...(h.query.data as object), costLines: lines, labour: { from: '2026-10-01', amount: '400.00', hours: '8', unpriced_hours: '0', unknown: false } } };
      return render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    };
    const cost = [line({ workOrderId: 'A', amount: '600.00' }), hours('B', '400.00', 8)];
    const first = show(cost);
    const totals = () => [screen.getByTestId('wo-pva-total-IDR').textContent, screen.getByTestId('wo-pva-total-cost-IDR').textContent];
    const before = totals();
    expect(screen.queryByTestId('wo-pva-earlier-labour')).toBeNull();
    first.unmount();
    const second = show([...cost, hours('A', '300.00', 250, true), hours(null, '20.00', 60, true)]);
    expect(totals()).toEqual(before);
    const row = screen.getByTestId('wo-pva-earlier-labour-title').closest('tr') as HTMLElement;
    const cells = [...row.querySelectorAll('td')].map((td) => td.textContent);
    expect(cells[0]).toBe(`Labour before ${formatDay('2026-10-01')}`);
    expect(cells[2]).toMatch(/320/);
    expect(cells[4]).toBe('—');
    expect(screen.getByTestId('wo-pva-earlier-labour').textContent).toBe('310 hours. Not counted in project cost.');
    second.unmount();
    show([...cost, hours('A', '300.00', 270, true), hours(null, null, 40, true)]);
    expect(screen.getByTestId('wo-pva-earlier-labour-amount').textContent).toBe('Unknown');
    expect(screen.getByTestId('wo-pva-earlier-labour').textContent).toBe('310 hours, 40 hours without a rate. Not counted in project cost.');
  });

  it('AC-WPVA-007 says a saved split is stale and that the default is used', () => {
    setData({
      workOrders: [wo('A', 'WO-1'), wo('B', 'WO-2'), wo('C', 'WO-3')],
      lines: [line({ workOrderId: 'A', amount: '10.00' }), line({ amount: '5.00' })],
      split: [{ workOrderId: 'A', percent: '50' }, { workOrderId: 'B', percent: '50' }],
    });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getAllByTestId('wo-pva-basis-note').map((n) => n.textContent).join(' ')).toMatch(/stale.*default is used/);
  });

  it('shows order value as the ceiling beside billed revenue', () => {
    setData({ workOrders: [wo('A', 'WO-1', { orderValue: '1500.00' })], lines: [] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const row = screen.getByTestId('wo-pva-margin-row-A');
    expect(within(row).getByTestId('wo-pva-order-value').textContent).toMatch(/1[.,]500/);
    expect(within(row).getByTestId('wo-pva-revenue').textContent).toMatch(/1[.,]000/);
    expect(within(screen.getByTestId('wo-pva-billed')).getByText('Order value (ceiling)')).toBeTruthy();
  });

  it('when nothing is planned or spent, says so once and offers Plan instead of rows of zeros', () => {
    setData({ workOrders: [wo('A', 'WO-1', { orderValue: '350000000.00', revenue: null })], lines: [] });
    h.role = 'Project Manager';
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getByTestId('wo-pva-nothing-yet').textContent).toMatch(/Nothing planned or spent yet/);
    expect(within(screen.getByTestId('wo-pva-row-A')).getByTestId('wo-pva-order-value').textContent).toMatch(/350[.,]000[.,]000/);
    expect(within(screen.getByTestId('wo-pva-row-A')).getByRole('button', { name: 'Plan' })).toBeTruthy();
    expect(screen.queryByTestId('wo-pva-billed')).toBeNull();
    expect(screen.queryByTestId('wo-pva-project-hours')).toBeNull();
  });

  it('a work order with cost but no plan is not "nothing yet": its cost row shows', () => {
    setData({ workOrders: [wo('A', 'WO-1', { revenue: null })], lines: [line({ workOrderId: 'A', amount: '450.00' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.queryByTestId('wo-pva-nothing-yet')).toBeNull();
    expect(within(screen.getByTestId('wo-pva-row-A')).getByTestId('wo-pva-direct').textContent).toMatch(/450/);
    expect(within(screen.getByTestId('wo-pva-row-A')).getByTestId('wo-pva-plan-direct').textContent).toBe('No plan');
  });

  it('shows project hours and distinct crew alongside their plans', () => {
    setData({ workOrders: [wo('A', 'WO-1')],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'crew_hours', value: '20.00', note: null }],
      lines: [line({ workOrderId: 'A', source: 'timesheet_entry', reason: 'no-rate', amount: null, quantity: 7, quantityUnit: 'hours', personId: 'u1' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const summary = screen.getByTestId('wo-pva-project-hours');
    expect(summary.textContent).toMatch(/7/);
    expect(summary.textContent).toMatch(/20/);
    expect(summary.textContent).toMatch(/1/);
  });

  it('AC-WPVA-017 crew hours count approved weeks only and say how many hours are not yet approved', () => {
    setData({ workOrders: [wo('A', 'WO-1')],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'crew_hours', value: '5.00', note: null }],
      lines: [
        line({ workOrderId: 'A', source: 'timesheet_entry', reason: 'no-rate', amount: null, quantity: 4, quantityUnit: 'hours', personId: 'u1' }),
        line({ workOrderId: 'A', source: 'timesheet_entry', reason: 'not-posted', amount: null, quantity: 6, quantityUnit: 'hours', personId: 'u2' }),
      ] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const summary = screen.getByTestId('wo-pva-project-hours');
    expect(within(summary).getByTestId('wo-pva-hours-crew').textContent).toBe('4');
    expect(within(summary).getByTestId('wo-pva-hours-plan-crew').textContent).toBe('5');
    expect(summary.textContent).toMatch(/6 h on timesheets not yet approved are not counted/);
    fireEvent.click(within(screen.getByTestId('wo-pva-row-A')).getByRole('link', { name: /WO-1/ }));
    expect(screen.queryByText(/Over plan by/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/6 h on timesheets not yet approved are not counted/).length).toBe(2);
  });

  it('states project direct-cost overspend in words', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [line({ workOrderId: 'A', amount: '60.00' })],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '50.00', note: null }] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(within(screen.getByTestId('wo-pva-total-IDR')).getByText(/Over plan by/).textContent).toMatch(/10/);
  });

  it('shows project and contract revenue and margins in the total row', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [line({ workOrderId: 'A', amount: '60.00' }), line({ amount: '40.00', reason: 'unassigned' }),
      line({ source: 'other_revenue', reason: 'other-revenue', amount: '30.00' })],
      plans: [{ id: 'a', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '150.00', note: null },
        { id: 'b', workOrderId: 'A', disciplineId: null, kind: 'indirect_budget', value: '25.00', note: null }],
      projectRevenue: [{ currency: 'IDR', work_revenue: '200.00', missing_work: 0 }] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const total = screen.getByTestId('wo-pva-total-IDR');
    expect(total.textContent).toMatch(/150/);
    expect(total.textContent).toMatch(/25/);
    const billed = screen.getByTestId('wo-pva-margin-total-IDR');
    expect(billed.textContent).toMatch(/200/);
    expect(within(billed).getByTestId('wo-pva-total-direct-margin').textContent).toMatch(/140/);
    expect(screen.getByTestId('wo-pva-total-cost-IDR').textContent).toMatch(/100/);
    expect(screen.getByText('Other revenue').closest('tr')?.textContent).toMatch(/30/);
  });

  it('states other revenue even when its billed amount is zero', () => {
    setData({ workOrders: [wo('A', 'WO-1')], projectRevenue: [{ currency: 'IDR', work_revenue: '0.00', missing_work: 0 }],
      lines: [line({ source: 'other_revenue', reason: 'other-revenue', amount: '0.00' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getByText('Other revenue').closest('tr')?.textContent).toMatch(/0/);
  });

  it('shows planned and actual cost by discipline', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [line({ workOrderId: 'A', disciplineId: 'civ', amount: '60.00' })],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: 'civ', kind: 'direct_budget', value: '100.00', note: null },
        { id: 'q', workOrderId: 'A', disciplineId: 'civ', kind: 'indirect_budget', value: '20.00', note: null }] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const table = screen.getByTestId('wo-pva-disciplines');
    expect(within(table).getByText('Direct cost')).toBeTruthy();
    expect(within(table).getByText('Shared cost')).toBeTruthy();
    expect(table.textContent).toMatch(/100/);
    expect(table.textContent).toMatch(/20/);
    expect(table.textContent).toMatch(/60/);
  });

  it('states discipline overspend in words', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [line({ workOrderId: 'A', disciplineId: 'civ', amount: '60.00' })],
      plans: [{ id: 'p', workOrderId: 'A', disciplineId: 'civ', kind: 'direct_budget', value: '50.00', note: null }] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(within(screen.getByTestId('wo-pva-disciplines')).getByText(/Over plan by/).textContent).toMatch(/10/);
  });

  it('shows unassigned project cost even when no work orders exist', () => {
    setData({ workOrders: [], lines: [line({ amount: '25.00', reason: 'unassigned' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getByText('No work orders on this project yet.')).toBeTruthy();
    expect(screen.getByTestId('wo-pva-not-assigned-IDR').textContent).toMatch(/25/);
    expect(screen.getByTestId('wo-pva-not-assigned-IDR').textContent).toMatch(/Total cost, direct and shared/);
  });

  it('names each currency when allocation bases differ', () => {
    setData({ workOrders: [wo('A', 'WO-1'), wo('B', 'WO-2', { currency: 'USD' })],
      lines: [line({ workOrderId: 'A', amount: '100.00' }), line({ currency: 'USD', amount: '10.00' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    const notes = screen.getAllByTestId('wo-pva-basis-note').map((node) => node.textContent).join(' ');
    expect(notes).toMatch(/IDR.*share of direct cost/);
    expect(notes).toMatch(/USD.*remains unassigned/);
  });

  it('AC-WPVA-009 a restricted read shows restricted, never a zero', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [], restricted: true });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getByRole('status').textContent).toMatch(/restricted for your role/);
    expect(screen.queryByTestId('wo-pva-row-A')).toBeNull();
  });

  it('AC-WPVA-010 a cost in another currency makes margin "not comparable"', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [line({ workOrderId: 'A', amount: '10.00' }), line({ workOrderId: 'A', amount: '1.00', currency: 'USD' })] });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(within(screen.getByTestId('wo-pva-margin-row-A')).getByTestId('wo-pva-direct-margin').textContent).toMatch(/Not comparable/);
  });

  it('AC-WPVA-013 the basis shows equipment hours and keeps days apart; every line says how it counts', () => {
    setData({
      workOrders: [wo('A', 'WO-1')],
      lines: [
        line({ workOrderId: 'A', source: 'equipment_usage', amount: null, reason: 'no-rate', quantity: 6, quantityUnit: 'hours' }),
        line({ workOrderId: 'A', source: 'equipment_usage', amount: null, reason: 'no-rate', quantity: 1, quantityUnit: 'days' }),
        line({ workOrderId: 'A', source: 'purchase_order', amount: null, reason: 'commitment', reference: 'PO-1' }),
        line({ workOrderId: 'A', source: 'expense_claim', amount: null, reason: 'counted-with-purchase', reference: 'EC-1' }),
      ],
    });
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    fireEvent.click(within(screen.getByTestId('wo-pva-row-A')).getByRole('link', { name: /WO-1/ }));
    const basis = screen.getByTestId('wo-pva-drawer-A');
    expect(within(basis).getByText('Equipment hours').closest('tr')?.textContent).toMatch(/Equipment hours.*6/);
    expect(within(basis).getByText('Equipment days (kept apart)').nextSibling?.textContent).toBe('1');
    expect(within(basis).getByText('Equipment days (kept apart)').closest('dl')).toBeTruthy();
    expect(within(basis).getByText(/Commitment, not summed/)).toBeTruthy();
    expect(within(basis).getByText('Counted with its purchase')).toBeTruthy();
    expect(within(basis).queryByText('Not part of project actuals')).toBeNull();
  });

  it('AC-WPVA-015 the split action is offered to Finance, not to a Project Manager; an Engineer sees no card', () => {
    setData({ workOrders: [wo('A', 'WO-1')], lines: [] });
    const { unmount } = render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.getByRole('button', { name: 'Shared-cost split' })).toBeTruthy();
    unmount();
    h.role = 'Project Manager';
    const pm = render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.queryByRole('button', { name: 'Shared-cost split' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Plan' })).toBeTruthy();
    pm.unmount();
    h.role = 'Engineer';
    render(<WorkOrderPlanVsActual projectId="p1" />, { wrapper: MemoryRouter });
    expect(screen.queryByTestId('wo-plan-vs-actual')).toBeNull();
  });
});
