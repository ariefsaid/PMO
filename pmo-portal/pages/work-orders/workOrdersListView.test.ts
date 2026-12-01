/**
 * The SPK list's view configuration (#3278 slice 2).
 *
 * Behaviour, not looks: what a view pill, a chip or a summary figure does to the rows and to the
 * figures. One component serves the module list and a project's SPK tab, so both are covered through
 * the same functions.
 */
import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import {
  EMPTY_WORK_ORDER_LIST_VIEW, LATE_VIEW, OVER_VIEW, WORK_ORDER_SORT_KEYS, WORK_ORDER_STATUSES,
  applyWorkOrderListView, compareWorkOrders, hasWorkOrderSummary, isOverBudget, workOrderDisciplines,
  workOrderFilterChips, workOrderImportProject, workOrderProjects, workOrderSortValue,
  workOrderSummaryFigures, workOrderViewPills,
} from './workOrdersListView';

const t = ((_key: string, defaultValue?: string) => defaultValue ?? _key) as unknown as TFunction;
const tStatus: StatusTranslate = (_key, defaultValue) => defaultValue;

const row = (overrides: Partial<DashboardRow> & { id: string }): DashboardRow => ({
  wo_number: `WO-${overrides.id}`,
  title: `Work ${overrides.id}`,
  status: 'Issued',
  project_id: 'p1',
  project_name: 'Tower A',
  end_date: '2026-12-10',
  disciplineIds: [],
  progress: 50,
  billing: { currency: 'IDR', invoiced: 100, orderNet: 400, complete: true },
  cost: { currency: 'IDR', direct: '100', plan: '200' },
  openSteps: 0,
  late: 0,
  ...overrides,
} as DashboardRow);

const rows = [
  row({ id: '1', wo_number: 'WO-001', title: 'Slab pour', status: 'Issued', project_id: 'p1', project_name: 'Tower A', disciplineIds: ['d1'], late: 2, cost: { currency: 'IDR', direct: '300', plan: '200' } }),
  row({ id: '2', wo_number: 'WO-002', title: 'Fit out', status: 'Draft', project_id: 'p2', project_name: 'Tower B', disciplineIds: ['d2'], late: 0, cost: { currency: 'IDR', direct: '100', plan: '200' } }),
  row({ id: '3', wo_number: null, title: 'Snag list', status: 'Closed', project_id: 'p1', project_name: 'Tower A', disciplineIds: [], late: 0, cost: null, billing: null, progress: null }),
];

describe('applyWorkOrderListView — the view pills, the chips and the search', () => {
  it('keeps every row while nothing is chosen', () => {
    expect(applyWorkOrderListView(rows, EMPTY_WORK_ORDER_LIST_VIEW).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('keeps the status a pill names', () => {
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, status: 'Draft' }).map((r) => r.id)).toEqual(['2']);
  });

  it('"Late" keeps the work orders with a late step, whatever their status', () => {
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, status: LATE_VIEW }).map((r) => r.id)).toEqual(['1']);
  });

  it('"Over budget" keeps the work orders whose direct cost is above plan', () => {
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, status: OVER_VIEW }).map((r) => r.id)).toEqual(['1']);
  });

  it('narrows by project and by discipline', () => {
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, project: 'p2' }).map((r) => r.id)).toEqual(['2']);
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, discipline: 'd1' }).map((r) => r.id)).toEqual(['1']);
  });

  it('searches number, title and project in any case', () => {
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, q: ' WO-002 ' }).map((r) => r.id)).toEqual(['2']);
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, q: 'snag' }).map((r) => r.id)).toEqual(['3']);
    expect(applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, q: 'tower a' }).map((r) => r.id)).toEqual(['1', '3']);
  });

  it('states over budget only where a plan and a cost can be read', () => {
    expect(isOverBudget(rows[0])).toBe(true);
    expect(isOverBudget(rows[1])).toBe(false);
    expect(isOverBudget(rows[2])).toBe(false);
  });
});

describe('the chips and the pills', () => {
  it('names the projects in view, sorted, and only the disciplines in use', () => {
    expect(workOrderProjects(rows)).toEqual([['p1', 'Tower A'], ['p2', 'Tower B']]);
    expect(workOrderDisciplines(rows, [
      { id: 'd1', name: 'Civil' }, { id: 'd2', name: 'Fit out' }, { id: 'd3', name: 'Unused' },
    ])).toEqual([{ id: 'd1', name: 'Civil' }, { id: 'd2', name: 'Fit out' }]);
  });

  it('leads with Late, then Over budget only where cost is readable, then the four statuses', () => {
    expect(workOrderViewPills(t, tStatus, { costShown: true }).map((pill) => pill.value))
      .toEqual([LATE_VIEW, OVER_VIEW, ...WORK_ORDER_STATUSES]);
    expect(workOrderViewPills(t, tStatus, { costShown: false }).map((pill) => pill.value))
      .toEqual([LATE_VIEW, ...WORK_ORDER_STATUSES]);
  });

  it('offers Project on the module list only, and only where more than one is in view', () => {
    const chips = workOrderFilterChips(t, {
      projects: workOrderProjects(rows),
      disciplines: [{ id: 'd1', name: 'Civil' }],
      showProject: true,
    });
    expect(chips.map((chip) => chip.key)).toEqual(['project', 'discipline']);
    expect(workOrderFilterChips(t, { projects: [['p1', 'Tower A']], disciplines: [], showProject: true })).toEqual([]);
    expect(workOrderFilterChips(t, { projects: workOrderProjects(rows), disciplines: [], showProject: false }).map((chip) => chip.key))
      .toEqual([]);
  });
});

describe('the summary strip', () => {
  it('reads the money once, in one currency, and counts the two exceptions that filter', () => {
    const figures = workOrderSummaryFigures(rows, t, { canBilling: true, costShown: true });
    expect(figures.map((figure) => figure.key)).toEqual(['orderValue', 'billed', 'toBill', 'late', 'over']);
    const money = figures.filter((figure) => figure.kind === 'money');
    expect(money.map((figure) => (figure.kind === 'money' ? figure.amount : null))).toEqual([800, 200, 600]);
    expect(figures.find((figure) => figure.key === 'late')).toMatchObject({ kind: 'count', count: 1, filter: LATE_VIEW });
    expect(figures.find((figure) => figure.key === 'over')).toMatchObject({ kind: 'count', count: 1, filter: OVER_VIEW });
  });

  it('hides the money when a billing figure is incomplete, and the over count when cost is unreadable', () => {
    const incomplete = [row({ id: '9', billing: { currency: 'IDR', invoiced: 0, orderNet: 0, complete: false } })];
    expect(workOrderSummaryFigures(incomplete, t, { canBilling: true, costShown: true }).some((figure) => figure.kind === 'money')).toBe(false);
    expect(workOrderSummaryFigures(rows, t, { canBilling: false, costShown: false }).map((figure) => figure.key)).toEqual(['late']);
  });

  it('is left out when it carries no money and no exception', () => {
    const quiet = [row({ id: '5', billing: null, late: 0, cost: { currency: 'IDR', direct: '100', plan: '200' } })];
    expect(hasWorkOrderSummary(workOrderSummaryFigures(quiet, t, { canBilling: true, costShown: true }))).toBe(false);
  });
});

describe('import needs one project', () => {
  it('takes the project tab’s own project, else the Project chip, else nothing', () => {
    expect(workOrderImportProject('p9', EMPTY_WORK_ORDER_LIST_VIEW)).toBe('p9');
    expect(workOrderImportProject(undefined, { ...EMPTY_WORK_ORDER_LIST_VIEW, project: 'p2' })).toBe('p2');
    expect(workOrderImportProject(undefined, EMPTY_WORK_ORDER_LIST_VIEW)).toBeNull();
  });
});

describe('sorting a column', () => {
  it('sorts every column, with an unread value last in both directions', () => {
    // An unnumbered work order leads with its title, so it sorts among the numbers by that title.
    expect([...rows].sort(compareWorkOrders('number')).map((r) => r.id)).toEqual(['3', '1', '2']);
    expect([...rows].sort(compareWorkOrders('number', 'desc')).map((r) => r.id)).toEqual(['2', '1', '3']);
    expect([...rows].sort(compareWorkOrders('progress')).map((r) => r.id)).toEqual(['1', '2', '3']);
    expect([...rows].sort(compareWorkOrders('progress', 'desc')).map((r) => r.id)).toEqual(['1', '2', '3']);
    expect([...rows].sort(compareWorkOrders('end', 'desc')).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('sorts the two exception columns by their own figure', () => {
    expect(workOrderSortValue(rows[0], 'missing')).toBe(2);
    expect([...rows].sort(compareWorkOrders('missing', 'desc')).map((r) => r.id)[0]).toBe('1');
    // Budget / overrun reads the same figure the column exports: the amount over plan, else the plan.
    expect([...rows].sort(compareWorkOrders('costBasis', 'desc')).map((r) => r.id)).toEqual(['2', '1', '3']);
  });

  it('covers every column the table shows', () => {
    expect(WORK_ORDER_SORT_KEYS).toEqual(['number', 'project', 'status', 'progress', 'cost', 'costBasis', 'value', 'billed', 'missing', 'end']);
  });
});
