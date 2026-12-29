import { describe, it, expect, vi, beforeEach } from 'vitest';

// A flexible chainable mock of the supabase query builder (mirrors companies.test.ts).
// Each terminal call (the awaited one) resolves the queued result; we assert the recorded calls.
const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const calls = {
    from: [] as unknown[],
    select: [] as unknown[],
    eq: [] as unknown[],
    in: [] as unknown[],
    is: [] as unknown[],
    or: [] as unknown[],
    order: [] as unknown[],
    insert: [] as unknown[],
    update: [] as unknown[],
    match: [] as unknown[],
    delete: 0,
    single: 0,
    maybeSingle: 0,
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...args: unknown[]) => {
    if (name === 'delete' || name === 'single' || name === 'maybeSingle') {
      (calls[name] as number)++;
    } else {
      (calls[name] as unknown[]).push(args.length === 1 ? args[0] : args);
    }
    return builder;
  };
  builder.select = chain('select');
  builder.eq = chain('eq');
  builder.in = chain('in');
  builder.is = chain('is');
  builder.or = chain('or');
  builder.order = chain('order');
  builder.range = () => builder;
  builder.insert = chain('insert');
  builder.update = chain('update');
  builder.match = chain('match');
  builder.delete = chain('delete');
  builder.single = chain('single');
  builder.maybeSingle = chain('maybeSingle');
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });
  return { from, calls, result, builder };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

// External-dispatch mocks (OD-INT-9: the createTask/updateTask external branch). Hoisted so the
// top-level vi.mock can reference them; toggled per-test.
const ext = vi.hoisted(() => ({
  route: 'pmo' as 'pmo' | 'external',
  dispatch: vi.fn(async (_op: string, _record: unknown) => ({
    externalRecordId: 'cu-1',
    canonical: { id: 'new', name: 'X', status: 'To Do' },
  })),
}));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({
  routeTaskWrite: () => ext.route,
}));
vi.mock('@/src/lib/adapterSeam/dispatchClient', () => ({
  dispatchTaskCommand: (op: string, record: unknown) => ext.dispatch(op, record),
}));

import {
  listTasks,
  listTaskDueRows,
  listMyTasks,
  listOpenTasksByWorkOrder,
  listTasksByMeeting,
  getTask,
  createTask,
  updateTask,
  updateTaskStatus,
  deleteTask,
  archiveTask,
  unarchiveTask,
  addDependency,
  removeDependency,
  createTaskTree,
  PartialTreeError,
  type SubtaskDraft,
} from './tasks';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  h.from.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0;
    else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: [{ id: 't1' }], error: null };
  ext.route = 'pmo';
  ext.dispatch.mockReset();
  ext.dispatch.mockResolvedValue({ externalRecordId: 'cu-1', canonical: { id: 'new', name: 'X', status: 'To Do' } });
});

it('E01-REQ-09: task paging forwards cancellation to Supabase', async () => {
  const { signal } = new AbortController();
  const abortSignal = vi.fn(() => h.builder);
  h.builder.abortSignal = abortSignal;
  try {
    await listTasks('p1', { signal });
    expect(abortSignal).toHaveBeenCalledWith(signal);
  } finally {
    delete h.builder.abortSignal;
  }
});

it('E01-REQ-09: an abandoned task view starts no further page or overdue chunk', async () => {
  const controller = new AbortController();
  controller.abort();
  const { signal } = controller;
  for (const read of [
    () => listOpenTasksByWorkOrder('wo', signal),
    () => listTasksByMeeting('meeting', signal),
    () => listMyTasks('u1', undefined, signal),
    () => listTaskDueRows(['p1'], signal),
  ]) {
    await expect(read()).rejects.toMatchObject({ name: 'AbortError' });
  }
  expect(h.from).not.toHaveBeenCalled();
});

describe('task archive writes', () => {
  it('AC-CUA-097: archives and unarchives through the PMO DAL', async () => {
    await archiveTask('t1');
    expect(h.calls.update[0]).toEqual({ archived_at: expect.any(String) });
    await unarchiveTask('t1');
    expect(h.calls.update[1]).toEqual({ archived_at: null });
    expect(ext.dispatch).not.toHaveBeenCalled();
  });

  it('AC-CUA-098: refuses to attempt a PMO archive while tasks are externally owned', async () => {
    ext.route = 'external';
    await expect(archiveTask('t1')).rejects.toMatchObject({ code: 'external-owned' });
    await expect(unarchiveTask('t1')).rejects.toMatchObject({ code: 'external-owned' });
    expect(h.from).not.toHaveBeenCalled();
    expect(ext.dispatch).not.toHaveBeenCalled();
  });

  it('#534: a using-denied archive (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(archiveTask('t1')).rejects.toBeInstanceOf(AppError);
    await expect(archiveTask('t1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });

  it('#534: a using-denied unarchive (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(unarchiveTask('t1')).rejects.toBeInstanceOf(AppError);
    await expect(unarchiveTask('t1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-TASK-001 listTasks (per-project, with assignee + deps)', () => {
  it('returns all 1,000 project tasks without an empty follow-up read', async () => {
    const rows = Array.from({ length: 1000 }, (_, n) => ({ id: `task-${n}`, name: `Task ${n}` }));
    let reads = 0;
    let includeCount = false;
    const q: Record<string, unknown> = {};
    q.select = (_columns: string, options?: { count?: string }) => { includeCount = options?.count === 'exact'; return q; };
    for (const method of ['eq', 'is', 'order']) q[method] = () => q;
    q.range = (from: number) => {
      reads += 1;
      q.then = (resolve: (value: unknown) => unknown) => resolve({ data: from === 0 ? rows : [], count: includeCount ? 1000 : null, error: null });
      return q;
    };
    h.from.mockImplementationOnce(() => q).mockImplementationOnce(() => q).mockImplementationOnce(() => q);
    try {
      const result = await listTasks('p1');
      expect(result).toHaveLength(1000);
      expect(result[999].name).toBe('Task 999');
      expect(reads).toBe(1);
    } finally {
      h.from.mockReset();
      h.from.mockImplementation((table: string) => { h.calls.from.push(table); return h.builder; });
    }
  });
  it('AC-TASK-001: selects tasks for one project, never sends org_id, ordered by created_at', async () => {
    h.result.value = {
      data: [
        {
          id: 't1',
          project_id: 'p1',
          name: 'Survey site',
          status: 'To Do',
          assignee_id: 'u1',
          assignee: { id: 'u1', full_name: 'Dana Eng' },
          dependencies: [],
        },
      ],
      error: null,
    };
    const result = await listTasks('p1');
    expect(h.calls.from).toEqual(['tasks']);
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
    expect(result[0].name).toBe('Survey site');
    expect(result[0].assignee?.full_name).toBe('Dana Eng');
  });

  it('AC-TASK-001: returns [] when supabase returns null data', async () => {
    h.result.value = { data: null, error: null };
    await expect(listTasks('p1')).resolves.toEqual([]);
  });

  it('AC-TASK-001: throws AppError preserving the PG code on a read error', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(listTasks('p1')).rejects.toMatchObject({ message: 'denied', code: '42501' });
    await expect(listTasks('p1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('listTasks for one task page (#3757)', () => {
  it('asks for the subtasks and the named tasks only', async () => {
    h.result.value = { data: [], error: null };
    h.calls.or.length = 0;
    await listTasks('p1', { relatedTo: { taskId: 't1', ids: ['d1', 'd2'] } });
    await listTasks('p1', { relatedTo: { taskId: 't1', ids: [] } });
    expect(h.calls.or).toEqual(['parent_task_id.eq.t1,id.in.(d1,d2)', 'parent_task_id.eq.t1']);
  });
});

describe('AC-TASK-002 getTask', () => {
  it('AC-TASK-002: selects a single task by id, no org_id', async () => {
    h.result.value = { data: { id: 't1', name: 'Survey', status: 'To Do' }, error: null };
    const row = await getTask('t1');
    expect(h.calls.from).toEqual(['tasks']);
    expect(h.calls.eq).toContainEqual(['id', 't1']);
    expect(h.calls.maybeSingle).toBe(1);
    expect(row?.name).toBe('Survey');
  });

  it('AC-TASK-002: returns null when no row found', async () => {
    h.result.value = { data: null, error: null };
    await expect(getTask('missing')).resolves.toBeNull();
  });
});

describe('AC-TASK-003 createTask', () => {
  it('AC-TASK-003: inserts project_id/name/status/assignee/dates, NEVER org_id, returns the new row', async () => {
    h.result.value = { data: { id: 'new', name: 'Mobilise', status: 'To Do' }, error: null };
    const row = await createTask({
      project_id: 'p1',
      name: 'Mobilise',
      status: 'To Do',
      assignee_id: 'u1',
      start_date: '2026-06-10',
      end_date: '2026-06-20',
    });
    expect(h.calls.from).toEqual(['tasks']);
    expect(h.calls.insert).toEqual([
      {
        project_id: 'p1',
        name: 'Mobilise',
        status: 'To Do',
        assignee_id: 'u1',
        start_date: '2026-06-10',
        end_date: '2026-06-20',
        milestone_id: null,
        parent_task_id: null,
        description: null, // OD-INT-9
        priority: null, // OD-INT-9
        meeting_id: null, // #526 (0206): the /action seam — null for an ordinary project task
      },
    ]);
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(h.calls.single).toBe(1);
    expect(row.id).toBe('new');
  });

  it('AC-TASK-003: normalises empty assignee/dates to null', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({ project_id: 'p1', name: 'X', status: 'To Do', assignee_id: null });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.assignee_id).toBeNull();
    expect(insert.start_date).toBeNull();
    expect(insert.end_date).toBeNull();
  });

  it('AC-TASK-003: throws AppError preserving code 42501 when RLS denies the insert', async () => {
    h.result.value = { data: null, error: { message: 'new row violates RLS', code: '42501' } };
    await expect(
      createTask({ project_id: 'p1', name: 'X', status: 'To Do', assignee_id: null }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  // ── OD-INT-9: parent_task_id threading (PMO-direct branch only; ClickUp mapping is a separate issue). ──
  it('AC-TASK-003: threads parent_task_id into the insert (subtask of a top-level task)', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({
      project_id: 'p1',
      name: 'Sub',
      status: 'To Do',
      assignee_id: null,
      parent_task_id: 'parent-t',
    });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.parent_task_id).toBe('parent-t');
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
  });

  it('AC-TASK-003: defaults parent_task_id to null when not supplied (top-level task)', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({ project_id: 'p1', name: 'Top', status: 'To Do', assignee_id: null });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.parent_task_id).toBeNull();
  });

  // ── #526 (0206): the /action seam — a meeting-born task carries meeting_id, and may be
  //    project-less (DD-TASK-1 / 0199 made project_id nullable). ──
  it('#526: listTasksByMeeting filters on meeting_id, excludes tombstones, keeps the joined shape', async () => {
    h.result.value = {
      data: [{ id: 't1', name: 'A', assignee: null, dependencies: null }],
      error: null,
    };
    const rows = await listTasksByMeeting('m1');
    expect(h.calls.eq).toContainEqual(['meeting_id', 'm1']);
    expect(h.calls.is).toContainEqual(['tombstoned_at', null]);
    expect(rows[0].dependencies).toEqual([]);
  });

  it('threads meeting_id into the insert, with a NULL project (a project-less action item)', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({
      project_id: null,
      name: 'Order the flange samples',
      status: 'To Do',
      assignee_id: null,
      meeting_id: 'm1',
    });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.meeting_id).toBe('m1');
    expect(insert.project_id).toBeNull();
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
  });
});

describe('AC-TASK-004 updateTask (structure)', () => {
  it('AC-TASK-004: updates name/assignee/dates/status by id, NEVER org_id/project_id', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', {
      name: 'Renamed',
      assignee_id: 'u2',
      status: 'In Progress',
      start_date: '2026-06-11',
      end_date: null,
    });
    expect(h.calls.from).toEqual(['tasks']);
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toMatchObject({
      name: 'Renamed',
      assignee_id: 'u2',
      status: 'In Progress',
      start_date: '2026-06-11',
      end_date: null,
    });
    expect(patch).not.toHaveProperty('org_id');
    expect(patch).not.toHaveProperty('project_id');
    expect(h.calls.eq).toContainEqual(['id', 't1']);
  });

  it('AC-TASK-004: throws AppError with code on a denied update', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(updateTask('t1', { name: 'Y' })).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied update (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    // A `using`-denied RLS UPDATE hides the row rather than erroring: PostgREST returns
    // `{ data: [], error: null }`. Before #534 this resolved silently ("Saved"); the write
    // was ATTEMPTED (the .update() call below proves that) but never landed — the throw here
    // is what stops the caller from reporting the row as changed when it was not.
    h.result.value = { data: [], error: null };
    await expect(updateTask('t1', { name: 'Y' })).rejects.toBeInstanceOf(AppError);
    await expect(updateTask('t1', { name: 'Y' })).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });

  it('AC-TASK-004: milestone_id present in patch is threaded into the DB update (edit-to-reassign)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { milestone_id: 'm2' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toHaveProperty('milestone_id', 'm2');
    expect(patch).not.toHaveProperty('org_id');
    expect(patch).not.toHaveProperty('project_id');
  });

  it('AC-TASK-004: milestone_id: null in patch explicitly clears the milestone (ungroup)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { milestone_id: null });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toHaveProperty('milestone_id', null);
  });

  it('AC-TASK-004: omitting milestone_id from patch leaves milestone_id untouched (absent key not sent)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { name: 'Only rename' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('milestone_id');
  });

  // ── OD-INT-9: parent_task_id threading (PMO-direct branch only; ClickUp mapping is a separate issue). ──
  it('AC-TASK-004: parent_task_id present in patch is threaded into the DB update', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { parent_task_id: 'parent-t' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toHaveProperty('parent_task_id', 'parent-t');
    expect(patch).not.toHaveProperty('org_id');
    expect(patch).not.toHaveProperty('project_id');
  });

  it('AC-TASK-004: parent_task_id: null in patch explicitly clears the parent (subtask → top-level)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { parent_task_id: null });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toHaveProperty('parent_task_id', null);
  });

  it('AC-TASK-004: omitting parent_task_id from patch leaves it untouched (absent key not sent)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { name: 'Only rename' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('parent_task_id');
  });
});

describe('AC-TASK-005 updateTaskStatus (the column-pinned own-task path)', () => {
  it('AC-TASK-005: updates ONLY the status column by id (never any structure column)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTaskStatus('t1', 'Done');
    expect(h.calls.from).toEqual(['tasks']);
    const patch = h.calls.update[0] as Record<string, unknown>;
    // Status-only: exactly one key, and it is `status`.
    expect(Object.keys(patch)).toEqual(['status']);
    expect(patch.status).toBe('Done');
    expect(h.calls.eq).toContainEqual(['id', 't1']);
  });

  it('AC-TASK-005: surfaces an RLS denial (Engineer not own task) as AppError code 42501', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(updateTaskStatus('t1', 'Done')).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied status update (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(updateTaskStatus('t1', 'Done')).rejects.toBeInstanceOf(AppError);
    await expect(updateTaskStatus('t1', 'Done')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-TASK-006 deleteTask', () => {
  it('AC-TASK-006: deletes by id, NEVER org_id', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await deleteTask('t1');
    expect(h.calls.from).toEqual(['tasks']);
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 't1']);
    expect(JSON.stringify(h.calls.eq)).not.toContain('org_id');
  });

  it('AC-TASK-006: throws AppError with code 42501 when RLS denies the delete', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(deleteTask('t1')).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied delete (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(deleteTask('t1')).rejects.toBeInstanceOf(AppError);
    await expect(deleteTask('t1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.delete).toBeGreaterThan(0);
  });
});

describe('AC-TASK-007 task dependencies add / remove', () => {
  it('AC-TASK-007: addDependency inserts (task_id, depends_on_id), NEVER org_id', async () => {
    h.result.value = { data: null, error: null };
    await addDependency('t2', 't1');
    expect(h.calls.from).toEqual(['task_dependencies']);
    expect(h.calls.insert).toEqual([{ task_id: 't2', depends_on_id: 't1' }]);
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
  });

  it('AC-TASK-007: removeDependency deletes the matching (task_id, depends_on_id) pair', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await removeDependency('t2', 't1');
    expect(h.calls.from).toEqual(['task_dependencies']);
    expect(h.calls.delete).toBe(1);
    expect(h.calls.match).toContainEqual({ task_id: 't2', depends_on_id: 't1' });
  });

  it('AC-TASK-007: addDependency surfaces the self/duplicate guard as AppError (code preserved)', async () => {
    h.result.value = { data: null, error: { message: 'duplicate key', code: '23505' } };
    await expect(addDependency('t1', 't1')).rejects.toMatchObject({ code: '23505' });
  });

  it('#534: a using-denied removeDependency (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(removeDependency('t2', 't1')).rejects.toBeInstanceOf(AppError);
    await expect(removeDependency('t2', 't1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.delete).toBeGreaterThan(0);
  });
});

// ── OD-INT-9: description + priority round-trip (DAL layer). ──────────────────────────────────────

describe('AC-TASK-003 createTask — description + priority (direct branch)', () => {
  it('OD-INT-9: threads description + priority into the insert when supplied', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({
      project_id: 'p1',
      name: 'Pour slab',
      status: 'To Do',
      assignee_id: null,
      description: '5m³, M30 mix.',
      priority: 'High',
    });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.description).toBe('5m³, M30 mix.');
    expect(insert.priority).toBe('High');
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
  });

  it('OD-INT-9: defaults description + priority to null when not supplied', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({ project_id: 'p1', name: 'Bare', status: 'To Do', assignee_id: null });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.description).toBeNull();
    expect(insert.priority).toBeNull();
  });

  it('OD-INT-9: an empty-string description normalises to null (no empty-string rows)', async () => {
    h.result.value = { data: { id: 'new' }, error: null };
    await createTask({ project_id: 'p1', name: 'X', status: 'To Do', assignee_id: null, description: '' });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.description).toBeNull();
  });
});

describe('AC-TASK-003 createTask — description + priority (external dispatch branch)', () => {
  it('OD-INT-9: forwards description + priority in the dispatch record (they DO map to ClickUp)', async () => {
    ext.route = 'external';
    await createTask({
      project_id: 'p1',
      name: 'Pour slab',
      status: 'To Do',
      assignee_id: null,
      description: '5m³, M30 mix.',
      priority: 'High',
    });
    expect(ext.dispatch).toHaveBeenCalledTimes(1);
    const [op, record] = ext.dispatch.mock.calls[0];
    expect(op).toBe('create');
    expect(record).toMatchObject({
      project_id: 'p1',
      name: 'Pour slab',
      status: 'To Do',
      description: '5m³, M30 mix.',
      priority: 'High',
    });
  });

  it('OD-INT-9: forwards null description/priority in the dispatch record when unset', async () => {
    ext.route = 'external';
    await createTask({ project_id: 'p1', name: 'Bare', status: 'To Do', assignee_id: null });
    const record = ext.dispatch.mock.calls[0][1] as Record<string, unknown>;
    expect(record.description).toBeNull();
    expect(record.priority).toBeNull();
  });

  it('DAL03-005: forwards the chosen milestone in the dispatch record so the mirror keeps the grouping', async () => {
    ext.route = 'external';
    await createTask({
      project_id: 'p1',
      name: 'X',
      status: 'To Do',
      assignee_id: null,
      milestone_id: 'm1',
      description: 'd',
      priority: 'Low',
    });
    const record = ext.dispatch.mock.calls[0][1] as Record<string, unknown>;
    expect(record.milestone_id).toBe('m1');
    expect(record.description).toBe('d');
    expect(record.priority).toBe('Low');
  });
});

describe('AC-TASK-004 updateTask — description + priority (direct branch)', () => {
  it('OD-INT-9: threads description + priority into the DB update when present in patch', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { description: 'Revised scope.', priority: 'Urgent' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch.description).toBe('Revised scope.');
    expect(patch.priority).toBe('Urgent');
    expect(patch).not.toHaveProperty('org_id');
    expect(patch).not.toHaveProperty('project_id');
  });

  it('OD-INT-9: description: null explicitly clears the description', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { description: null });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch.description).toBeNull();
  });

  it('OD-INT-9: priority: null explicitly clears the priority', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { priority: null });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch.priority).toBeNull();
  });

  it('OD-INT-9: omitting description/priority from patch leaves them untouched (absent key not sent)', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await updateTask('t1', { name: 'Only rename' });
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('description');
    expect(patch).not.toHaveProperty('priority');
  });
});

describe('AC-TASK-004 updateTask — description + priority (external dispatch branch)', () => {
  it('DAL03-005: forwards a re-parent (and an explicit promote-to-top-level) in the update dispatch record', async () => {
    ext.route = 'external';
    await updateTask('t1', { parent_task_id: 'parent-t' });
    expect(ext.dispatch.mock.calls[0][1]).toMatchObject({ id: 't1', parent_task_id: 'parent-t' });
    await updateTask('t1', { parent_task_id: null });
    expect(ext.dispatch.mock.calls[1][1]).toHaveProperty('parent_task_id', null);
  });

  it('DAL03-005: an update that does not mention the parent sends no parent_task_id', async () => {
    ext.route = 'external';
    await updateTask('t1', { name: 'Renamed' });
    expect(ext.dispatch.mock.calls[0][1]).not.toHaveProperty('parent_task_id');
  });

  it('OD-INT-9: forwards description + priority in the update dispatch record', async () => {
    ext.route = 'external';
    await updateTask('t1', { description: 'Revised.', priority: 'Urgent' });
    expect(ext.dispatch).toHaveBeenCalledTimes(1);
    const [op, record] = ext.dispatch.mock.calls[0];
    expect(op).toBe('update');
    expect(record).toMatchObject({ id: 't1', description: 'Revised.', priority: 'Urgent' });
  });

  it('OD-INT-9: null description/priority flow through to the update dispatch (clearable on ClickUp)', async () => {
    ext.route = 'external';
    await updateTask('t1', { description: null, priority: null });
    const record = ext.dispatch.mock.calls[0][1] as Record<string, unknown>;
    expect(record.description).toBeNull();
    expect(record.priority).toBeNull();
  });
});

// #2807: a task and its subtasks are saved together.
describe('createTaskTree', () => {
  const d = (name: string, children: SubtaskDraft[] = []): SubtaskDraft => ({ key: name, name, assigneeId: '', due: '', children });
  const root = { project_id: 'p1', name: 'Root', status: 'To Do' as const, assignee_id: null, milestone_id: 'm1' };
  const place = { project_id: 'p1', milestone_id: 'm1', task_group_id: 'g1' };

  it('AC-TREE-U04: a PMO-owned project gets ONE insert, parents before children, each subtask in its parent\'s phase and group', async () => {
    h.result.value = { data: null, error: null };
    await createTaskTree(root, null, [d('A'), d('B', [d('B1')])], place);
    expect(h.calls.insert).toHaveLength(1);
    const rows = h.calls.insert[0] as { id: string; name: string; parent_task_id: string | null; milestone_id: string; task_group_id?: string }[];
    expect(rows.map((r) => r.name)).toEqual(['Root', 'A', 'B', 'B1']);
    const id = Object.fromEntries(rows.map((r) => [r.name, r.id]));
    expect(rows.map((r) => r.parent_task_id)).toEqual([null, id.Root, id.Root, id.B]);
    expect(rows.slice(1).every((r) => r.milestone_id === 'm1' && r.task_group_id === 'g1')).toBe(true);
  });

  it('#3847: keeps the id the caller chose for the root, so a dependency can be added to it', async () => {
    h.result.value = { data: null, error: null };
    await createTaskTree({ ...root, id: 'chosen' }, null, [d('A')], place);
    const rows = h.calls.insert[0] as { id: string; parent_task_id: string | null }[];
    expect(rows[0].id).toBe('chosen');
    expect(rows[1].parent_task_id).toBe('chosen');
  });

  it('AC-TREE-U05: an externally-owned project writes parent first and reports how many landed when one fails', async () => {
    ext.route = 'external';
    ext.dispatch.mockResolvedValueOnce({ externalRecordId: 'x', canonical: { id: 'x', name: 'A', status: 'To Do' } }).mockRejectedValueOnce(new AppError('boom', '500'));
    const err = await createTaskTree(null, 'parent-1', [d('A'), d('B')], place).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PartialTreeError);
    expect(err).toMatchObject({ saved: 1, total: 2 });
    expect((ext.dispatch.mock.calls[0][1] as { parent_task_id: string }).parent_task_id).toBe('parent-1');
  });
});
