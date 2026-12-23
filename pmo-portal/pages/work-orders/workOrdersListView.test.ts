/**
 * The SPK list's block configuration (#3278 slice 2).
 *
 * Behaviour, not looks: what a view pill, a chip or a summary figure does to the rows and to the
 * figures. One component serves the module list and a project's SPK tab, so both are covered through
 * the same functions.
 */
import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import {
  ALL_VIEW, DEFAULT_WORK_ORDER_PAGE_SIZE, EMPTY_WORK_ORDER_LIST_VIEW, LATE_VIEW, OVER_VIEW, WORK_ORDER_PAGE_SIZES,
  WORK_ORDER_STATUSES, applyWorkOrderListView, isOverBudget, parseWorkOrderPageSize, workOrderDisciplines,
  workOrderFilterDefs, workOrderFilterValues, workOrderGroupOptions, workOrderImportProject, workOrderProjects,
  workOrderSortValue, workOrderSummaryConfig, workOrderViewOptions,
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

describe('the pills and the chips', () => {
  it('names the projects in view, sorted, and only the disciplines in use', () => {
    expect(workOrderProjects(rows)).toEqual([['p1', 'Tower A'], ['p2', 'Tower B']]);
    expect(workOrderDisciplines(rows, [
      { id: 'd1', name: 'Civil' }, { id: 'd2', name: 'Fit out' }, { id: 'd3', name: 'Unused' },
    ])).toEqual([{ id: 'd1', name: 'Civil' }, { id: 'd2', name: 'Fit out' }]);
  });

  it('leads with All, then Late, Over budget only where cost is readable, then the four statuses', () => {
    expect(workOrderViewOptions(t, tStatus, { costShown: true }).map((pill) => pill.value))
      .toEqual([ALL_VIEW, LATE_VIEW, OVER_VIEW, ...WORK_ORDER_STATUSES]);
    expect(workOrderViewOptions(t, tStatus, { costShown: false }).map((pill) => pill.value))
      .toEqual([ALL_VIEW, LATE_VIEW, ...WORK_ORDER_STATUSES]);
  });

  it('offers Project on the module list only, and only where more than one is in view', () => {
    const defs = workOrderFilterDefs(t, {
      projects: workOrderProjects(rows),
      disciplines: [{ id: 'd1', name: 'Civil' }],
      showProject: true,
    });
    expect(defs.map((def) => def.key)).toEqual(['project', 'discipline']);
    expect(workOrderFilterDefs(t, { projects: [['p1', 'Tower A']], disciplines: [], showProject: true })).toEqual([]);
    expect(workOrderFilterDefs(t, { projects: workOrderProjects(rows), disciplines: [], showProject: false })).toEqual([]);
    expect(workOrderFilterValues({ ...EMPTY_WORK_ORDER_LIST_VIEW, project: 'p1', discipline: 'd1' }))
      .toEqual({ project: 'p1', discipline: 'd1' });
  });

  it('groups by status, project or discipline', () => {
    expect(workOrderGroupOptions(t, { showProject: true, showDiscipline: true }).map((option) => option.value))
      .toEqual(['none', 'status', 'project', 'discipline']);
    expect(workOrderGroupOptions(t, { showProject: false, showDiscipline: false }).map((option) => option.value))
      .toEqual(['none', 'status']);
  });
});

describe('the summary strip', () => {
  it('reads the money once, in one currency, and counts the two exceptions that filter', () => {
    const seen: string[] = [];
    const config = workOrderSummaryConfig(rows, t, {
      canBilling: true, costShown: true, activeView: ALL_VIEW, onView: (view) => seen.push(view),
    });
    expect((config.exceptions ?? []).map((figure) => figure.label)).toEqual(['Late', 'Over budget']);
    expect((config.exceptions ?? []).map((figure) => figure.value)).toEqual([1, 1]);
    expect((config.figures ?? []).map((figure) => figure.label)).toEqual(['Order value', 'Billed', 'Left to bill']);
    (config.exceptions ?? [])[0].onClick?.();
    expect(seen).toEqual([LATE_VIEW]);
  });

  it('clears the view when the exception in force is clicked again', () => {
    const seen: string[] = [];
    const config = workOrderSummaryConfig(rows, t, {
      canBilling: false, costShown: true, activeView: LATE_VIEW, onView: (view) => seen.push(view),
    });
    const late = (config.exceptions ?? []).find((figure) => figure.key === 'late');
    expect(late?.active).toBe(true);
    late?.onClick?.();
    expect(seen).toEqual([ALL_VIEW]);
  });

  it('hides the money when a billing figure is incomplete, and the over count when cost is unreadable', () => {
    const incomplete = [row({ id: '9', billing: { currency: 'IDR', invoiced: 0, orderNet: 0, complete: false } })];
    expect((workOrderSummaryConfig(incomplete, t, { canBilling: true, costShown: true, activeView: ALL_VIEW, onView: () => undefined }).figures ?? [])).toEqual([]);
    expect(workOrderSummaryConfig(rows, t, { canBilling: false, costShown: false, activeView: ALL_VIEW, onView: () => undefined })
      .exceptions?.map((figure) => figure.key)).toEqual(['late']);
  });
});

describe('pending work order exceptions', () => {
  it('does not present unknown exception counts as zero or permit filtering on them', () => {
    const summary = workOrderSummaryConfig(rows, t, { canBilling: true, costShown: true, activeView: ALL_VIEW, onView: vi.fn(), exceptionPending: true, costPending: true });
    expect(summary.exceptions?.map((figure) => figure.value)).toEqual(['…', '…']);
    expect(summary.exceptions?.every((figure) => figure.onClick === undefined)).toBe(true);
  });
});

describe('failed work order figures (E09-REQ-27)', () => {
  it('marks a failed exception as an error cell with Retry and no number', () => {
    const retry = vi.fn();
    const summary = workOrderSummaryConfig(rows, t, { canBilling: false, costShown: true, activeView: ALL_VIEW, onView: vi.fn(), exceptionError: true, onRetryFigures: retry });
    const late = (summary.exceptions ?? []).find((figure) => figure.key === 'late');
    expect(late?.error).toBe(true);
    expect(late?.value).toBeUndefined();
    expect(late?.onClick).toBeUndefined();
    expect(late?.onRetry).toBe(retry);
    const over = (summary.exceptions ?? []).find((figure) => figure.key === 'over');
    expect(over?.error).toBe(false);
    expect(over?.value).toBe(1);
  });

  it('marks the money figures as failed cells with Retry when the billing read fails', () => {
    const retry = vi.fn();
    const summary = workOrderSummaryConfig(rows, t, { canBilling: true, costShown: true, activeView: ALL_VIEW, onView: vi.fn(), billingError: true, onRetryFigures: retry });
    expect(summary.figures?.every((figure) => figure.error === true)).toBe(true);
    expect(summary.figures?.every((figure) => figure.value === undefined)).toBe(true);
    expect(summary.figures?.every((figure) => figure.onRetry === retry)).toBe(true);
    const healthy = workOrderSummaryConfig(rows, t, { canBilling: true, costShown: true, activeView: ALL_VIEW, onView: vi.fn(), onRetryFigures: retry });
    expect(healthy.figures?.every((figure) => figure.error !== true)).toBe(true);
  });
});

describe('the page size the list offers (E09-REQ-04)', () => {
  it('offers 25, 50 and 100 rows with 25 as the default', () => {
    expect([...WORK_ORDER_PAGE_SIZES]).toEqual([25, 50, 100]);
    expect(DEFAULT_WORK_ORDER_PAGE_SIZE).toBe(25);
  });
  it('reads a page size from the address, falling back to the default', () => {
    expect(parseWorkOrderPageSize('50')).toBe(50);
    expect(parseWorkOrderPageSize('100')).toBe(100);
    expect(parseWorkOrderPageSize('25')).toBe(25);
    expect(parseWorkOrderPageSize('')).toBe(25);
    expect(parseWorkOrderPageSize('10')).toBe(25);
    expect(parseWorkOrderPageSize('abc')).toBe(25);
    expect(parseWorkOrderPageSize('-1')).toBe(25);
  });
});

describe('import needs one project', () => {
  it('takes the project tab’s own project, else the Project chip, else nothing', () => {
    expect(workOrderImportProject('p9', EMPTY_WORK_ORDER_LIST_VIEW)).toBe('p9');
    expect(workOrderImportProject(undefined, { ...EMPTY_WORK_ORDER_LIST_VIEW, project: 'p2' })).toBe('p2');
    expect(workOrderImportProject(undefined, EMPTY_WORK_ORDER_LIST_VIEW)).toBeNull();
  });
});

describe('the sort value of a column', () => {
  it('sorts each column by its own figure, with an unread value blank', () => {
    expect(workOrderSortValue(rows[0], 'number')).toBe('wo-001');
    expect(workOrderSortValue(rows[2], 'number')).toBe('snag list');
    expect(workOrderSortValue(rows[0], 'status')).toBe(WORK_ORDER_STATUSES.indexOf('Issued'));
    expect(workOrderSortValue(rows[2], 'progress')).toBeNull();
    expect(workOrderSortValue(rows[0], 'cost')).toBe(300);
    expect(workOrderSortValue(rows[2], 'cost')).toBeNull();
    expect(workOrderSortValue(rows[0], 'costBasis')).toBe(100);
    expect(workOrderSortValue(rows[1], 'costBasis')).toBe(200);
    expect(workOrderSortValue(rows[0], 'missing')).toBe(2);
    expect(workOrderSortValue(rows[0], 'value')).toBe(400);
  });
});
