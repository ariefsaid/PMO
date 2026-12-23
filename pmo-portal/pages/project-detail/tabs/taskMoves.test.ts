import { describe, expect, it } from 'vitest';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import { boardOrder, compareTaskOrder, outlineRows, taskMoves } from './taskViewModel';

const row = (id: string, over: Partial<ProjectTabTask> = {}) =>
  ({ id, name: id, status: 'To Do', end_date: null, parent_task_id: null, sort_order: null, ...over }) as ProjectTabTask;
const roots = (tasks: ProjectTabTask[]) => outlineRows(tasks, new Map(), new Set()).roots.map((x) => x.id);
/** Applies the write the way reorder_tasks does. */
const apply = (tasks: ProjectTabTask[], ids: string[]) => tasks.map((x) => ids.includes(x.id) ? { ...x, sort_order: ids.indexOf(x.id) + 1 } : x);
const movesOf = (tasks: ProjectTabTask[], visible = tasks.map((x) => x.id)) =>
  taskMoves(tasks, new Set(visible), (x) => `${x.status === 'Done'}:${x.parent_task_id}`, compareTaskOrder);

describe('manual task order (QA PMO-009)', () => {
  const dated = [row('a', { end_date: '2026-01-01' }), row('b', { end_date: '2026-01-02' }), row('c', { end_date: '2026-01-03' })];

  it('moves one step and then lists the hand-set order instead of the due dates', () => {
    expect(roots(dated)).toEqual(['a', 'b', 'c']);
    const moved = apply(dated, movesOf(dated).order('c', -1));
    expect(roots(moved)).toEqual(['a', 'c', 'b']);
    expect(roots(apply(moved, movesOf(moved).order('a', 1)))).toEqual(['c', 'a', 'b']);
  });

  it('offers no step past the ends', () => {
    const m = movesOf(dated);
    expect([m.neighbour('a', -1), m.neighbour('a', 1), m.neighbour('c', 1)]).toEqual([undefined, 'b', undefined]);
    expect(m.order('a', -1)).toEqual([]);
  });

  it('steps over the next visible task and keeps the turn of a task the filter hides', () => {
    const moved = apply(dated, movesOf(dated, ['a', 'c']).order('c', -1));
    expect(roots(moved)).toEqual(['c', 'a', 'b']);
  });

  it('keeps finished tasks last and a task without a position after the placed ones', () => {
    const tasks = [row('done', { status: 'Done', sort_order: 1 }), row('new', { end_date: '2026-01-01' }), row('placed', { sort_order: 2 })];
    expect(roots(tasks)).toEqual(['placed', 'new', 'done']);
  });

  it('keeps the order of tasks placed under another parent', () => {
    const tasks = [row('p1'), row('p2'), row('x', { parent_task_id: 'p1', sort_order: 1 }), row('y', { parent_task_id: 'p1', sort_order: 2 })];
    const ids = movesOf(tasks).order('p2', -1);
    expect(ids).toEqual(['x', 'y', 'p2', 'p1']);
  });

  it('orders board cards by position, the rest as read', () => {
    expect(boardOrder([row('a'), row('b'), row('c', { sort_order: 1 })]).map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});
