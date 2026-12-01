/**
 * The Tasks tab's list view configuration (#3278 slice 2).
 *
 * Behaviour, not looks: each test states what a person's choice does to the rows, so the same
 * assertions hold after the list block replaces the toolbar's controls.
 */
import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import type { TaskWithRefs, TaskStatus } from '@/src/lib/db/tasks';
import {
  ASSIGNEE_UNASSIGNED, EMPTY_TASK_LIST_VIEW, FILTER_ALL, TASK_LAYOUT_ARIA_LABEL, TASK_SORT_KEYS, TASK_SUMMARY_MIN,
  TASK_SUMMARY_STATUSES, WORK_ORDER_NONE, applyTaskListView, compareTasks, taskFilterChips, taskGroupOptions,
  taskLayoutOptions, taskListViewFromParams, taskListViewToParams, taskScopeOptions, taskSummaryFigures,
} from './tasksListView';

const t = ((_key: string, defaultValue?: string) => defaultValue ?? _key) as unknown as TFunction;
const tStatus: StatusTranslate = (_key, defaultValue) => defaultValue;

const task = (overrides: Partial<TaskWithRefs> & { id: string }): TaskWithRefs => ({
  name: `Task ${overrides.id}`,
  status: 'To Do' as TaskStatus,
  work_order_id: null,
  assignee_id: null,
  assignee: null,
  end_date: null,
  archived_at: null,
  ...overrides,
} as unknown as TaskWithRefs);

const rows = [
  task({ id: 'a', name: 'Slab pour', status: 'Blocked', work_order_id: 'wo-1', assignee_id: 'u1', assignee: { id: 'u1', full_name: 'Sam Member' }, end_date: '2026-12-05' }),
  task({ id: 'b', name: 'Fit out lobby', status: 'Done', work_order_id: 'wo-2', assignee_id: 'u2', assignee: { id: 'u2', full_name: 'Ada Planner' }, end_date: '2026-12-01' }),
  task({ id: 'c', name: 'Snag list', status: 'In Progress', work_order_id: null, assignee_id: null, assignee: null, end_date: null }),
];

describe('applyTaskListView — the chips and the search reduce the rows', () => {
  it('keeps every row while nothing is chosen', () => {
    expect(applyTaskListView(rows, EMPTY_TASK_LIST_VIEW).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the status the chip names', () => {
    expect(applyTaskListView(rows, { ...EMPTY_TASK_LIST_VIEW, status: 'Blocked' }).map((r) => r.id)).toEqual(['a']);
  });

  it('keeps the work order the chip names', () => {
    expect(applyTaskListView(rows, { ...EMPTY_TASK_LIST_VIEW, workOrder: 'wo-2' }).map((r) => r.id)).toEqual(['b']);
  });

  it('"No work order" keeps the tasks with none', () => {
    expect(applyTaskListView(rows, { ...EMPTY_TASK_LIST_VIEW, workOrder: WORK_ORDER_NONE }).map((r) => r.id)).toEqual(['c']);
  });

  it('keeps the assignee the chip names, and "Unassigned" the tasks with none', () => {
    expect(applyTaskListView(rows, { ...EMPTY_TASK_LIST_VIEW, assignee: 'u1' }).map((r) => r.id)).toEqual(['a']);
    expect(applyTaskListView(rows, { ...EMPTY_TASK_LIST_VIEW, assignee: ASSIGNEE_UNASSIGNED }).map((r) => r.id)).toEqual(['c']);
  });

  it('searches a task by its name or its id, in any case, after trimming', () => {
    expect(applyTaskListView(rows, EMPTY_TASK_LIST_VIEW, '  SLAB ').map((r) => r.id)).toEqual(['a']);
    // "c" appears in one task's id and in none of the names.
    expect(applyTaskListView(rows, EMPTY_TASK_LIST_VIEW, 'c').map((r) => r.id)).toEqual(['c']);
  });

  it('combines the chips: two filters narrow together, never widen', () => {
    const filtered = applyTaskListView(rows, { status: FILTER_ALL, workOrder: 'wo-1', assignee: 'u2' });
    expect(filtered).toEqual([]);
  });
});

describe('the list view in the address', () => {
  it('reads the three chips, treating an unknown status as no choice', () => {
    const state = taskListViewFromParams(new URLSearchParams('status=Nope&wo=none&assignee=u1'));
    expect(state).toEqual({ status: FILTER_ALL, workOrder: WORK_ORDER_NONE, assignee: 'u1' });
  });

  it('writes a chosen chip and leaves no trace of an unchosen one', () => {
    const params = taskListViewToParams({ status: 'Done', workOrder: FILTER_ALL, assignee: 'u2' }, new URLSearchParams('view=board'));
    expect(params.get('status')).toBe('Done');
    expect(params.get('assignee')).toBe('u2');
    expect(params.get('wo')).toBeNull();
    expect(params.get('view')).toBe('board');
  });

  it('clears a chip that was set before', () => {
    const params = taskListViewToParams(EMPTY_TASK_LIST_VIEW, new URLSearchParams('status=Done&wo=wo-1'));
    expect(params.get('status')).toBeNull();
    expect(params.get('wo')).toBeNull();
  });
});

describe('the toolbar configuration', () => {
  it('offers status, work order and assignee chips, in the order the toolbar showed them', () => {
    const chips = taskFilterChips(t, {
      assignees: [{ id: 'u1', full_name: 'Sam Member' }],
      workOrders: new Map([['wo-1', 'WO-1 · Slab']]),
    });
    expect(chips.map((chip) => chip.key)).toEqual(['status', 'wo', 'assignee']);
    expect(chips.every((chip) => chip.kind === 'select')).toBe(true);
    expect(chips[1].options).toEqual([
      { value: WORK_ORDER_NONE, label: 'No work order' },
      { value: 'wo-1', label: 'WO-1 · Slab' },
    ]);
    expect(chips[2].options).toEqual([
      { value: ASSIGNEE_UNASSIGNED, label: 'Unassigned' },
      { value: 'u1', label: 'Sam Member' },
    ]);
  });

  it('offers Mine first, then All — the scope it shipped with', () => {
    expect(taskScopeOptions(t).map((option) => option.value)).toEqual(['mine', 'all']);
  });

  it('keeps the four layouts and the accessible name three e2e specs wait on', () => {
    expect(taskLayoutOptions(t).map((option) => option.value)).toEqual(['list', 'board', 'timeline', 'calendar']);
    expect(TASK_LAYOUT_ARIA_LABEL).toBe('Task view');
  });

  it('groups by phase or by work order', () => {
    expect(taskGroupOptions(t).map((option) => option.value)).toEqual(['phase', 'workOrder']);
  });
});

describe('the summary strip', () => {
  it('counts the mix in the work\'s order, blocking before done, with Blocked the one accent', () => {
    const figures = taskSummaryFigures(rows, tStatus);
    expect(figures.map((figure) => figure.status)).toEqual([...TASK_SUMMARY_STATUSES]);
    expect(figures.map((figure) => figure.count)).toEqual([0, 1, 1, 1]);
    expect(figures.filter((figure) => figure.accent).map((figure) => figure.status)).toEqual(['Blocked']);
    expect(figures.find((figure) => figure.status === 'Done')?.filter).toBe('Done');
  });

  it('adds up to the tasks in scope, and only shows from three of them', () => {
    const figures = taskSummaryFigures(rows, tStatus);
    expect(figures.reduce((total, figure) => total + figure.count, 0)).toBe(rows.length);
    expect(TASK_SUMMARY_MIN).toBe(3);
  });
});

describe('sorting a column', () => {
  it('every column of the list is sortable', () => {
    expect(TASK_SORT_KEYS).toEqual(['name', 'assignee', 'due', 'status']);
  });

  it('sorts by name both ways', () => {
    // Fit out lobby < Slab pour < Snag list (the second letter decides the last two).
    expect([...rows].sort(compareTasks('name')).map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect([...rows].sort(compareTasks('name', 'desc')).map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });

  it('sorts by status in the workflow order', () => {
    expect([...rows].sort(compareTasks('status')).map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('leaves a missing due date or assignee last in both directions', () => {
    expect([...rows].sort(compareTasks('due')).map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect([...rows].sort(compareTasks('due', 'desc')).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect([...rows].sort(compareTasks('assignee')).map((r) => r.id)).toEqual(['b', 'a', 'c']);
  });
});
