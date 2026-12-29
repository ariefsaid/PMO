import type { TaskRow, TaskWithRefs, ProjectTabTask } from './tasks';
import { countedTasks } from '@/src/lib/tasks/taskTree';
import { expect, expectTypeOf, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const reads = vi.fn();
  const fixture: { rows?: Record<string, unknown>[]; groupRows?: { id: string }[]; from: number; select: string; bytes: number } = { from: 0, select: '', bytes: 0 };
  const builder: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'is', 'order', 'range', 'limit']) builder[name] = vi.fn(() => builder);
  builder.select = vi.fn((select: string) => { fixture.select = select; return builder; });
  builder.range = vi.fn((from: number) => { fixture.from = from; return builder; });
  builder.then = (resolve: (value: unknown) => unknown) => {
    reads();
    if (fixture.rows) {
      const fields = fixture.select.split('tasks!tasks_project_id_fkey(')[1].split(',assignee:')[0].split(',');
      const tasks = fixture.rows.slice(fixture.from, fixture.from + 1000).map((row) => ({ ...Object.fromEntries(fields.filter((field) => field in row).map((field) => [field, row[field]])), assignee: null, dependencies: [], source_issue: null }));
      fixture.bytes += JSON.stringify(tasks).length;
      // The groups are paged with the same range: a later page holds none of this one group.
      return Promise.resolve({ data: [{ tasks, groups: fixture.groupRows ? fixture.groupRows.slice(fixture.from, fixture.from + 1000) : fixture.from === 0 ? [{ id: 'g' }] : [], orders: [] }], error: null }).then(resolve);
    }
    return Promise.resolve({ data: [{ tasks: [{ id: 't', assignee: null, source_issue: { incident_id: 'i1' } }, { id: 'u', assignee: null, source_issue: null }], groups: [{ id: 'empty-group' }], orders: [] }], error: null }).then(resolve);
  };
  return { reads, builder, fixture, from: vi.fn(() => builder) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { listProjectTaskTab } from './projectTaskTab';
it('reads tasks and empty groups once when work-order RLS returns no embedded rows', async () => {
  const result = await listProjectTaskTab('p');
  expect(h.reads).toHaveBeenCalledTimes(1);
  expect(h.from).toHaveBeenCalledWith('projects');
  expect(result.tasks.map((t) => t.id)).toEqual(['t', 'u']);
  expect(result.tasks[0]).not.toHaveProperty('source_issue');
  expect([...result.sourceIssues]).toEqual([['t', 'i1']]);
  expect(result.groups).toEqual([{ id: 'empty-group' }]);
  expect(result.orders).toEqual([]);
  expect(h.builder.select).toHaveBeenCalledWith(expect.not.stringContaining('!inner'));
});

it('requests an explicit task and group projection without wildcard columns', async () => {
  await listProjectTaskTab('p');
  const select = (h.builder.select as ReturnType<typeof vi.fn>).mock.lastCall?.[0] as string;
  expect(select).not.toMatch(/tasks!tasks_project_id_fkey\(\*/);
  expect(select).not.toMatch(/groups!task_groups_project_id_fkey\(\*/);
  expect(select).not.toMatch(/price|amount|value/i);
  expect(select).toContain('work_order_check'); // #3847: the task form opens from this read
});

it('keeps an archived child out of progress without losing its unarchive state', async () => {
  h.fixture.rows = [
    { id: 'parent', parent_task_id: null, archived_at: null },
    { id: 'child', parent_task_id: 'parent', archived_at: '2026-12-01T00:00:00Z' },
  ];
  try {
    const { tasks } = await listProjectTaskTab('p');
    expect(countedTasks(tasks).map((task) => task.id)).toEqual(['parent']);
    expect(tasks[1].archived_at).toBe('2026-12-01T00:00:00Z');
  } finally {
    h.fixture.rows = undefined;
  }
});

it('preserves 5000 synthetic rows and reduces their response', async () => {
  const rows = Array.from({ length: 5000 }, (_, i) => ({ id: `t${i}`, name: `Task ${i}`, status: 'To Do', crew_tool_report_id: `unused-${i}`, section_id: `unused-${i}`, source_updated_at: '2026-12-01T00:00:00Z' }));
  h.fixture.rows = rows;
  h.fixture.bytes = 0;
  const result = await listProjectTaskTab('p');
  expect(result.tasks.map((task) => [task.id, task.name, task.status])).toEqual(rows.map((row) => [row.id, row.name, row.status]));
  expect(result.groups).toEqual([{ id: 'g' }]);
  expect(result.orders).toEqual([]);
  const baseline = rows.map((row) => ({ ...row, assignee: null, dependencies: [], source_issue: null }));
  expect(h.fixture.bytes).toBeLessThan(JSON.stringify(baseline).length);
  h.fixture.rows = undefined;
});

it('exposes only the selected task columns to project tab consumers', () => {
  type TabTask = Awaited<ReturnType<typeof listProjectTaskTab>>['tasks'][number];
  type Missing = 'crew_tool_report_id' | 'section_id' | 'source_updated_at';
  expectTypeOf<Extract<keyof TabTask, Missing>>().toBeNever();
  expectTypeOf<TabTask['archived_at']>().toEqualTypeOf<string | null>();
});

it('keeps full task reads assignable to database rows and excludes tab results', () => {
  expectTypeOf<TaskWithRefs>().toExtend<TaskRow>();
  expectTypeOf<ProjectTabTask>().not.toExtend<TaskRow>();
});

it('reads every task group past 1000 (row n+1), not the first 500', async () => {
  const groupRows = Array.from({ length: 1005 }, (_, i) => ({ id: `g${i}` }));
  h.fixture.rows = [{ id: 't1', parent_task_id: null, archived_at: null }];
  h.fixture.groupRows = groupRows;
  try {
    const { groups } = await listProjectTaskTab('p');
    expect(groups).toHaveLength(1005);
    expect(groups.at(-1)).toEqual({ id: 'g1004' });
  } finally {
    h.fixture.rows = undefined;
    h.fixture.groupRows = undefined;
  }
});
