import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseFacts } from './gen-assistant-catalog.mjs';

test('database facts are public and independent of input order', () => {
  const a = { tables: [{ schema: 'public', name: 'b', columns: [{ name: 'z', ordinal: 2 }, { name: 'a', ordinal: 1 }] }, { schema: 'private', name: 'x', columns: [] }, { schema: 'public', name: 'a', columns: [] }], functions: [{ schema: 'public', name: 'z' }, { schema: 'other', name: 'x' }, { schema: 'public', name: 'a' }] };
  const b = { tables: [...a.tables].reverse().map(t => ({ ...t, columns: [...t.columns].reverse() })), functions: [...a.functions].reverse() };
  assert.deepEqual(normaliseFacts(a), normaliseFacts(b));
  assert.deepEqual(normaliseFacts(a).tables.map(t => t.name), ['a', 'b']);
});
