import { readAction, suggestEntities } from './readAction.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

Deno.test('AC-ACG-018 unknown entity suggests at most three visible records without querying rows', async () => {
  let calls = 0;
  const ctx = { role: 'Engineer', featureSwitches: null, supabase: { from() { calls++; throw new Error('unexpected read'); } } } as unknown as DeputyContext;
  const result = await readAction.run({ entity: 'projectz' }, ctx) as { error?: string; suggestions?: string[]; rows?: unknown[] };
  if (!result.error || !Array.isArray(result.suggestions) || result.suggestions.length > 3 || result.rows || calls) throw new Error('expected bounded suggestions and no read');
});

Deno.test('suggestion seam returns no records until search is available', () => {
  if (suggestEntities('projectz').length !== 0) throw new Error('expected no suggestions');
});
