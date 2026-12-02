import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const reads = vi.fn();
  const builder: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'is', 'order', 'range', 'limit']) builder[name] = vi.fn(() => builder);
  builder.then = (resolve: (value: unknown) => unknown) => {
    reads();
    return Promise.resolve({ data: [{ tasks: [{ id: 't', assignee: null, source_issue: { incident_id: 'i1' } }, { id: 'u', assignee: null, source_issue: null }], groups: [{ id: 'empty-group' }], orders: [] }], error: null }).then(resolve);
  };
  return { reads, builder, from: vi.fn(() => builder) };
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
