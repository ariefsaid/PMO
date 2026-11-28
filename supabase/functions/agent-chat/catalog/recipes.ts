import type { DeputyContext } from '../../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { makeWhatsOverdueAction } from '../overdue.ts';
import { queryStockAction } from '../stockRead.ts';
import type { CatalogEntity } from './types.ts';

export async function runRecipe(recipe: NonNullable<CatalogEntity['recipe']>, input: unknown, ctx: DeputyContext): Promise<unknown> {
  const filters = (input as { filter?: { column: string; op: string; value: unknown } | { column: string; op: string; value: unknown }[] }).filter;
  const list = filters === undefined ? [] : Array.isArray(filters) ? filters : [filters];
  const args: Record<string, unknown> = {};
  for (const filter of list) {
    if (!filter || filter.op !== 'eq' || !['project', 'item', 'warehouse'].includes(filter.column)) return { error: 'unsupported recipe filter' };
    args[filter.column] = filter.value;
  }
  if (recipe === 'overdue_work') {
    if ('project' in args) return { error: 'the overdue list covers all your projects; no project filter' };
    if (Object.keys(args).length) return { error: 'unsupported recipe filter' };
    return makeWhatsOverdueAction({ offerReminders: false }).run(args, ctx);
  }
  if ('project' in args) { args.projectId = args.project; delete args.project; }
  return queryStockAction.run({ ...args, topic: recipe === 'stock_on_hand' ? 'on_hand' : 'movements' }, ctx);
}
