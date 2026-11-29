import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actAction } from './actAction.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { CatalogAction } from './catalog/types.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { BASE_ACTION_BY_NAME } from './actionCatalog.ts';

Deno.test('FR-ACG-001 migrated task status delegates to the existing caller-scoped action', async () => {
  const action = { name: 'update_task_status', kind: 'custom', target: 'update_task_status', autoApprove: true, fixed: {}, args: [{ name: 'taskId', type: 'string', required: true }, { name: 'status', type: 'string', required: true }], summary: { en: 'Update task', id: 'Perbarui tugas' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  let writes = 0;
  const ctx = { supabase: { from: () => ({ update: () => ({ eq: () => ({ select: async () => { writes++; return { data: [{ id: 'task', status: 'Done' }], error: null }; } }) }) }) } } as unknown as DeputyContext;
  try {
    const request = { name: 'update_task_status', args: { taskId: 'task', status: 'Done' } };
    assertEquals(actAction.needsApproval!(request, ctx), false);
    assertEquals(await actAction.run(request, ctx), { taskId: 'task', status: 'Done' });
    assertEquals(writes, 1);
  } finally { CATALOG.actions.pop(); }
});

Deno.test('FR-ACG-001 prepared migrated actions preserve their own resolved payload and summary', async () => {
  const original = BASE_ACTION_BY_NAME.get('draft_invoice')!;
  const ctx = { role: 'Finance', featureSwitches: { sales_invoices: true } } as unknown as DeputyContext;
  const request = { name: 'draft_invoice', args: { workOrder: 'WO-1' } };
  BASE_ACTION_BY_NAME.set('draft_invoice', {
    ...original,
    prepare: async () => ({ ok: true, value: { kind: 'prepared' }, summary: 'Resolved draft' }),
    validatePrepared: (input) => (input as { kind?: string }).kind === 'prepared' ? { ok: true, value: input } : { ok: false, error: 'bad prepared payload' },
  });
  try {
    const prepared = await actAction.prepare!(request, ctx);
    assertEquals(prepared, { ok: true, value: { name: 'draft_invoice', args: { kind: 'prepared' } }, summary: 'Resolved draft' });
    if (prepared.ok) assertEquals(actAction.validatePrepared!(prepared.value).ok, true);
    assertEquals(actAction.validatePrepared!({ name: 'draft_invoice', args: { kind: 'bad' } }).ok, false);
  } finally { BASE_ACTION_BY_NAME.set('draft_invoice', original); }
});
