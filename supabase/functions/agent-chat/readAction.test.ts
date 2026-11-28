import { readAction } from './readAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

Deno.test('AC-ACG-018 unknown entity suggests visible records without querying rows', async () => {
  let calls = 0;
  const ctx = { role: 'Engineer', featureSwitches: null, supabase: { from() { calls++; throw new Error('unexpected read'); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'project' }, ctx) as { error?: string; suggestions?: string[]; rows?: unknown[] };
  if (!result.error || !result.suggestions?.includes('projects') || result.suggestions.length > 3 || result.rows || calls) throw new Error(`expected bounded suggestions and no read: ${JSON.stringify(result)}`);
});

Deno.test('AC-ACG-019 hidden entity is refused and never suggests itself', async () => {
  let calls = 0;
  const ctx = { role: 'Engineer', featureSwitches: { stock: false }, supabase: { from() { calls++; throw new Error('unexpected read'); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'stock_on_hand' }, ctx) as { error?: string; suggestions?: string[] };
  if (!result.error || !result.suggestions || result.suggestions.includes('stock_on_hand') || calls) throw new Error(`hidden entity was not safely refused: ${JSON.stringify(result)}`);
});
