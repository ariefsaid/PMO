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

  describe('drop at a place (#3707)', () => {
    const four = [row('a', { sort_order: 1 }), row('b', { sort_order: 2 }), row('c', { sort_order: 3 }), row('d', { sort_order: 4 })];
    const dropOf = (tasks: ProjectTabTask[], id: string, anchor: string, edge: 'before' | 'after', visible = tasks.map((x) => x.id)) =>
      movesOf(tasks, visible).drop(id, anchor, edge);

    it('drops the third task at the top', () => {
      expect(roots(apply(four, dropOf(four, 'c', 'a', 'before')))).toEqual(['c', 'a', 'b', 'd']);
    });

    it('drops a task below a later one', () => {
      expect(dropOf(four, 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd']);
    });

    it('sends nothing when the task would stay where it is', () => {
      expect(dropOf(four, 'b', 'a', 'after')).toEqual([]);
      expect(dropOf(four, 'a', 'b', 'before')).toEqual([]);
      expect(dropOf(four, 'a', 'a', 'after')).toEqual([]);
    });

    it('sends nothing for an anchor in another place', () => {
      const tasks = [...four, row('x', { parent_task_id: 'a', sort_order: 5 })];
      expect(dropOf(tasks, 'c', 'x', 'after')).toEqual([]);
    });

    it('keeps the order of the hidden tasks when a filter is on (REQ-05)', () => {
      // b and c are hidden. Swapping the visible a and d keeps b before c.
      const ids = dropOf(four, 'd', 'a', 'before', ['a', 'd']);
      const moved = apply(four, ids);
      expect(roots(moved)).toEqual(['d', 'a', 'b', 'c']);
      expect(roots(moved).filter((x) => x === 'b' || x === 'c')).toEqual(['b', 'c']);
    });

    it('lands directly after the visible task above the line (REQ-14)', () => {
      // b is hidden between the visible a and c. d dropped above c lands after a, before b.
      const ids = dropOf(four, 'd', 'c', 'before', ['a', 'c', 'd']);
      expect(roots(apply(four, ids))).toEqual(['a', 'd', 'b', 'c']);
      const below = dropOf(four, 'd', 'a', 'after', ['a', 'c', 'd']);
      expect(roots(apply(four, below))).toEqual(['a', 'd', 'b', 'c']);
    });

    it('lands directly before the first visible task at the top (REQ-15)', () => {
      // a is hidden. c dropped above the first visible task b lands directly before b, after a.
      const ids = dropOf(four, 'c', 'b', 'before', ['b', 'c', 'd']);
      expect(roots(apply(four, ids))).toEqual(['a', 'c', 'b', 'd']);
    });
  });
});
