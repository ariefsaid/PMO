import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { validateArgs } from './validateArgs.ts';
Deno.test('AC-ACG-022 rejects unknown arguments', () => {
  const result = validateArgs([], { unexpected: true });
  assertEquals(result.ok, false);
});

const description = { en: 'Value', id: 'Value' };
Deno.test('AC-ACG-022 checks required values, types, enums and dates', () => {
  const schema = [
    { name: 'name', type: 'string' as const, required: true, maxLength: 3, description },
    { name: 'state', type: 'string' as const, required: true, enum: ['draft'], description },
    { name: 'date', type: 'date' as const, required: true, description },
  ];
  for (const input of [
    { state: 'draft', date: '2024-01-01' },
    { name: 3, state: 'draft', date: '2024-01-01' },
    { name: 'abc', state: 'other', date: '2024-01-01' },
    { name: 'abc', state: 'draft', date: '2024-02-30' },
  ]) assertEquals(validateArgs(schema, input).ok, false);
  assertEquals(validateArgs(schema, { name: 'abc', state: 'draft', date: '2024-02-29' }).ok, true);
});

Deno.test('AC-ACG-022 checks nested shapes, numbers and identifiers', () => {
  const schema = [
    { name: 'id', type: 'uuid' as const, required: true, description },
    { name: 'enabled', type: 'boolean' as const, required: true, description },
    { name: 'count', type: 'integer' as const, required: true, minimum: 1, maximum: 3, description },
    { name: 'amount', type: 'number' as const, required: true, description },
    { name: 'lines', type: 'array' as const, required: true, description, items: [{ name: 'title', type: 'string' as const, required: true, description }] },
    { name: 'details', type: 'object' as const, required: true, description, items: [{ name: 'name', type: 'string' as const, required: true, description }] },
  ];
  const valid = { id: '00000000-0000-0000-0000-000000000001', enabled: true, count: 2, amount: 2.5, lines: [{ title: 'x' }], details: { name: 'y' } };
  assertEquals(validateArgs(schema, valid).ok, true);
  for (const patch of [{ id: 'bad' }, { enabled: 1 }, { count: 4 }, { count: 1.5 }, { amount: Infinity }, { lines: Array(201).fill({ title: 'x' }) }, { lines: [{ title: 'x', extra: 1 }] }, { details: [] }, { details: { name: 'y', extra: 1 } }]) assertEquals(validateArgs(schema, { ...valid, ...patch }).ok, false);
});
