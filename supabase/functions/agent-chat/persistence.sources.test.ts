import { assertEquals } from 'jsr:@std/assert@1.0.0';
import { insertEvent } from './persistence.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

function recorder() {
  const rows: Record<string, unknown>[] = [];
  const supabase = {
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        rows.push(row);
        return { select: () => ({ single: async () => ({ data: row, error: null }) }) };
      },
    }),
  };
  return { rows, deps: { supabase, now: () => new Date() } as never };
}

const base = { id: 'e1', runId: 'r1', createdAt: '2026-12-23T00:00:00.000Z' };
const sources = [
  { kind: 'record', key: 'projects', title: 'Projects' },
  { kind: 'guide', key: '/guide/x', title: 'X', path: '/guide/x' },
] as const;

Deno.test('a final answer is saved with its sources inside the payload', async () => {
  const { rows, deps } = recorder();
  await insertEvent(deps, 'r1', 3, { ...base, type: 'assistant', text: 'Hi', sources: [...sources] } as AgentEvent);
  assertEquals(rows[0].payload, { sources });
});

Deno.test('an answer without sources keeps a null payload', async () => {
  const { rows, deps } = recorder();
  await insertEvent(deps, 'r1', 3, { ...base, type: 'assistant', text: 'Hi' } as AgentEvent);
  assertEquals(rows[0].payload, null);
});

Deno.test('sources on other event types are not copied into the payload', async () => {
  const { rows, deps } = recorder();
  await insertEvent(deps, 'r1', 3, { ...base, type: 'status', payload: { a: 1 }, sources: [...sources] } as AgentEvent);
  assertEquals(rows[0].payload, { a: 1 });
});
