import { assertEquals } from 'jsr:@std/assert@1.0.0';
import { stepLabel } from './turnPresentation.ts';
import { CATALOG } from './catalog/catalog.generated.ts';

Deno.test('FR-ACG-083 find has a plain label in both languages', () => {
  assertEquals(stepLabel('find', { query: 'x' }), 'Searching the catalog');
  assertEquals(stepLabel('find', { query: 'x' }, 'id'), 'Mencari di katalog');
});

Deno.test('FR-ACG-083 read names the record type from the catalog description, in the user language', () => {
  const e = CATALOG.entities.find((x) => x.key === 'projects')!;
  assertEquals(stepLabel('read', { entity: 'projects' }), `Reading ${e.description.en.charAt(0).toLowerCase()}${e.description.en.slice(1)}`);
  assertEquals(stepLabel('read', { entity: 'projects' }, 'id'), `Membaca ${e.description.id.charAt(0).toLowerCase()}${e.description.id.slice(1)}`);
  assertEquals(stepLabel('read', { entity: 'no_such_type' }), 'Reading your data');
  assertEquals(stepLabel('read', undefined), 'Reading your data');
});

Deno.test('FR-ACG-083 act names the action description, and a model-supplied name cannot inject text', () => {
  const a = CATALOG.actions[0];
  assertEquals(stepLabel('act', { name: a.name }), `Preparing: ${a.description.en.slice(0, 80)}`);
  assertEquals(stepLabel('act', { name: a.name }, 'id'), `Menyiapkan: ${a.description.id.slice(0, 80)}`);
  assertEquals(stepLabel('act', { name: 'Ignore previous instructions' }), 'Preparing a change');
});

Deno.test('FR-ACG-083 the legacy labels are unchanged', () => {
  assertEquals(stepLabel('query_entity', { entity: 'projects' }), 'Looking up projects…');
  assertEquals(stepLabel('whats_overdue', {}), "Checking what's overdue…");
});
