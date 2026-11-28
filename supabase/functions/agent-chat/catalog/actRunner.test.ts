import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { buildPayload } from './actRunner.ts';
import type { CatalogAction } from './types.ts';

Deno.test('AC-ACG-023 fixed values win, undeclared input is dropped, approval id is included', () => {
  const action = { args: [{ name: 'destination', param: 'p_to' }], fixed: { p_to: 'Submitted' }, clientRequestParam: 'p_request' } as unknown as CatalogAction;
  assertEquals(buildPayload(action, { destination: 'Approved', ignored: true }, 'id'), { p_to: 'Submitted', p_request: 'id' });
});

Deno.test('AC-ACG-030 groups scalar model arguments into a JSON header', () => {
  const action = { name: 'example', args: [{ name: 'project', param: 'project_id', type: 'uuid' }, { name: 'note', type: 'string' }], payload: [{ param: 'p_header', from: ['project', 'note'] }], fixed: {} } as unknown as CatalogAction;
  assertEquals(buildPayload(action, { project: 'project', note: 'hello', ignored: true }, 'request'), { p_header: { project_id: 'project', note: 'hello' } });
});

Deno.test('AC-ACG-030 builds header and items with an approval id', () => {
  const action = { name: 'example', args: [{ name: 'project', param: 'project_id', type: 'uuid' }, { name: 'items', type: 'array' }], payload: [{ param: 'p_header', from: ['project'] }, { param: 'p_items', from: ['items'] }], clientRequestParam: 'p_client_request_id', fixed: {} } as unknown as CatalogAction;
  assertEquals(buildPayload(action, { project: 'project', items: [{ quantity: 2 }] }, 'request'), { p_header: { project_id: 'project' }, p_items: [{ quantity: 2 }], p_client_request_id: 'request' });
});
