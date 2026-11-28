import { readAction } from './readAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

Deno.test({ name: 'AC-ACG-020 stock on hand uses the stock recipe and keeps cost absent', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const calls: string[] = [];
  const ctx = { role: 'Engineer', featureSwitches: null, supabase: { rpc: (name: string) => { calls.push(name); return Promise.resolve({ data: [{ qty_on_hand: 2 }], error: null }); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'stock_on_hand' }, ctx);
  if (calls[0] !== 'get_stock_on_hand') throw new Error(`expected stock RPC, got ${JSON.stringify(result)}`);
  if (JSON.stringify(result).includes('unit_cost')) throw new Error('cost must be absent');
} });

Deno.test('overdue project filter is refused before reading', async () => {
  const ctx = { supabase: { from() { throw new Error('unexpected read'); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'overdue_work', filter: [{ column: 'project', op: 'eq', value: 'x' }] }, ctx) as { error?: string };
  if (result.error !== 'the overdue list covers all your projects; no project filter') throw new Error(`unexpected result ${JSON.stringify(result)}`);
});

Deno.test({ name: 'stock movements maps project to projectId', sanitizeOps: false, sanitizeResources: false, fn: async () => {
  let args: Record<string, unknown> = {};
  const ctx = { featureSwitches: null, supabase: { rpc: (_: string, a: Record<string, unknown>) => { args = a; return Promise.resolve({ data: [], error: null }); } } } as unknown as DeputyContext;
  const id = '15121000-0000-0000-0000-00000000100c';
  const result = await readAction.run({ entity: 'stock_movements', filter: [{ column: 'project', op: 'eq', value: id }] }, ctx);
  if (!Object.values(args).includes(id)) throw new Error(`project missing: ${JSON.stringify(result)} ${JSON.stringify(args)}`);
} });

Deno.test('unsupported recipe filters are rejected before reading', async () => {
  const ctx = { supabase: { from() { throw new Error('unexpected read'); } } } as unknown as DeputyContext;
  for (const filter of [ { column: 'item', op: 'in', value: ['x'] }, { column: 'status', op: 'eq', value: 'x' } ]) {
    const result = await readAction.run({ entity: 'stock_on_hand', filter: [filter] }, ctx) as { error?: string };
    if (result.error !== 'unsupported recipe filter') throw new Error(`unexpected result: ${JSON.stringify(result)}`);
  }
});

Deno.test('unfiltered overdue uses the existing handler error result', async () => {
  const ctx = { supabase: { from() { throw new Error('unavailable'); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'overdue_work' }, ctx) as { error?: string };
  if (result.error !== 'whats_overdue could not read the overdue items right now.') throw new Error(`unexpected result: ${JSON.stringify(result)}`);
});
