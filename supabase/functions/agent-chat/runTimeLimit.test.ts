/**
 * #2314: an automation run stops at its time limit. The runner passes the limit as `deps.signal`; these
 * tests drive the SHIPPED handler with it. A stopped run is recorded once, as errored with TIMED_OUT
 * (agent_runs.status has no separate value for it), and it leaves no partial answer behind.
 */
import { assert, assertEquals } from 'jsr:@std/assert@1.0.0';
import { agentChatHandler, type HandlerDeps } from './handler.ts';
import { OpenRouterModelClient } from '../_shared/openRouterModelClient.ts';
import type { ModelClientParams, ModelResponse } from '../_shared/modelClient.ts';
import type { AgentEvent } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';

const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
const answer = (content: string): ModelResponse => ({ finish_reason: 'stop', message: { role: 'assistant', content }, usage, model: 'test' });
const callTool = (name: string, args: unknown): ModelResponse => ({
  finish_reason: 'tool_calls',
  message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  usage, model: 'test',
});
const never = () => new Promise<never>(() => {});
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Records what the run saves; `onRead` runs while a business-table read is in progress. */
function database(onRead: () => void = () => {}) {
  const savedEvents: { type: string; payload: { status?: string; error?: string } | null }[] = [];
  const runStatuses: string[] = [];
  const rows = (table: string): unknown => new Proxy({}, {
    get: (_t, prop) => prop === 'then'
      ? (resolve: (v: unknown) => void) => { if (table === 'projects') onRead(); resolve({ data: [{ id: 'p1', name: 'Project' }], error: null, count: 1 }); }
      : () => rows(table),
  });
  const client = {
    from: (table: string) => {
      if (table === 'profiles') return { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Finance' }, error: null }) }) }) };
      if (table === 'agent_runs') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'run-1' }, error: null }) }) }),
          update: (patch: { status?: string }) => ({ eq: async () => { if (patch.status) runStatuses.push(patch.status); return { error: null }; } }),
        };
      }
      if (table === 'agent_events') {
        return { insert: (row: typeof savedEvents[number]) => ({ select: () => ({ single: async () => { savedEvents.push(row); return { data: row, error: null }; } }) }) };
      }
      return rows(table);
    },
    rpc: async () => ({ data: [], error: null }),
  };
  return { client, savedEvents, runStatuses };
}

type Create = (params: ModelClientParams, call: number) => Promise<ModelResponse>;

async function run(db: ReturnType<typeof database>, create: Create, extra: Partial<HandlerDeps> = {}) {
  const calls: ModelClientParams[] = [];
  const events: AgentEvent[] = [];
  const drain = (async () => {
    for await (const e of agentChatHandler(
      { runId: 'run-1', messages: [{ role: 'user', content: 'Summarise the projects' }] },
      {
        modelClient: { create: (p) => { calls.push(p); return create(p, calls.length); } },
        model: 'test', supabase: db.client as never, userId: 'user-1', toolMode: 'new', verifyAnswer: false,
        persistence: { supabase: db.client as never, now: () => new Date(), startSeq: 1 },
        ...extra,
      },
    )) events.push(e);
    return 'ended' as const;
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const outcome = await Promise.race([drain, new Promise<'still running'>((r) => { timer = setTimeout(() => r('still running'), 1000); })]);
  clearTimeout(timer);
  return { outcome, events, calls };
}

function assertTimedOut(db: ReturnType<typeof database>, r: Awaited<ReturnType<typeof run>>) {
  assertEquals(r.outcome, 'ended', 'the run stops at its time limit');
  assertEquals(r.events.at(-1)?.payload, { status: 'errored', error: 'TIMED_OUT' });
  assertEquals(db.savedEvents.at(-1)?.payload, { status: 'errored', error: 'TIMED_OUT' }, 'the saved run says it timed out');
  assertEquals(db.runStatuses, ['errored'], 'one terminal status, so the run is not left running');
  assertEquals(db.savedEvents.filter((e) => e.type === 'assistant' || e.type === 'artifact'), [], 'no partial answer is saved');
}

Deno.test('#2314 the limit passes during a step: that step is recorded, then the run stops before the next model call', async () => {
  const limit = new AbortController();
  const db = database(() => limit.abort());
  const r = await run(db, async (_p, n) => (n === 1 ? callTool('read', { entity: 'projects', limit: 5 }) : answer('Too late.')), { signal: limit.signal });
  assertTimedOut(db, r);
  assertEquals(r.calls.length, 1, 'no second model call');
  assertEquals(db.savedEvents.filter((e) => e.type === 'tool').length, 1, 'the finished step is kept');
});

Deno.test('#2314 the limit passes as a model call returns: the tool it asked for does not run', async () => {
  const limit = new AbortController();
  let reads = 0;
  const db = database(() => { reads++; });
  const r = await run(db, async () => { limit.abort(); return callTool('read', { entity: 'projects', limit: 5 }); }, { signal: limit.signal });
  assertTimedOut(db, r);
  assertEquals(reads, 0);
});

Deno.test('#2314 the limit passes during a model call: the call is stopped and the run ends', async () => {
  const limit = new AbortController();
  const db = database();
  const r = await run(db, () => { setTimeout(() => limit.abort(), 10); return never(); }, { signal: limit.signal });
  assertTimedOut(db, r);
  assertEquals(r.calls.length, 1);
  assert(r.calls[0].signal?.aborted, 'the model client is told to stop');
});

Deno.test('#2314 the limit passes during the final answer check: the unchecked draft is not saved', async () => {
  const limit = new AbortController();
  const db = database();
  const r = await run(db, (_p, n) => {
    if (n === 1) return Promise.resolve(answer('Unchecked draft.'));
    setTimeout(() => limit.abort(), 10);
    return never();
  }, { signal: limit.signal, verifyAnswer: true });
  assertTimedOut(db, r);
});

Deno.test('#2314 the limit passes while a view is composed: no view or failure message is saved', async () => {
  const limit = new AbortController();
  const db = database();
  const r = await run(db, (_p, n) => {
    if (n === 1) return Promise.resolve(callTool('compose_view', { prompt: 'Projects by status' }));
    setTimeout(() => limit.abort(), 10);
    return never();
  }, { signal: limit.signal, composeEnabled: true });
  assertTimedOut(db, r);
  assertEquals(r.calls.length, 2, 'the view was being composed when the limit passed');
});

Deno.test('#2314 the limit passes during the step-limit summary: the run is timed out, not completed', async () => {
  const limit = new AbortController();
  const db = database();
  const r = await run(db, (p) => {
    if (p.tools?.length) return Promise.resolve(callTool('read', { entity: 'projects', limit: 5 }));
    setTimeout(() => limit.abort(), 10);
    return never();
  }, { signal: limit.signal });
  assertTimedOut(db, r);
});

for (const phase of ['waiting for the reply', 'reading the reply'] as const) {
  Deno.test(`#2314 the real model client drops its request while ${phase}, without a retry`, async () => {
    const limit = new AbortController();
    const db = database();
    const original = globalThis.fetch;
    let requests = 0;
    let dropped = false;
    globalThis.fetch = ((_url: string, init: RequestInit) => {
      requests++;
      const signal = init.signal!;
      setTimeout(() => limit.abort(), 10);
      const untilDropped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => { dropped = true; reject(signal.reason); }));
      return phase === 'waiting for the reply'
        ? untilDropped
        : Promise.resolve({ ok: true, status: 200, json: () => untilDropped } as unknown as Response);
    }) as typeof fetch;
    try {
      const client = new OpenRouterModelClient({ apiKey: 'synthetic', retryBaseDelayMs: 1 });
      assertTimedOut(db, await run(db, (p) => client.create(p), { signal: limit.signal }));
      await wait(20);
      assert(dropped, 'the network request itself is cancelled');
      assertEquals(requests, 1);
    } finally {
      globalThis.fetch = original;
    }
  });
}

Deno.test('#2314 a run inside its limit completes, and leaves no listener on the signal', async () => {
  const limit = new AbortController();
  let listeners = 0;
  const { addEventListener: add, removeEventListener: remove } = limit.signal;
  limit.signal.addEventListener = ((...a: Parameters<typeof add>) => { listeners++; add.apply(limit.signal, a); }) as typeof add;
  limit.signal.removeEventListener = ((...a: Parameters<typeof remove>) => { listeners--; remove.apply(limit.signal, a); }) as typeof remove;
  const db = database();
  const r = await run(db, async () => answer('Done.'), { signal: limit.signal });
  assertEquals(r.events.at(-1)?.payload && (r.events.at(-1)!.payload as { status: string }).status, 'completed');
  assertEquals(db.runStatuses, ['completed']);
  assertEquals(listeners, 0);
});

Deno.test('#2314 interactive chat has no limit: the model call is unchanged and the run completes', async () => {
  const db = database();
  const r = await run(db, async (_p, n) => (n === 1 ? callTool('read', { entity: 'projects', limit: 5 }) : answer('Done.')));
  assertEquals(r.calls.map((c) => 'signal' in c), [false, false]);
  assertEquals(r.events.filter((e) => e.type === 'assistant').map((e) => e.text), ['Done.']);
  assertEquals(db.runStatuses, ['completed']);
});
