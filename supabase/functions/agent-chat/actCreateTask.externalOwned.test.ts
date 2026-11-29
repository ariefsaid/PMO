import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actAction } from './actAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const request = { name: 'create_task', args: { project: PROJECT, name: 'Pour slab' } };

function ctx(rpc: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }, calls: string[] = []) {
  return {
    role: 'Engineer',
    featureSwitches: {},
    supabase: {
      rpc: (fn: string, args: Record<string, unknown>) => { calls.push(fn); return Promise.resolve(rpc(fn, args)); },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Tower A' }, error: null }) }) }) }),
    },
  } as unknown as DeputyContext;
}

Deno.test('AC-ACG-029 create_task is refused with a pointer to the app when the project tasks are mastered externally', async () => {
  const seen: Array<Record<string, unknown>> = [];
  const prepared = await actAction.prepare!(request, ctx((_fn, args) => { seen.push(args); return { data: true, error: null }; }));
  assertEquals(prepared.ok, false);
  if (!prepared.ok) assertEquals(String((prepared.error as { error: string }).error).includes('in the app'), true);
  assertEquals(seen, [{ p_project_id: PROJECT }]);
});

Deno.test('AC-ACG-029 create_task is proposed when the project tasks are PMO-owned', async () => {
  const calls: string[] = [];
  const prepared = await actAction.prepare!(request, ctx(() => ({ data: false, error: null }), calls));
  assertEquals(prepared.ok, true);
  assertEquals(calls, ['task_domain_externally_owned']);
});

Deno.test('AC-ACG-029 create_task fails closed when ownership cannot be verified', async () => {
  const prepared = await actAction.prepare!(request, ctx(() => ({ data: null, error: { message: 'boom' } })));
  assertEquals(prepared.ok, false);
});
