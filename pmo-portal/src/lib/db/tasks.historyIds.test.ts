import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'in', 'is', 'eq']) builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
  builder.limit = () => Promise.resolve({ data: [{ id: 't1', project_id: 'p1', name: 'Task' }], error: null });
  return { calls, builder };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: () => h.builder } }));
import { listTasksByIds } from './tasks';

it('restricts history task names to the requested IDs and project before transfer', async () => {
  const rows = await listTasksByIds(['t1', 't2'], 'p1');
  expect(rows.map((row) => row.id)).toEqual(['t1']);
  expect(h.calls).toContainEqual(['in', ['id', ['t1', 't2']]]);
  expect(h.calls).toContainEqual(['eq', ['project_id', 'p1']]);
  expect(h.calls).toContainEqual(['is', ['tombstoned_at', null]]);
});
