/**
 * FR-ACG-080 — the dispatch registry follows the mode, request by request. Drives the SHIPPED handler with a
 * scripted model: a tool the turn was not offered is "unknown action" and never runs (`legacy` never dispatches
 * `find`; `new` never dispatches a legacy tool). Mutation-checked: ignoring the offered set in toolLoop.ts turns
 * the second test red.
 */
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { agentChatHandler } from './handler.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const client = {
  from: (table: string) => table === 'profiles'
    ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Admin' }, error: null }) }) }) }
    : { select: () => ({ limit: async () => ({ data: [], error: null }) }) },
  rpc: async () => ({ data: [], error: null }),
};
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
const call = (name: string, args: unknown) => ({
  finish_reason: 'tool_calls',
  message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  usage, model: 'test',
});
const stop = { finish_reason: 'stop', message: { role: 'assistant', content: 'Done.' }, usage, model: 'test' };

async function toolEventNames(script: unknown[], toolMode: 'legacy' | 'both' | 'new'): Promise<string[]> {
  let i = 0;
  const events: AgentEvent[] = [];
  const create = async () => script[Math.min(i++, script.length - 1)] as never;
  for await (const e of agentChatHandler(
    { messages: [{ role: 'user', content: 'hello' }] },
    { modelClient: { create } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, toolMode },
  )) events.push(e);
  return events.filter((e) => e.type === 'tool').map((e) => (e.payload as { name: string }).name);
}

Deno.test('FR-ACG-080 legacy mode does not dispatch find (unknown action)', async () => {
  assertEquals(await toolEventNames([call('find', { query: 'x' }), stop], 'legacy'), []);
});

Deno.test('FR-ACG-080 new mode does not dispatch a legacy tool it did not offer', async () => {
  assertEquals(await toolEventNames([call('query_entity', { entity: 'projects' }), stop], 'new'), []);
});

Deno.test('FR-ACG-080 each mode still dispatches what it offers', async () => {
  assertEquals(await toolEventNames([call('find', { query: 'projects' }), stop], 'new'), ['find']);
  assertEquals(await toolEventNames([call('find', { query: 'projects' }), stop], 'both'), ['find']);
  assertEquals(await toolEventNames([call('query_entity', { entity: 'projects' }), stop], 'both'), ['query_entity']);
  assertEquals(await toolEventNames([call('query_entity', { entity: 'projects' }), stop], 'legacy'), ['query_entity']);
});
