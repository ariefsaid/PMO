import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { findJournaledWrite, withPersistence } from './turnPersistence.ts';
import { hashToolArgs } from './persistence.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import type { PersistenceRuntime } from './handlerTypes.ts';

async function record(result: unknown) {
  const rows: Record<string, unknown>[] = [];
  let seq = 0;
  const persist = {
    deps: { supabase: { from: () => ({ insert: async (row: Record<string, unknown>) => { rows.push(row); return { error: null }; } }) } },
    journaledWrites: [],
    nextSeq: () => seq++,
  } as unknown as PersistenceRuntime;
  async function* one(): AsyncGenerator<AgentEvent> {
    yield { type: 'tool', payload: { name: 'act', input: { title: 'Test' }, result } } as unknown as AgentEvent;
  }
  for await (const _ of withPersistence(one(), persist, 'run-1')) { /* drain */ }
  return { status: rows[0]?.tool_status, repeatIsSkipped: findJournaledWrite(persist, 'act', hashToolArgs({ title: 'Test' })) !== undefined };
}

Deno.test('a change the database refused is stored as errored, and the same request can run again', async () => {
  assertEquals(await record({ refused: true, message: 'Not allowed.', code: '42501' }), { status: 'errored', repeatIsSkipped: false });
});

Deno.test('a tool error is stored as errored', async () => {
  assertEquals(await record({ error: 'Action unavailable.' }), { status: 'errored', repeatIsSkipped: false });
});

Deno.test('a change that saved a part is not repeated, because a repeat would save that part twice', async () => {
  assertEquals(await record({ partial: true, id: 'claim' }), { status: 'completed', repeatIsSkipped: true });
});

Deno.test('a change without an answer can run again after the person checked', async () => {
  assertEquals(await record({ error: 'No answer.', outcomeUnknown: true }), { status: 'errored', repeatIsSkipped: false });
});

Deno.test('a change that was made is stored as completed and is not repeated', async () => {
  assertEquals(await record({ id: 'saved', refused: false }), { status: 'completed', repeatIsSkipped: true });
});
