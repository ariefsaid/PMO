import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildPayload } from './actRunner.ts';
import type { CatalogAction } from './types.ts';

Deno.test('AC-ACG-023 fixed values win, undeclared input is dropped, approval id is included', () => {
  const action = { args: [{ name: 'destination', param: 'p_to' }], fixed: { p_to: 'Submitted' }, clientRequestParam: 'p_request' } as unknown as CatalogAction;
  assertEquals(buildPayload(action, { destination: 'Approved', ignored: true }, 'id'), { p_to: 'Submitted', p_request: 'id' });
});
