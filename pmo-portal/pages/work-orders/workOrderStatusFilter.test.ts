import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import { EMPTY_WORK_ORDER_LIST_VIEW, workOrderFilterDefs, workOrderFilterValues, workOrderViewOptions } from './workOrdersListView';

const t = ((_key: string, fallback?: string) => fallback ?? _key) as unknown as TFunction;
const ts: StatusTranslate = (_key, fallback) => fallback;

describe('work order status filter', () => {
  it('offers the existing views as one filter and restores a shortcut from the URL', () => {
    const views = workOrderViewOptions(t, ts, { costShown: true });
    const defs = workOrderFilterDefs(t, { projects: [], disciplines: [], showProject: true, statusOptions: views });
    expect(defs[0]).toMatchObject({ key: 'status', options: [{ value: 'all', label: 'All' }, ...views.slice(1)] });
    expect(workOrderFilterValues({ ...EMPTY_WORK_ORDER_LIST_VIEW, status: 'late' })).toEqual({ status: 'late' });
    expect(workOrderFilterValues({ ...EMPTY_WORK_ORDER_LIST_VIEW, status: 'over' })).toEqual({ status: 'over' });
  });
});

it('keeps shortcut results and billing visibility in their existing gates', async () => {
  const { applyWorkOrderListView, workOrderSummaryConfig } = await import('./workOrdersListView');
  const rows = [
    { id: 'late', status: 'Issued', late: 1, disciplineIds: [], cost: { plan: '100', direct: '50', currency: 'USD' }, billing: { complete: true, currency: 'USD', orderNet: 100, invoiced: 25 } },
    { id: 'over', status: 'Draft', late: 0, disciplineIds: [], cost: { plan: '100', direct: '150', currency: 'USD' }, billing: { complete: true, currency: 'USD', orderNet: 200, invoiced: 50 } },
  ] as unknown as import('@/src/lib/workOrderDashboard').DashboardRow[];
  let selected = '';
  const summary = workOrderSummaryConfig(rows, t, { canBilling: true, costShown: true, activeView: '', onView: (view) => { selected = view; } });
  expect(summary.figures).toHaveLength(3);
  for (const [index, value, id] of [[0, 'late', 'late'], [1, 'over', 'over']] as const) {
    summary.exceptions![index].onClick!();
    expect(selected).toBe(value);
    expect(workOrderFilterValues({ ...EMPTY_WORK_ORDER_LIST_VIEW, status: selected })).toEqual({ status: value });
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, status: selected }).map((row) => row.id)).toEqual([id]);
  }
  const restricted = workOrderSummaryConfig(rows, t, { canBilling: false, costShown: false, activeView: '', onView: () => {} });
  expect(restricted.figures).toHaveLength(0);
  expect(restricted.exceptions).toHaveLength(1);
  const mixed = [{ ...rows[0], billing: { ...rows[0].billing!, currency: 'EUR' } }, rows[1]];
  expect(workOrderSummaryConfig(mixed, t, { canBilling: true, costShown: true, activeView: '', onView: () => {} }).figures).toHaveLength(0);
});

it('renders the status chip for an exception shortcut', async () => {
  const React = await import('react');
  const { render, screen } = await import('@testing-library/react');
  const { ListFilterChips } = await import('../lists/ListFilterChips');
  const defs = workOrderFilterDefs(t, { projects: [], disciplines: [], showProject: true, statusOptions: workOrderViewOptions(t, ts, { costShown: true }) });
  render(React.createElement(ListFilterChips, { defs, values: { status: 'late' }, onChange: () => {}, testId: 'status-test' }));
  expect(screen.getByTestId('status-test').textContent).toContain('Status');
  expect(screen.getByTestId('status-test').textContent).toContain('Late');
});
