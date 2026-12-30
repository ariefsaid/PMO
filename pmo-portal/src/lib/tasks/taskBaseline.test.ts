import { describe, expect, it } from 'vitest';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import { addedAfterBaseline, baselineCounts, leafPercent, projectBaseline, taskVariance, worstLateTask } from './taskBaseline';
import { buildRollups } from './taskTree';

/** #1574: the baseline, the variance and the percent of a task, as pure rules. */
const task = (id: string, o: Partial<ProjectTabTask> = {}): ProjectTabTask => ({
  id, name: id, status: 'To Do', parent_task_id: null, archived_at: null, start_date: null, end_date: null,
  created_at: '2027-01-01T00:00:00Z', dependencies: [], assignee: null, ...o,
}) as ProjectTabTask;
const planned = (start: string, end: string, o: Partial<ProjectTabTask> = {}): Partial<ProjectTabTask> => ({
  baseline_start: start, baseline_end: end, baseline_set_at: '2027-02-12T04:00:00Z', baseline_author: { full_name: 'Maya Lestari' }, ...o,
});

describe('percent complete (#1574)', () => {
  it('a leaf shows its typed percent; with none it counts 100 when Done and 0 otherwise; Done is always 100', () => {
    expect(leafPercent(task('a', { percent_complete: 70, status: 'In Progress' }))).toBe(70);
    expect(leafPercent(task('b', { status: 'Done' }))).toBe(100);
    expect(leafPercent(task('c', { status: 'Blocked' }))).toBe(0);
    expect(leafPercent(task('d', { status: 'Done', percent_complete: 20 }))).toBe(100);
  });

  it('a parent is the plain average of its live leaves, and typed nothing gives done over total', () => {
    const p = task('p', { percent_complete: 5 });
    const rows = [p, task('a', { parent_task_id: 'p', status: 'Done' }), task('b', { parent_task_id: 'p', percent_complete: 70 }),
      task('c', { parent_task_id: 'p', percent_complete: 20 }), task('d', { parent_task_id: 'p' }),
      task('x', { parent_task_id: 'p', percent_complete: 90, archived_at: '2027-01-02T00:00:00Z' })];
    expect(buildRollups(rows).get('p')).toMatchObject({ pct: 47.5, doneCount: 1, leafCount: 4 });
    expect(buildRollups(rows.map((r) => ({ ...r, percent_complete: null }))).get('p')!.pct).toBe(25);
  });
});

describe('variance against the baseline (#1574)', () => {
  it('is the current end minus the baseline end in whole signed days; one date alone is that day', () => {
    expect(taskVariance(task('a', { start_date: '2027-03-10', end_date: '2027-03-26', ...planned('2027-03-08', '2027-03-19') }))).toBe(7);
    expect(taskVariance(task('a', { start_date: '2027-03-01', end_date: '2027-03-03', ...planned('2027-03-02', '2027-03-05') }))).toBe(-2);
    expect(taskVariance(task('a', { start_date: '2027-03-05', ...planned('2027-03-05', '2027-03-05') }))).toBe(0);
    expect(taskVariance(task('a', { end_date: '2027-03-05' }))).toBeNull();
    expect(taskVariance(task('a', planned('2027-03-05', '2027-03-05')))).toBeNull();
  });

  it('a parent compares the span of its planned leaves; a task added later does not count', () => {
    const r = buildRollups([task('p'),
      task('a', { parent_task_id: 'p', start_date: '2027-03-02', end_date: '2027-03-05', ...planned('2027-03-02', '2027-03-05') }),
      task('b', { parent_task_id: 'p', start_date: '2027-04-12', end_date: '2027-04-23', ...planned('2027-04-05', '2027-04-16') }),
      task('late', { parent_task_id: 'p', start_date: '2027-06-01', end_date: '2027-06-30' })]).get('p')!;
    expect(r.end).toBe('2027-06-30');
    expect(r.plan).toEqual({ start: '2027-03-02', end: '2027-04-16', varianceDays: 7 });
    expect(buildRollups([task('p'), task('a', { parent_task_id: 'p' })]).get('p')!.plan).toBeUndefined();
  });

  it('names one worst late task, and none when nothing is late', () => {
    const late = (id: string, end: string) => task(id, { start_date: '2027-03-01', end_date: end, ...planned('2027-03-01', '2027-03-05') });
    expect(worstLateTask([late('a', '2027-03-07'), late('b', '2027-03-12'), late('c', '2027-03-12')])).toBe('b');
    expect(worstLateTask([late('a', '2027-03-05'), late('b', '2027-03-02')])).toBeNull();
  });
});

describe('the baseline of a project (#1574)', () => {
  const rows = [
    task('p', { start_date: '2027-03-01', end_date: '2027-03-31' }),
    task('a', { parent_task_id: 'p', start_date: '2027-03-02', end_date: '2027-03-05', ...planned('2027-03-02', '2027-03-05') }),
    task('due', { end_date: '2027-03-09', created_at: '2027-02-20T00:00:00Z' }),
    task('none'),
    task('old', { archived_at: '2027-02-20T00:00:00Z', start_date: '2027-03-02', end_date: '2027-03-05', ...planned('2027-03-02', '2027-03-05') }),
  ];

  it('counts the live tasks a new baseline would save, and those without a date', () => {
    expect(baselineCounts(rows)).toEqual({ dated: 2, undated: 1 });
  });

  it('tells its date, its author and how many live tasks hold it; none is null', () => {
    expect(projectBaseline(rows)).toEqual({ setAt: '2027-02-12T04:00:00Z', author: 'Maya Lestari', count: 1 });
    expect(projectBaseline([task('x')])).toBeNull();
  });

  it('marks a dated task made after the baseline, and no other', () => {
    const b = projectBaseline(rows)!;
    expect(rows.filter((r) => addedAfterBaseline(r, b)).map((r) => r.id)).toEqual(['due']);
    expect(addedAfterBaseline(rows[2], null)).toBe(false);
  });
});
