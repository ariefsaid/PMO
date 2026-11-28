import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actionVisible, entityVisible } from './visible.ts';
import type { CatalogAction, CatalogEntity } from './types.ts';

Deno.test('AC-ACG-008/012 filters plans and role hints while null switches fail open', () => {
  const entity = { planKey: 'stock', readRoles: ['Engineer'] } as CatalogEntity;
  const action = { planKey: 'stock', roles: ['Engineer'] } as CatalogAction;
  for (const visible of [() => entityVisible(entity, { role: 'Engineer', switches: { stock: false } }), () => actionVisible(action, { role: 'Engineer', switches: { stock: false } }), () => entityVisible(entity, { role: 'Finance', switches: null }), () => actionVisible(action, { role: 'Finance', switches: null })]) assertEquals(visible(), false);
  assertEquals(entityVisible(entity, { role: 'Engineer', switches: null }), true);
  assertEquals(actionVisible(action, { role: 'Engineer', switches: null }), true);
});
