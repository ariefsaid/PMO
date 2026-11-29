import { runRead } from './actions.ts';
import { entityVisible } from './catalog/entityVisible.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

for (const entity of CATALOG.entities.filter((item) => item.kind === 'table' && item.money)) {
  for (const role of ['Admin', 'Executive', 'Project Manager', 'Finance', 'Engineer']) {
    Deno.test(`AC-ACG-016 ${role} money read of ${entity.key}`, async () => {
      let calls = 0;
      const supabase = { from() { calls++; return { select() { return { limit() { return Promise.resolve({ data: [], error: null }); } }; } }; } };
      const ctx = { role, featureSwitches: null, supabase } as unknown as DeputyContext;
      const result = await runRead({ entity: entity.key }, ctx);
      // The entity's own role hint decides (the same rule `read` applies): a role outside it is refused before the DB.
      if (role === 'Engineer' || !entityVisible(entity, { role, switches: null })) {
        if (!('code' in result) || result.code !== 'NOT_AVAILABLE_FOR_ROLE' || calls !== 0) throw new Error(`expected refusal before DB: ${JSON.stringify(result)}, calls=${calls}`);
      } else if (calls !== 1 || !('rows' in result)) throw new Error(`expected allowed read: ${JSON.stringify(result)}, calls=${calls}`);
    });
  }
}

Deno.test('AC-ACG-016 payments and vendor invoices require money roles', async () => {
  for (const entity of ['payments', 'procurement_invoices']) {
    let calls = 0;
    const ctx = { role: 'Engineer', featureSwitches: null, supabase: { from() { calls++; throw new Error('unexpected DB read'); } } } as unknown as DeputyContext;
    const result = await runRead({ entity }, ctx);
    if (!('code' in result) || result.code !== 'NOT_AVAILABLE_FOR_ROLE' || calls !== 0) throw new Error(`${entity}: expected refusal before DB: ${JSON.stringify(result)}`);
  }
});
