/**
 * FR-ACG-054 / AC-ACG-033 — the language the panel sends, and what the server does with it.
 *
 * Binding rule: this suite imports the SHIPPED handler (`./handler.ts`), mocks only the wire
 * (`modelClient.create`) and the client seam, and adds no dependency injection to production code.
 * "Invalid → English" is proven on the exported normaliser the handler itself calls, plus one
 * end-to-end turn per value so a request carrying an odd language still answers (never crashes,
 * never refuses) — the surface the model sees is the prompt, which slice S5 owns.
 */
import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { agentChatHandler, requestLanguage } from './handler.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import type { AgentChatRequest } from '../../../pmo-portal/src/lib/agent/runtime/transport.ts';

const MODEL = 'deepseek/deepseek-v4-flash';
const MODEL_ANSWER = 'Here is what I found.';

function run(language: unknown) {
  const captured: unknown[] = [];
  const client = {
    from: (table: string) => {
      if (table === 'profiles') {
        return { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) };
      }
      return { select: () => ({ limit: async () => ({ data: [], error: null }) }) };
    },
    rpc: async () => ({ data: [], error: null }),
  };
  const modelClient = {
    create: async (payload: unknown) => {
      captured.push(payload);
      return {
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, total_cost: 0.0001 },
        model: MODEL,
        finish_reason: 'stop',
        message: { role: 'assistant', content: MODEL_ANSWER },
      } as never;
    },
  };
  const req = {
    runId: 'run-lang',
    messages: [{ role: 'user', content: 'How do I request materials?' }],
    context: { route: '/assistant', language },
  } as unknown as AgentChatRequest;
  return (async () => {
    const events: AgentEvent[] = [];
    for await (
      const e of agentChatHandler(req, {
        modelClient: modelClient as never,
        model: MODEL,
        supabase: client as never,
        userId: 'user-1',
        verifyAnswer: false,
        now: () => new Date('2026-11-28T00:00:00Z'),
      })
    ) {
      events.push(e);
    }
    return { events, captured };
  })();
}

Deno.test('AC-ACG-033 an explicit language is carried as sent', () => {
  assertEquals(requestLanguage({ language: 'id' }), 'id');
  assertEquals(requestLanguage({ language: 'en' }), 'en');
});

Deno.test('AC-ACG-033 a missing or invalid language is English', () => {
  assertEquals(requestLanguage(undefined), 'en');
  assertEquals(requestLanguage({}), 'en');
  assertEquals(requestLanguage({ language: 'fr' }), 'en');
  assertEquals(requestLanguage({ language: 'ID' }), 'en');
  assertEquals(requestLanguage({ language: 7 }), 'en');
  assertEquals(requestLanguage({ language: null }), 'en');
});

Deno.test('AC-ACG-033 a turn carrying Bahasa answers normally, and an invalid value still completes', async () => {
  for (const language of ['id', 'fr', undefined]) {
    const { events, captured } = await run(language);
    assert(captured.length > 0, 'the model is still called');
    const last = events.filter((e) => e.type === 'assistant').at(-1);
    assertEquals(last?.text, MODEL_ANSWER, `language ${String(language)} must not block or alter the answer`);
    const statuses = events.filter((e) => e.type === 'status').map((e) => (e.payload as { status?: string }).status);
    assert(statuses.includes('completed'), `language ${String(language)} completes`);
  }
});
