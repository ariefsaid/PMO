import { describe, expect, it } from 'vitest';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';
import { buildReuiGanttModel, taskPatchFromRange } from '../reuiModel';

const task = (o: Partial<TaskWithRefs> & { id: string; name: string }): TaskWithRefs =>
  ({
    status: 'To Do',
    milestone_id: null,
    parent_task_id: null,
    archived_at: null,
    dependencies: [],
    start_date: null,
    end_date: null,
    ...o,
  }) as TaskWithRefs;

const milestone = (o: Partial<MilestoneWithProgress> & { id: string; name: string }): MilestoneWithProgress =>
  ({ sort_order: 0, target_date: null, ...o }) as MilestoneWithProgress;

const labels = { ungrouped: 'Ungrouped', milestoneTarget: 'Target date', dependsOn: (n: string[]) => `depends on ${n.join(', ')}` };
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe('buildReuiGanttModel', () => {
  it('maps a dated task to an event whose exclusive end is the day AFTER its end_date', () => {
    const m = buildReuiGanttModel([task({ id: 'a', name: 'A', start_date: '2026-01-01', end_date: '2026-01-10' })], [], labels);
    const ev = m.events.find((e) => e.id === 'a')!;
    expect(ev.start).toEqual(day('2026-01-01'));
    expect(ev.end).toEqual(day('2026-01-11'));
  });

  it('draws a one-sided date as a zero-length point and lists no-date tasks as undated', () => {
    const m = buildReuiGanttModel(
      [task({ id: 'p', name: 'P', end_date: '2026-02-03' }), task({ id: 'u', name: 'U' })],
      [],
      labels,
    );
    const ev = m.events.find((e) => e.id === 'p')!;
    expect(ev.start).toEqual(ev.end);
    expect(m.events.find((e) => e.id === 'u')).toBeUndefined();
    expect(m.undated).toEqual([{ id: 'u', name: 'U' }]);
  });

  it('#2807: a parent is a row with no bar of its own, its subtasks are rows and bars under it, to any depth; archived tasks are left out', () => {
    const m = buildReuiGanttModel(
      [
        task({ id: 'p', name: 'Parent', start_date: '2025-01-01', end_date: '2025-12-31' }),
        task({ id: 'c', name: 'Child', parent_task_id: 'p' }),
        task({ id: 's', name: 'Sub', parent_task_id: 'c', status: 'Done', start_date: '2026-01-01', end_date: '2026-01-02' }),
        task({ id: 't', name: 'Sub 2', parent_task_id: 'p', start_date: '2026-01-05', end_date: '2026-01-06' }),
        task({ id: 'x', name: 'Arch', archived_at: '2026-01-01T00:00:00Z', start_date: '2026-01-01', end_date: '2026-01-02' }),
      ],
      [],
      labels,
    );
    expect(m.events.map((e) => e.id).sort()).toEqual(['s', 't']);
    const parent = m.resources[0].children![0];
    expect(parent.id).toBe('p');
    expect(parent.children!.map((r) => r.id)).toEqual(['c', 't']);
    expect(parent.children![0].children!.map((r) => r.id)).toEqual(['s']);
    // The parent's summary progress is done leaves over leaves (1 of 2), never its own status.
    expect(m.summaryPct.get('p')).toBe(50);
    expect(m.undated).toHaveLength(0);
  });

  it('#2807: a task group linked to a phase nests under it; an unlinked group is a top row', () => {
    const m = buildReuiGanttModel(
      [
        task({ id: 'a', name: 'A', task_group_id: 'g1', start_date: '2026-01-01', end_date: '2026-01-02' } as Partial<TaskWithRefs> & { id: string; name: string }),
        task({ id: 'b', name: 'B', task_group_id: 'g2', start_date: '2026-01-01', end_date: '2026-01-02' } as Partial<TaskWithRefs> & { id: string; name: string }),
      ],
      [milestone({ id: 'm1', name: 'Phase' })],
      labels,
      undefined,
      { taskGroups: [{ id: 'g1', name: 'Linked', milestone_id: 'm1' }, { id: 'g2', name: 'Loose', milestone_id: null }] },
    );
    expect(m.resources.map((r) => r.id)).toEqual(['milestone:m1', 'group:g2']);
    expect(m.resources[0].children!.map((r) => r.id)).toEqual(['group:g1']);
  });

  it('groups tasks under their milestone (sorted) and the rest under Ungrouped', () => {
    const m = buildReuiGanttModel(
      [
        task({ id: 'a', name: 'A', milestone_id: 'm2', start_date: '2026-01-01', end_date: '2026-01-02' }),
        task({ id: 'b', name: 'B', start_date: '2026-01-01', end_date: '2026-01-02' }),
      ],
      [milestone({ id: 'm2', name: 'Second', sort_order: 2 }), milestone({ id: 'm1', name: 'First', sort_order: 1, target_date: '2026-03-01' })],
      labels,
    );
    expect(m.resources.map((r) => r.title)).toEqual(['First', 'Second', 'Ungrouped']);
    expect(m.resources[1].children?.map((c) => c.id)).toEqual(['a']);
    const target = m.resources[0].children![0];
    expect(target.title).toBe('Target date');
    const diamond = m.events.find((e) => e.resourceId === target.id)!;
    expect(diamond.start).toEqual(day('2026-03-01'));
    expect(diamond.readOnly).toBe(true);
  });

  it('names dependencies only when both ends are drawn; counts the rest as hidden', () => {
    const m = buildReuiGanttModel(
      [
        task({ id: 'a', name: 'A', start_date: '2026-01-01', end_date: '2026-01-02' }),
        task({ id: 'b', name: 'B', start_date: '2026-01-03', end_date: '2026-01-04', dependencies: [{ depends_on_id: 'a' }, { depends_on_id: 'gone' }] }),
      ],
      [],
      labels,
    );
    expect(m.events.find((e) => e.id === 'b')!.dependencies).toEqual(['a']);
    expect(m.events.find((e) => e.id === 'b')!.ariaSuffix).toBe('depends on A');
    expect(m.events.find((e) => e.id === 'a')!.ariaSuffix).toBeUndefined();
    expect(m.edgeCount).toBe(1);
    expect(m.hiddenEdgeCount).toBe(1);
  });

  it('#3156 flags a task that starts before the task it depends on ends, and not one that starts after', () => {
    const tasks = [
      task({ id: 'a', name: 'A', start_date: '2026-01-01', end_date: '2026-01-10' }),
      task({ id: 'b', name: 'B', start_date: '2026-01-05', end_date: '2026-01-12', dependencies: [{ depends_on_id: 'a' }] }),
      task({ id: 'c', name: 'C', start_date: '2026-01-10', end_date: '2026-01-12', dependencies: [{ depends_on_id: 'a' }] }),
    ];
    expect(buildReuiGanttModel(tasks, [], labels).clashes).toEqual([{ id: 'b', name: 'B', predecessors: ['A'] }]);
  });

  it('marks an event read-only when the caller says the task cannot be rescheduled', () => {
    const m = buildReuiGanttModel(
      [task({ id: 'a', name: 'A', start_date: '2026-01-01', end_date: '2026-01-02' })],
      [],
      labels,
      (t) => t.id !== 'a',
    );
    expect(m.events.find((e) => e.id === 'a')!.readOnly).toBe(true);
  });
});

describe('the baseline band and the percent fill (#1574)', () => {
  const plan = { baseline_start: '2026-01-01', baseline_end: '2026-01-05', baseline_set_at: '2025-12-20T00:00:00Z' };
  const rows = [
    task({ id: 'p', name: 'Parent', milestone_id: 'm1' }),
    task({ id: 'a', name: 'A', parent_task_id: 'p', status: 'In Progress', percent_complete: 40, start_date: '2026-01-03', end_date: '2026-01-12', ...plan }),
    task({ id: 'b', name: 'B', parent_task_id: 'p', start_date: '2026-02-01', end_date: '2026-02-20' }),
    task({ id: 'due', name: 'Due', end_date: '2026-01-05', baseline_start: '2026-01-05', baseline_end: '2026-01-05', baseline_set_at: plan.baseline_set_at }),
  ];
  const build = (showBaseline: boolean) =>
    buildReuiGanttModel(rows, [milestone({ id: 'm1', name: 'Phase' })], labels, undefined, { showBaseline });

  it('gives each planned bar its band, and fills the bar by its percent', () => {
    const { events } = build(true);
    const a = events.find((e) => e.id === 'a')!;
    expect([a.baselineStart, a.baselineEnd, a.progress]).toEqual([day('2026-01-01'), day('2026-01-06'), 40]);
    const b = events.find((e) => e.id === 'b')!;
    expect([b.baselineStart, b.baselineEnd, b.progress]).toEqual([undefined, undefined, undefined]);
    // A point stays a point: the plan of a one-date task is one instant.
    const due = events.find((e) => e.id === 'due')!;
    expect([due.baselineStart, due.baselineEnd]).toEqual([day('2026-01-05'), day('2026-01-05')]);
  });

  it('compares a parent and a phase with the span of the planned leaves only', () => {
    const m = build(true);
    const phase = m.resources[0];
    expect([phase.baselineStart, phase.baselineEnd]).toEqual([day('2026-01-01'), day('2026-01-06')]);
    expect(m.variance.get('milestone:m1')).toBe(7);
    expect(m.variance.get('p')).toBe(7);
    expect(m.variance.get('a')).toBe(7);
    expect(m.variance.get('due')).toBe(0);
    expect(m.variance.has('b')).toBe(false);
  });

  it('carries no band while the switch is off', () => {
    const m = build(false);
    expect(m.events.some((e) => e.baselineStart)).toBe(false);
    expect(m.resources[0].baselineStart).toBeUndefined();
    expect(m.variance.size).toBe(0);
  });
});

describe('taskPatchFromRange', () => {
  const both = task({ id: 'a', name: 'A', start_date: '2026-01-01', end_date: '2026-01-10' });

  it('moves both dates, turning the exclusive end back into an inclusive end_date', () => {
    expect(taskPatchFromRange(both, day('2026-01-05'), day('2026-01-15'))).toEqual({
      start_date: '2026-01-05',
      end_date: '2026-01-14',
    });
  });

  it('sends only the side that changed on an edge resize', () => {
    expect(taskPatchFromRange(both, day('2026-01-01'), day('2026-01-13'))).toEqual({ end_date: '2026-01-12' });
  });

  it('keeps a one-sided task one-sided', () => {
    expect(taskPatchFromRange(task({ id: 'p', name: 'P', end_date: '2026-02-03' }), day('2026-02-07'), day('2026-02-07'))).toEqual({
      end_date: '2026-02-07',
    });
  });

  it('never lets end_date fall before start_date', () => {
    expect(taskPatchFromRange(both, day('2026-01-08'), day('2026-01-08'))).toEqual({ start_date: '2026-01-08', end_date: '2026-01-08' });
  });

  it('returns null when nothing changed', () => {
    expect(taskPatchFromRange(both, day('2026-01-01'), day('2026-01-11'))).toBeNull();
  });
});
