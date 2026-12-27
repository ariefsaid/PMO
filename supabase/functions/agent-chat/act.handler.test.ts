import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { actAction } from './actAction.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { CatalogAction } from './catalog/types.ts';
import type { DeputyContext } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { PLAN_UNVERIFIED_ERROR } from './featureSwitches.ts';
import { agentChatHandler } from './handler.ts';
import { BASE_ACTION_BY_NAME } from './actionCatalog.ts';
import { hashToolArgs } from './persistence.ts';

Deno.test('AC-ACG-021 rejects an unknown catalog action', () => {
  assertEquals(actAction.validate?.({ name: 'unknown', args: {} }).ok, false);
});

Deno.test('AC-ACG-021 shipped handler proposes the server summary without a write', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'insert', target: 'test', summary: { en: 'Save {title}', id: 'Simpan {title}' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  const client = {
    from: (table: string) => {
      if (table === 'profiles') return { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) };
      return { select: () => ({ limit: async () => ({ data: [], error: null }) }), insert: () => { writes++; throw new Error('unexpected write'); } };
    },
    rpc: async () => ({ data: [], error: null }),
  };
  const create = async () => ({ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'tc-1', type: 'function', function: { name: 'act', arguments: JSON.stringify({ name: 'draft_test', args: { title: 'Test' } }) } }] }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }, model: 'test' }) as never;
  const events = [];
  try {
    for await (const event of agentChatHandler({ messages: [{ role: 'user', content: 'Save a draft' }] }, { modelClient: { create } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false })) events.push(event);
    const proposal = events.find((event) => event.type === 'status' && (event.payload as { status?: string })?.status === 'needs-approval');
    assert(proposal);
    assertEquals((proposal.payload as { humanSummary: string }).humanSummary, 'Save Test');
    assertEquals(writes, 0);
  } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-022 validates arguments before a proposal', () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'insert', target: 'test' } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  try {
    assertEquals(actAction.validate({ name: action.name, args: { title: 'ok', extra: true } }).ok, false);
    assertEquals(actAction.validate({ name: action.name, args: { title: 'ok' } }).ok, true);
  } finally { CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-025 prepares without writing and fails closed on plan changes', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'insert', target: 'test', planKey: 'stock', roles: ['Engineer'], summary: { en: 'Save {title}', id: 'Simpan {title}' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  let writes = 0;
  const ctx = { role: 'Engineer', featureSwitches: { stock: true }, supabase: { from: () => { writes++; throw new Error('unexpected write'); } } } as unknown as DeputyContext;
  try {
    const prepared = await actAction.prepare!({ name: action.name, args: { title: 'Test' } }, ctx);
    assert(prepared.ok);
    assertEquals(prepared.summary, 'Save Test');
    assertEquals(writes, 0);
    assertEquals(await actAction.run(prepared.value, { ...ctx, featureSwitches: null }), { error: PLAN_UNVERIFIED_ERROR, code: 'PLAN_UNVERIFIED' });
    assertEquals((await actAction.run(prepared.value, { ...ctx, featureSwitches: { stock: false } }) as { code?: string }).code, 'FEATURE_OFF');
    assertEquals(await actAction.run(prepared.value, { ...ctx, role: 'Finance' }), { error: 'Action unavailable.' });
    assertEquals(writes, 0);
    assertEquals(actAction.validatePrepared!({ name: action.name, args: { title: 'Test', other: true } }).ok, false);
  } finally { CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-024 summary resolves project label in the requested language', async () => {
  const action = { name: 'draft_test', args: [{ name: 'project', type: 'uuid', required: true }], fixed: {}, kind: 'insert', target: 'test', summary: { en: 'Save for {project}', id: 'Simpan untuk {project}' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  const ctx = { role: 'Engineer', language: 'id', supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { name: 'Example project' }, error: null }) }) }) }) } } as unknown as DeputyContext;
  try {
    const prepared = await actAction.prepare!({ name: action.name, args: { project: '00000000-0000-0000-0000-000000000001' } }, ctx);
    assert(prepared.ok);
    assertEquals(prepared.summary, 'Simpan untuk Example project');
  } finally { CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-026 approval rechecks permission against the current role', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'rpc', target: 'save_test', can: { action: 'edit', entity: 'taskStatus' }, summary: { en: 'Save {title}', id: 'Simpan {title}' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  const client = {
    from: (table: string) => table === 'profiles' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Finance' }, error: null }) }) }) } : { select: () => ({ limit: async () => ({ data: [], error: null }) }), insert: async () => ({ error: null }) },
    rpc: async (fn: string) => { if (fn === 'save_test') { writes++; return { data: 'already-saved', error: null }; } return { data: [], error: null }; },
  };
  const input = { name: 'draft_test', args: { title: 'Test' } };
  const req = { runId: 'run-1', decision: { pendingId: 'pending-1', verdict: 'approve' as const }, messages: [{ role: 'user' as const, content: 'Save' }, { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 'pending-1', name: 'act', input }] }] };
  const events = [];
  try {
    for await (const event of agentChatHandler(req, { modelClient: { create: async () => ({}) } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, can: () => false })) events.push(event);
    assert(events.some((event) => (event.payload as { error?: string } | undefined)?.error === 'PERMISSION_DENIED'));
    assertEquals(writes, 0);
  } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-021 migrated task status runs without an approval chip', async () => {
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  let round = 0;
  const client = {
    from: (table: string) => {
      if (table === 'profiles') return { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) };
      if (table === 'tasks') return { update: () => ({ eq: () => ({ select: async () => { writes++; return { data: [{ id: 'task', status: 'Done' }], error: null }; } }) }) };
      return { select: () => ({ limit: async () => ({ data: [], error: null }) }) };
    },
    rpc: async () => ({ data: [], error: null }),
  };
  const create = async () => round++ === 0
    ? { finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'tc-1', type: 'function', function: { name: 'act', arguments: JSON.stringify({ name: 'update_task_status', args: { taskId: 'task', status: 'Done' } }) } }] }, usage: {}, model: 'test' }
    : { finish_reason: 'stop', message: { role: 'assistant', content: 'Done.' }, usage: {}, model: 'test' };
  const events = [];
  try {
    for await (const event of agentChatHandler({ messages: [{ role: 'user', content: 'Update the task' }] }, { modelClient: { create } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, can: () => true })) events.push(event);
    assertEquals(events.some((event) => (event.payload as { status?: string } | undefined)?.status === 'needs-approval'), false);
    assertEquals(writes, 1);
  } finally { BASE_ACTION_BY_NAME.delete('act'); }
});

Deno.test('AC-ACG-027 approval replay returns the journaled result without a second write', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'rpc', target: 'save_test', summary: { en: 'Save', id: 'Simpan' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  const client = {
    from: (table: string) => table === 'profiles' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) } : { select: () => ({ limit: async () => ({ data: [], error: null }), eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }), update: () => ({ eq: async () => ({ data: null, error: null }) }), insert: () => Object.assign(Promise.resolve({ data: null, error: null }), { select: () => ({ single: async () => ({ data: { id: 'row' }, error: null }) }) }) },
    rpc: async (fn: string) => { if (fn === 'save_test') { writes++; return { data: 'already-saved', error: null }; } return { data: [], error: null }; },
  };
  const input = { name: 'draft_test', args: { title: 'Test' } };
  const req = { runId: 'run-1', decision: { pendingId: 'pending-1', verdict: 'approve' as const }, messages: [{ role: 'user' as const, content: 'Save' }, { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 'pending-1', name: 'act', input }] }] };
  const result = { ok: true, id: 'already-saved', link: undefined };
  const events = [];
  try {
    const firstEvents = [];
    for await (const event of agentChatHandler(req, { modelClient: { create: async () => ({ finish_reason: 'stop', message: { role: 'assistant', content: 'Saved.' }, usage: {}, model: 'test' }) } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false })) firstEvents.push(event);
    assertEquals((firstEvents.find((event) => event.type === 'tool')?.payload as { result?: unknown })?.result, result);
    for await (const event of agentChatHandler(req, { modelClient: { create: async () => ({ finish_reason: 'stop', message: { role: 'assistant', content: 'Saved.' }, usage: {}, model: 'test' }) } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, persistence: { supabase: client as never, now: () => new Date(), journaledWrites: [{ toolName: 'act', argsHash: hashToolArgs(input), payload: result }] } })) events.push(event);
    assertEquals(writes, 1);
    assertEquals((events.find((event) => event.type === 'tool')?.payload as { result?: unknown })?.result, result);
  } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-025 approval refuses a plan switched off after proposal', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'rpc', target: 'save_test', planKey: 'stock', summary: { en: 'Save', id: 'Simpan' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  const client = { from: (table: string) => table === 'profiles' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) } : { select: () => ({ limit: async () => ({ data: [], error: null }) }) }, rpc: async (fn: string) => { if (fn === 'save_test') writes++; return fn === 'resolved_org_features' ? { data: [{ feature_key: 'stock', enabled: false }], error: null } : { data: [], error: null }; } };
  const input = { name: 'draft_test', args: { title: 'Test' } };
  const req = { runId: 'run-1', decision: { pendingId: 'pending-1', verdict: 'approve' as const }, messages: [{ role: 'user' as const, content: 'Save' }, { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 'pending-1', name: 'act', input }] }] };
  const events = [];
  try {
    for await (const event of agentChatHandler(req, { modelClient: { create: async () => ({ finish_reason: 'stop', message: { role: 'assistant', content: 'The feature is unavailable.' }, usage: {}, model: 'test' }) } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false })) events.push(event);
    assertEquals(writes, 0);
    assertEquals(((events.find((event) => event.type === 'tool')?.payload as { result?: { code?: string } })?.result)?.code, 'FEATURE_OFF');
  } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
});

Deno.test('AC-ACG-030 database refusal reaches the final response without a success claim', async () => {
  const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'rpc', target: 'save_test', summary: { en: 'Save', id: 'Simpan' } } as unknown as CatalogAction;
  CATALOG.actions.push(action);
  BASE_ACTION_BY_NAME.set('act', actAction);
  let writes = 0;
  const client = { from: (table: string) => table === 'profiles' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Engineer' }, error: null }) }) }) } : { select: () => ({ limit: async () => ({ data: [], error: null }) }) }, rpc: async (fn: string) => { if (fn === 'save_test') { writes++; return { data: null, error: { message: 'Refused', code: '42501' } }; } return { data: [], error: null }; } };
  const input = { name: 'draft_test', args: { title: 'Test' } };
  const req = { runId: 'run-1', decision: { pendingId: 'pending-1', verdict: 'approve' as const }, messages: [{ role: 'user' as const, content: 'Save' }, { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 'pending-1', name: 'act', input }] }] };
  const events = [];
  try {
    for await (const event of agentChatHandler(req, { modelClient: { create: async () => ({ finish_reason: 'stop', message: { role: 'assistant', content: 'The change was refused.' }, usage: {}, model: 'test' }) } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false })) events.push(event);
    assertEquals(writes, 1);
    assertEquals(((events.find((event) => event.type === 'tool')?.payload as { result?: { refused?: boolean } })?.result)?.refused, true);
    assertEquals(events.filter((event) => event.type === 'assistant').at(-1)?.text, 'The change was refused.');
  } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
});

for (const [name, reply, expected] of [
  ['a refused change is reported as not made', async () => ({ data: null, error: { message: 'Not allowed.', code: '42501' } }), { done: false }],
  ['a change whose call throws is reported as unsure', async () => { throw new Error('connection lost'); }, { done: false, unsure: true }],
  ['a change that was made is reported as made', async () => ({ data: 'saved', error: null }), {}],
] as Array<[string, () => Promise<unknown>, Record<string, unknown>]>) {
  Deno.test(`approval: ${name}`, async () => {
    const action = { name: 'draft_test', args: [{ name: 'title', type: 'string', required: true }], fixed: {}, kind: 'rpc', target: 'save_test', summary: { en: 'Save {title}', id: 'Simpan {title}' } } as unknown as CatalogAction;
    CATALOG.actions.push(action);
    BASE_ACTION_BY_NAME.set('act', actAction);
    const client = {
      from: (table: string) => table === 'profiles' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { org_id: 'org-1', role: 'Finance' }, error: null }) }) }) } : { select: () => ({ limit: async () => ({ data: [], error: null }) }), insert: async () => ({ error: null }) },
      rpc: (fn: string) => fn === 'save_test' ? reply() : Promise.resolve({ data: [], error: null }),
    };
    const input = { name: 'draft_test', args: { title: 'Test' } };
    const req = { runId: 'run-1', decision: { pendingId: 'pending-1', verdict: 'approve' as const }, messages: [{ role: 'user' as const, content: 'Save' }, { role: 'assistant' as const, content: [{ type: 'tool_use' as const, id: 'pending-1', name: 'act', input }] }] };
    const create = async () => ({ finish_reason: 'stop', message: { role: 'assistant', content: 'OK.' }, usage: {}, model: 'test' });
    const resolved = [];
    try {
      for await (const event of agentChatHandler(req, { modelClient: { create } as never, model: 'test', supabase: client as never, userId: 'user-1', verifyAnswer: false, can: () => true })) {
        const payload = event.payload as Record<string, unknown> | undefined;
        if (payload?.event === 'write_resolved') resolved.push(payload);
      }
    } finally { BASE_ACTION_BY_NAME.delete('act'); CATALOG.actions.pop(); }
    assertEquals(resolved, [{ event: 'write_resolved', decision: 'approved', actionName: 'act', pendingId: 'pending-1', ...expected }]);
  });
}
