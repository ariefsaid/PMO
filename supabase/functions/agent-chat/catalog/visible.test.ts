/**
 * AC-ACG-008/012 — the one visibility filter for the catalog (FR-ACG-060).
 *
 * Binding rule: this suite imports the SHIPPED module; no dependency injection is added to
 * production code. The fixtures are ordinary `CatalogEntity`/`CatalogAction` values.
 */
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actionVisible, entityVisible, visibleActions, visibleEntities } from './visible.ts';
import type { Catalog, CatalogAction, CatalogEntity } from './types.ts';

const entity = (key: string, extra: Partial<CatalogEntity> = {}): CatalogEntity => ({
  key,
  kind: 'table',
  table: key,
  description: { en: key, id: key },
  aliases: [],
  columns: [],
  money: false,
  wave: 1,
  ...extra,
});

const action = (name: string, extra: Partial<CatalogAction> = {}): CatalogAction => ({
  name,
  kind: 'rpc',
  target: `${name}_rpc`,
  fixed: {},
  args: [],
  description: { en: name, id: name },
  aliases: [],
  summary: { en: name, id: name },
  job: 'test',
  group: 'everyone',
  ...extra,
});

const catalog: Catalog = {
  version: 'test',
  entities: [
    entity('projects'),
    entity('stock_items', { planKey: 'stock' }),
    entity('payments', { planKey: 'procurement', readRoles: ['Admin', 'Executive', 'Project Manager', 'Finance'] }),
  ],
  actions: [action('query_stock', { planKey: 'stock' }), action('update_task_status')],
  terms: [],
};

const PM = { role: 'Project Manager', switches: { stock: false } };

Deno.test('AC-ACG-008 a plan key that is off hides its entities and actions', () => {
  const visible = visibleEntities(catalog, PM).map((e) => e.key);
  assertEquals(visible.includes('stock_items'), false, 'stock off hides stock_items');
  assertEquals(visible.includes('projects'), true, 'core entities stay');
  assertEquals(visible.includes('payments'), true, 'an unrelated key stays on');
  assertEquals(visibleActions(catalog, PM).map((a) => a.name), ['update_task_status']);
});

Deno.test('AC-ACG-008 a plan key that is on returns them again', () => {
  const ctx = { role: 'Project Manager', switches: { stock: true } };
  assertEquals(visibleEntities(catalog, ctx).map((e) => e.key).includes('stock_items'), true);
  assertEquals(visibleActions(catalog, ctx).map((a) => a.name), ['query_stock', 'update_task_status']);
});

Deno.test('AC-ACG-012 a role hint outside the list hides the entry; the hint is not the authority for absence', () => {
  assertEquals(entityVisible(catalog.entities[2], { role: 'Engineer', switches: {} }), false);
  assertEquals(entityVisible(catalog.entities[2], { role: 'Finance', switches: {} }), true);
  // An entry with no role hint is offered to every role, including an unknown one.
  assertEquals(entityVisible(catalog.entities[0], { role: null, switches: {} }), true);
  // …but a present hint with no role at all excludes it (the caller's role was not established).
  assertEquals(entityVisible(catalog.entities[2], { role: null, switches: {} }), false);
});

Deno.test('AC-ACG-008 an unresolved switch snapshot shows everything not role-excluded (reads fail open)', () => {
  const ctx = { role: 'Project Manager', switches: null };
  assertEquals(visibleEntities(catalog, ctx).map((e) => e.key), ['projects', 'stock_items', 'payments']);
  assertEquals(visibleActions(catalog, ctx).map((a) => a.name), ['query_stock', 'update_task_status']);
  assertEquals(entityVisible(catalog.entities[1], { role: 'Project Manager', switches: undefined }), true);
  // Only an explicit `false` is off.
  assertEquals(entityVisible(catalog.entities[1], { role: 'Project Manager', switches: {} }), true);
});

Deno.test('AC-ACG-012 an action role hint filters the same way as an entity hint', () => {
  const financeOnly = action('pay_invoice', { roles: ['Finance'] });
  assertEquals(actionVisible(financeOnly, { role: 'Engineer', switches: {} }), false);
  assertEquals(actionVisible(financeOnly, { role: 'Finance', switches: {} }), true);
});

import { BASE_ACTION_BY_NAME } from '../actionCatalog.ts';

Deno.test('AC-ACG-012 custom actions are hidden when their existing action is unavailable', () => {
  const action = { kind: 'custom', target: 'update_task_status' } as CatalogAction;
  const previous = BASE_ACTION_BY_NAME.get(action.target)!;
  BASE_ACTION_BY_NAME.delete(action.target);
  try { assertEquals(actionVisible(action, { role: 'Engineer', switches: null }), false); }
  finally { BASE_ACTION_BY_NAME.set(action.target, previous); }
});
