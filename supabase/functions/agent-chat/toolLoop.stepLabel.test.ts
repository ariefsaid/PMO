/**
 * T5.3 — step labels for the catalog tools (FR-ACG-083): present-tense, in the user's language, built from the
 * catalog's own descriptions and never from the model's free text or any row.
 */
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { stepLabel } from './turnPresentation.ts';
import { CATALOG } from './catalog/catalog.generated.ts';

Deno.test('FR-ACG-083 find says it is searching the catalog, in both languages', () => {
  assertEquals(stepLabel('find', { query: 'anything the user typed' }), 'Searching the catalog');
  assertEquals(stepLabel('find', {}, 'id'), 'Mencari di katalog');
});

Deno.test('FR-ACG-083 read names the record type by its catalog description', () => {
  const projects = CATALOG.entities.find((e) => e.key === 'projects')!;
  const en = stepLabel('read', { entity: 'projects' });
  assert(en.startsWith('Reading '), en);
  assert(en.toLowerCase().includes(projects.description.en.charAt(0).toLowerCase()), en);
  assert(stepLabel('read', { entity: 'projects' }, 'id').startsWith('Membaca '));
  assert(en !== stepLabel('read', { entity: 'projects' }, 'id'));
});

Deno.test('FR-ACG-083 read with an unknown or missing key falls back without echoing the input', () => {
  assertEquals(stepLabel('read', { entity: 'not_a_real_key' }), 'Reading your data');
  assertEquals(stepLabel('read', {}), 'Reading your data');
  assertEquals(stepLabel('read', undefined, 'id'), 'Membaca data Anda');
  assert(!stepLabel('read', { entity: '<script>x</script>' }).includes('script'));
});

Deno.test('FR-ACG-083 act names the action by its catalog description, never the model\'s arguments', () => {
  const action = CATALOG.actions[0];
  const label = stepLabel('act', { name: action.name, args: { title: 'SECRET-ARG' } });
  assert(label.startsWith('Preparing: '), label);
  assert(!label.includes('SECRET-ARG'));
  assertEquals(stepLabel('act', { name: 'no_such_action' }), 'Preparing a change');
  assertEquals(stepLabel('act', null, 'id'), 'Menyiapkan perubahan');
});

Deno.test('the legacy labels are unchanged, and the language defaults to English', () => {
  assertEquals(stepLabel('query_entity', { entity: 'work_orders' }), 'Looking up work orders…');
  assertEquals(stepLabel('draft_invoice', {}), 'Preparing a draft invoice…');
  assertEquals(stepLabel('something_else', {}), 'Working…');
});
