/**
 * FR-ACG-054 — the run language reaches the model: in `new` mode the system prompt the SHIPPED handler sends ends its
 * rules with "Answer in <language>", taken from the validated request language (anything unknown is English).
 */
import { assertStringIncludes, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { agentChatHandler } from './handler.ts';

async function systemPrompt(language: unknown): Promise<string> {
  let system = '';
  const client = {
    from: (t: string) => t === 'profiles'
      ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) }
      : { select: () => ({ limit: async () => ({ data: [], error: null }) }) },
    rpc: async () => ({ data: [], error: null }),
  };
  const create = async (p: { messages: { role: string; content: string }[] }) => {
    system = p.messages[0].content;
    return { finish_reason: 'stop', message: { role: 'assistant', content: 'ok' }, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }, model: 't' } as never;
  };
  for await (const _ of agentChatHandler(
    { messages: [{ role: 'user', content: 'hi' }], context: { language } as never },
    { modelClient: { create } as never, model: 't', supabase: client as never, userId: 'u', verifyAnswer: false, toolMode: 'new' },
  )) { /* drain */ }
  return system;
}

Deno.test('FR-ACG-054 new-mode prompt answers in the run language', async () => {
  assertStringIncludes(await systemPrompt('id'), 'Answer in Bahasa Indonesia.');
  assertStringIncludes(await systemPrompt('en'), 'Answer in English.');
});

Deno.test('FR-ACG-054 an unknown or missing language is English', async () => {
  for (const l of ['fr', 42, undefined]) {
    const p = await systemPrompt(l);
    assertStringIncludes(p, 'Answer in English.');
    assert(!p.includes('Bahasa Indonesia'));
  }
});
