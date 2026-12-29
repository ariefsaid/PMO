import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const result = { value: { data: [] as unknown, error: null as unknown } };
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'order', 'limit', 'range', 'eq', 'single'] as const) builder[k] = (...a: unknown[]) => { calls.push([k, a]); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const rpc = vi.fn(() => Promise.resolve(result.value));
  return { calls, result, rpc, from: vi.fn(() => builder) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import { saveTaskTemplateIfUnchanged, archiveTaskTemplateIfUnchanged, applyTaskTemplate, archiveTaskTemplate, getTaskTemplate, listTaskTemplates, saveTaskTemplate, searchTaskTemplatePickerOptions, searchTemplateRecords, templateProblem, type TaskTemplateInput } from './taskTemplates';
import type { supabase } from '@/src/lib/supabase/client';
import { setHidePricesActive } from '@/src/lib/priceReadPath';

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

  it('sends the original detail to protected changes and preserves conflicts', async () => {
    const before = { ...input, id: 'original-id', archivedAt: null };
    h.result.value = { data: 'original-id', error: null };
    await saveTaskTemplateIfUnchanged(before, { ...input, name: 'Changed' });
    expect(h.rpc).toHaveBeenCalledWith('set_task_template_if_unchanged', expect.objectContaining({ p_before: before, p_payload: expect.objectContaining({ name: 'Changed' }) }));
    await archiveTaskTemplateIfUnchanged(before);
    expect(h.rpc).toHaveBeenLastCalledWith('archive_task_template_if_unchanged', { p_before: before });
    h.result.value = { data: null, error: { message: 'TTPL_CONFLICT: the template has changed', code: '40001' } };
    await expect(saveTaskTemplateIfUnchanged(before, input)).rejects.toMatchObject({ code: '40001' });
    await expect(archiveTaskTemplateIfUnchanged(before)).rejects.toMatchObject({ code: '40001' });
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

describe('task template picker reads (#3551)', () => {
  type Row = Record<string, string | null | { count: number }[]>;
  function matchesLike(value: string, pattern: string): boolean {
    const regex = pattern.replace(/\\(.)|([%_])|(.)/gs, (_match, escaped, wildcard, literal) => {
      if (wildcard === '%') return '.*';
      if (wildcard === '_') return '.';
      return (escaped ?? literal).replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
    });
    return new RegExp('^' + regex + '$', 'is').test(value);
  }

  function source(tables: Record<string, Row[]>) {
    const ranges = vi.fn();
    const filters = vi.fn();
    const from = vi.fn((table: string) => {
      let rows = [...(tables[table] ?? [])];
      const orders: { field: string; ascending: boolean }[] = [];
      const q = {
        select: () => q,
        eq: (field: string, value: string) => { rows = rows.filter((row) => row[field] === value); return q; },
        is: (field: string, value: null) => { rows = rows.filter((row) => row[field] === value); return q; },
        ilike: (field: string, pattern: string) => {
          filters(pattern);
          rows = rows.filter((row) => matchesLike(String(row[field]), pattern));
          return q;
        },
        or: (filter: string) => {
          filters(filter);
          const expressions = [...filter.matchAll(/(\w+)\.ilike\."((?:\\.|[^"\\])*)"/g)];
          // The quoted PostgREST argument consumes its escapes before PostgreSQL interprets LIKE escapes.
          rows = rows.filter((row) => expressions.some(([, field, pattern]) =>
            matchesLike(String(row[field]), pattern.replace(/\\(.)/g, '$1'))));
          return q;
        },
        gte: (field: string, value: string) => { rows = rows.filter((row) => String(row[field]) >= value); return q; },
        lt: (field: string, value: string) => { rows = rows.filter((row) => String(row[field]) < value); return q; },
        order: (field: string, { ascending }: { ascending: boolean }) => { orders.push({ field, ascending }); return q; },
        single: () => Promise.resolve({ data: rows[0], error: rows.length === 1 ? null : { message: 'Project unavailable' } }),
        range: (start: number, end: number) => {
          ranges(table, start, end, orders);
          rows.sort((a, b) => {
            for (const { field, ascending } of orders) {
              const cmp = String(a[field]).localeCompare(String(b[field]));
              if (cmp) return ascending ? cmp : -cmp;
            }
            return 0;
          });
          return Promise.resolve({ data: rows.slice(start, end + 1), error: null });
        },
      };
      return q;
    });
    return { client: { from } as unknown as typeof supabase, from, ranges, filters };
  }

  it('finds an active template beyond 500 by literal name and returns only 25 of 26 fetched rows', async () => {
    const active = { archived_at: null, record_type: 'work_order', auto_event: null, task_template_items: [{ count: 2 }] };
    const { client, ranges, filters } = source({ task_templates: [
      ...Array.from({ length: 501 }, (_, n) => ({ ...active, id: String(n), name: 'Access' })),
      { ...active, id: 'target', name: 'Zinc 50%_off' },
      { ...active, id: 'archived', name: 'Zinc 50%_off', archived_at: '2026-01-01' },
    ] });
    const first = await searchTaskTemplatePickerOptions({ query: '', offset: 0 }, client);
    expect(first.rows).toHaveLength(25);
    expect(first.hasMore).toBe(true);
    expect(ranges).toHaveBeenCalledWith('task_templates', 0, 25, [{ field: 'name', ascending: true }, { field: 'id', ascending: true }]);
    await expect(searchTaskTemplatePickerOptions({ query: ' 50%_off ', offset: 0 }, client))
      .resolves.toMatchObject({ rows: [{ id: 'target', name: 'Zinc 50%_off', taskCount: 2 }], hasMore: false });
    expect(filters).toHaveBeenCalledWith('%50\\%\\_off%');
  });

  it('finds a late work order by number or title within its project and record type', async () => {
    const workOrder = { title: 'Pipe rack', project_id: 'p', responsible_person_id: 'owner' };
    const { client, from, ranges, filters } = source({
      projects: [{ id: 'p', project_manager_id: 'manager' }],
      work_orders: [
        ...Array.from({ length: 501 }, (_, n) => ({ ...workOrder, id: String(n), wo_number: 'WO-' + n, created_at: '2026-12-16' })),
        { ...workOrder, id: 'target', wo_number: 'WO-600', title: 'Lift, 50%_off', created_at: '2025-01-01' },
        { ...workOrder, id: 'nearby', wo_number: 'WO-601', title: 'Lift, 50Xaoff', created_at: '2025-01-01' },
        { ...workOrder, id: 'other', project_id: 'q', wo_number: 'WO-600', title: 'Lift, 50%_off' },
      ],
      procurements: [
        { id: 'purchase', project_id: 'p', code: 'WO-600', title: 'Lift, 50%_off' },
        { id: 'nearby-purchase', project_id: 'p', code: 'PR-601', title: 'Lift, 50Xaoff' },
      ],
    });
    const search = (query: string, offset = 0) => searchTemplateRecords({ projectId: 'p', recordType: 'work_order', query, offset }, client);
    const first = await search('');
    const next = await search('', 25);
    expect(first.rows).toHaveLength(25);
    expect(next.rows).toHaveLength(25);
    expect(next.rows.every((r) => !first.rows.some((f) => f.id === r.id))).toBe(true);
    expect(ranges).toHaveBeenCalledWith('work_orders', 25, 50, [{ field: 'created_at', ascending: false }, { field: 'id', ascending: false }]);
    for (const query of ['WO-600', ' Lift, 50%_off ']) {
      await expect(search(query)).resolves.toMatchObject({
        rows: [{ id: 'target', label: 'WO-600 · Lift, 50%_off', people: { project_manager: 'manager', responsible_person: 'owner' } }],
        hasMore: false,
      });
    }
    expect(filters).toHaveBeenCalledWith('wo_number.ilike."%Lift, 50\\\\%\\\\_off%",title.ilike."%Lift, 50\\\\%\\\\_off%"');
    expect(from).not.toHaveBeenCalledWith('procurements');
    for (const query of ['WO-600', 'Lift, 50%_off']) {
      await expect(searchTemplateRecords({ projectId: 'p', recordType: 'purchase', query, offset: 0 }, client))
        .resolves.toMatchObject({ rows: [{ id: 'purchase', label: 'WO-600 · Lift, 50%_off' }], hasMore: false });
    }
  });

  it('reads purchases without their prices while the organisation hides prices, so the picker is not empty (#2789)', async () => {
    const purchase = { id: 'purchase', project_id: 'p', code: 'PR-1', title: 'Valves', requested_by_id: 'requester', created_at: '2026-12-16' };
    // The database refuses the table's rows to a person who may not see prices; the masked view serves them.
    const { client, from } = source({ projects: [{ id: 'p', project_manager_id: 'manager' }], procurements: [], procurements_masked: [purchase] });
    const search = () => searchTemplateRecords({ projectId: 'p', recordType: 'purchase', query: 'valve', offset: 0 }, client);
    setHidePricesActive(true);
    await expect(search()).resolves.toEqual({
      rows: [{ id: 'purchase', label: 'PR-1 · Valves', people: { requester: 'requester', project_manager: 'manager' }, dates: {} }], hasMore: false,
    });
    expect(from).not.toHaveBeenCalledWith('procurements');
    setHidePricesActive(false);
    await expect(search()).resolves.toEqual({ rows: [], hasMore: false });
    expect(from).toHaveBeenLastCalledWith('procurements');
  });

  it('pages non-withdrawn claims on the searched day and handles an invalid date as no match', async () => {
    const claim = { created_by: 'creator', project_id: 'p', withdrawn_at: null };
    const { client } = source({
      projects: [{ id: 'p', project_manager_id: 'manager' }],
      progress_claims: [
        ...Array.from({ length: 26 }, (_, n) => ({ ...claim, id: String(n), created_at: '2026-12-16T13:00:00Z' })),
        { ...claim, id: 'out', created_at: '2026-12-17T00:00:00Z' },
        { ...claim, id: 'withdrawn', created_at: '2026-12-16T13:01:00Z', withdrawn_at: '2026-12-16' },
        { ...claim, id: 'other', created_at: '2026-12-16T13:01:00Z', project_id: 'q' },
      ],
    });
    const input = { projectId: 'p', recordType: 'claim' as const, query: '2026-12-16', offset: 0 };
    const first = await searchTemplateRecords(input, client);
    expect(first.rows).toHaveLength(25);
    expect(first.hasMore).toBe(true);
    const next = await searchTemplateRecords({ ...input, offset: 25 }, client);
    expect(next.rows).toHaveLength(1);
    expect([...first.rows, ...next.rows].every((r) => /^\d+$/.test(r.id))).toBe(true);
    expect(next.hasMore).toBe(false);
    await expect(searchTemplateRecords({ ...input, query: '2026-13-16' }, client)).resolves.toEqual({ rows: [], hasMore: false });
  });
});
