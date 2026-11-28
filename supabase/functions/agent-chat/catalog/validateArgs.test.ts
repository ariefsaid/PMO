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
