import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const result = { value: { data: [] as unknown, error: null as unknown } };
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'order', 'limit', 'eq', 'single'] as const) builder[k] = (...a: unknown[]) => { calls.push([k, a]); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const rpc = vi.fn(() => Promise.resolve(result.value));
  return { calls, result, rpc, from: vi.fn(() => builder) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import { applyTaskTemplate, archiveTaskTemplate, getTaskTemplate, listTaskTemplates, saveTaskTemplate, templateProblem, type TaskTemplateInput } from './taskTemplates';

beforeEach(() => { h.calls.length = 0; h.rpc.mockClear(); h.result.value = { data: [], error: null }; });

const input: TaskTemplateInput = {
  name: ' Mobilisation ', recordType: 'work_order', autoEvent: null,
  tasks: [
    { key: 'a', parentKey: null, name: 'Mobilise', description: null, owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', startOffsetDays: 0, durationDays: 2 }, dependsOn: [] },
    { key: 'b', parentKey: 'a', name: 'Permit', description: ' ', owner: { kind: 'job_role', jobRole: 'planner' }, timing: null, dependsOn: [] },
    { key: 'c', parentKey: null, name: 'Coat', description: 'Two coats', owner: { kind: 'none' }, timing: null, dependsOn: ['a'] },
  ],
};

describe('task templates data layer (#3194)', () => {
  it('lists templates with their task counts', async () => {
    h.result.value = { data: [{ id: 't', name: 'Checks', record_type: 'work_order', auto_event: 'work_order_captured', archived_at: null, task_template_items: [{ count: 3 }] }], error: null };
    expect(await listTaskTemplates()).toEqual([{ id: 't', name: 'Checks', recordType: 'work_order', autoEvent: 'work_order_captured', archivedAt: null, taskCount: 3 }]);
  });

  it('reads one template back as tasks in order, with parent, owner, timing and dependencies', async () => {
    h.result.value = { data: { id: 't', name: 'M', record_type: 'work_order', auto_event: null, archived_at: null, task_template_items: [
      { id: 'c', parent_item_id: null, position: 2, name: 'Coat', description: null, owner_kind: 'none', owner_field: null, owner_job_role: null, anchor: null, start_offset_days: null, duration_days: null, task_template_item_dependencies: [{ depends_on_item_id: 'a' }] },
      { id: 'a', parent_item_id: null, position: 1, name: 'Mobilise', description: null, owner_kind: 'job_role', owner_field: null, owner_job_role: 'planner', anchor: 'start', start_offset_days: 1, duration_days: 2, task_template_item_dependencies: [] },
    ] }, error: null };
    const t = await getTaskTemplate('t');
    expect(t.tasks.map((x) => x.key)).toEqual(['a', 'c']);
    expect(t.tasks[0]).toMatchObject({ owner: { kind: 'job_role', jobRole: 'planner' }, timing: { anchor: 'start', startOffsetDays: 1, durationDays: 2 } });
    expect(t.tasks[1].dependsOn).toEqual(['a']);
    expect(h.calls).toContainEqual(['eq', ['id', 't']]);
  });

  it('saves the whole template through set_task_template, trimmed, never org_id', async () => {
    h.result.value = { data: 'new-id', error: null };
    expect(await saveTaskTemplate(null, input)).toBe('new-id');
    expect(h.rpc).toHaveBeenCalledWith('set_task_template', { p_id: null, p_payload: {
      name: 'Mobilisation', record_type: 'work_order', auto_event: null, items: [
        { key: 'a', parent_key: null, name: 'Mobilise', description: null, owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', start_offset_days: 0, duration_days: 2 }, depends_on: [] },
        { key: 'b', parent_key: 'a', name: 'Permit', description: null, owner: { kind: 'job_role', job_role: 'planner' }, timing: null, depends_on: [] },
        { key: 'c', parent_key: null, name: 'Coat', description: 'Two coats', owner: { kind: 'none' }, timing: null, depends_on: ['a'] },
      ] } });
  });

  it('archives and applies through their functions; a refusal keeps its code', async () => {
    await archiveTaskTemplate('t');
    expect(h.rpc).toHaveBeenCalledWith('archive_task_template', { p_id: 't' });
    h.result.value = { data: { group_id: 'g', group_name: 'WO-1: M', tasks: 3, needs_owner: 1, no_dates: 2 }, error: null };
    expect(await applyTaskTemplate('t', 'wo')).toEqual({ groupId: 'g', groupName: 'WO-1: M', tasks: 3, needsOwner: 1, noDates: 2 });
    expect(h.rpc).toHaveBeenLastCalledWith('apply_task_template', { p_template: 't', p_record: 'wo' });
    h.result.value = { data: null, error: { message: 'TTPL_APPLIED: WO-1: M', code: '23505' } };
    await expect(applyTaskTemplate('t', 'wo')).rejects.toMatchObject({ code: '23505', message: 'TTPL_APPLIED: WO-1: M' });
  });

  it('names the line of a subtask of a subtask, a self or cyclic dependency', () => {
    expect(templateProblem(input)).toBeNull();
    const nested = { ...input, tasks: [...input.tasks, { ...input.tasks[2], key: 'd', parentKey: 'b', dependsOn: [] }] };
    expect(templateProblem(nested)).toEqual({ line: 4, rule: 'nested' });
    const self = { ...input, tasks: input.tasks.map((t) => (t.key === 'c' ? { ...t, dependsOn: ['c'] } : t)) };
    expect(templateProblem(self)).toEqual({ line: 3, rule: 'self' });
    const cycle = { ...input, tasks: input.tasks.map((t) => (t.key === 'a' ? { ...t, dependsOn: ['c'] } : t)) };
    expect(templateProblem(cycle)).toEqual({ line: 1, rule: 'cycle' });
  });
});
