// #3804 / #3805 — a schedule runs in the time zone of its organisation, a slot that was missed is run once by the next
// tick, and a tick that runs out of time starts nothing more (the rest wait, unclaimed, for the next tick).
//
// Verify: cd supabase/functions/agent-dispatch && deno test --allow-all dispatcher.schedule.test.ts

import { assertEquals } from 'jsr:@std/assert@1';
import { runDispatchTick } from './dispatcher.ts';
import type { AutomationRow, ServiceClientLike } from './dispatcher.ts';

function schedule(id: string, orgId: string, expr: string, createdAt: string, lastFiredAt: string | null = null): AutomationRow {
  return { id, kind: 'schedule', owner_id: `owner-${id}`, org_id: orgId, prompt: `run ${id}`, schedule: expr, enabled: true, archived_at: null, created_at: createdAt, last_fired_at: lastFiredAt };
}

/** The minted owner client: audit inserts (thread/run/event) + notification inserts all succeed. */
function makeMintedClient(): unknown {
  const from = (table: string) => {
    const insert = (_row: unknown) => {
      const base = Promise.resolve({ data: null, error: null }) as Promise<{ data: unknown; error: unknown }> & {
        select: () => { single: () => Promise<{ data: { id: string } | null; error: unknown }>; };
      };
      return Object.assign(base, {
        select: () => ({ single: async () => ({ data: { id: `${table}-1` }, error: null }) }),
      });
    };
    return { insert };
  };
  return { from };
}


function makeWorld(automations: AutomationRow[], zones: Record<string, string | null>) {
  const rows = automations.map((a) => ({ ...a }));
  const firedOwners: string[] = [];
  const serviceFrom = (table: string): unknown => {
    if (table !== 'agent_automations') throw new Error(`service_role must never .from() unexpected table: ${table}`);
    return {
      select: () => ({ eq: () => ({ eq: () => ({ is: async () => ({ data: rows.map((r) => ({ ...r })), error: null }) }) }) }),
      update: (patch: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => {
          const row = rows.find((r) => r.id === id)!;
          return Object.assign(Promise.resolve().then(() => { Object.assign(row, patch); return { data: null, error: null }; }), {
            or: (filter: string) => ({
              select: async () => {
                const floor = /lt\."([^"]+)"/.exec(filter)![1];
                const open = row.last_fired_at == null || row.last_fired_at < floor;
                if (!open) return { data: [], error: null };
                Object.assign(row, patch);
                return { data: [{ id }], error: null };
              },
            }),
          });
        },
      }),
    };
  };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    if (name === 'service_feature_enabled') return { data: true, error: null };
    if (name === 'service_org_timezone') return zones[String(args.p_org_id)] === null ? { data: null, error: { message: 'down' } } : { data: zones[String(args.p_org_id)] ?? 'UTC', error: null };
    if (name === 'select_trigger_events') return { data: [], error: null };
    return { data: null, error: null };
  };
  const handler = (_req: { runId?: string }, deps: { userId: string }) => (async function* () {
    firedOwners.push(deps.userId);
    yield { runId: _req.runId ?? 'run', type: 'status', payload: { status: 'completed' } };
  })();
  const deps = (nowIso: string, extra: Record<string, unknown> = {}) => ({
    serviceClient: { from: serviceFrom, rpc } as unknown as ServiceClientLike,
    authAdmin: { admin: {
      generateLink: async () => ({ data: { properties: { hashed_token: 'HASH' } }, error: null }),
      getUserById: async (id: string) => ({ data: { user: { email: `${id}@example.com` } }, error: null }),
    } },
    verifyOtp: async () => ({ data: { session: { access_token: 'MINTED' } }, error: null }),
    buildClient: () => makeMintedClient(),
    handler,
    modelClient: { create: async () => ({}) },
    model: 'test-model',
    conditionModel: { create: async () => { throw new Error('no condition calls expected'); } },
    conditionModelId: 'cheap',
    now: () => new Date(nowIso),
    newRunId: (() => { let n = 0; return () => `run-${++n}`; })(),
    newMintedAt: () => nowIso,
    ...extra,
  });
  return { rows, firedOwners, deps };
}

Deno.test('#3804 an 08:00 schedule of a Jakarta organisation runs at 08:00 Jakarta (01:00 UTC) and not at 15:00 Jakarta (08:00 UTC)', async () => {
  const w = makeWorld([schedule('a1', 'org-J', '0 8 * * *', '2026-03-01T00:00:00Z', '2026-03-10T01:00:02Z')], { 'org-J': 'Asia/Jakarta' });
  await runDispatchTick(w.deps('2026-03-10T08:00:00Z') as never);
  assertEquals(w.firedOwners, []);                    // today's run is done; the old UTC match ran it again here, at 15:00 Jakarta
  await runDispatchTick(w.deps('2026-03-11T01:00:00Z') as never);
  assertEquals(w.firedOwners, ['owner-a1']);
});

Deno.test('#3805 a slot that was missed runs at the next tick, and only once', async () => {
  const w = makeWorld([schedule('a1', 'org-J', '0 8 * * *', '2026-03-01T00:00:00Z', '2026-03-09T01:00:02Z')], { 'org-J': 'Asia/Jakarta' });
  await runDispatchTick(w.deps('2026-03-10T02:00:00Z') as never);     // the 01:00 UTC tick was lost
  assertEquals(w.firedOwners, ['owner-a1']);
  await runDispatchTick(w.deps('2026-03-10T02:00:30Z') as never);     // a second tick, or a retry, in the same hour
  await runDispatchTick(w.deps('2026-03-10T03:00:00Z') as never);
  assertEquals(w.firedOwners, ['owner-a1']);
});

Deno.test('a new automation does not run for a slot before it was made', async () => {
  const w = makeWorld([schedule('a1', 'org-J', '0 8 * * *', '2026-03-10T01:30:00Z')], { 'org-J': 'Asia/Jakarta' });
  await runDispatchTick(w.deps('2026-03-10T02:00:00Z') as never);
  assertEquals(w.firedOwners, []);
});

Deno.test('an organisation whose zone cannot be read waits: its schedule is not run in a guessed zone', async () => {
  const w = makeWorld([schedule('a1', 'org-X', '0 1 * * *', '2026-03-01T00:00:00Z', '2026-03-09T01:00:02Z')], { 'org-X': null });
  await runDispatchTick(w.deps('2026-03-10T01:00:00Z') as never);
  assertEquals(w.firedOwners, []);
});

Deno.test('#3805 a busy tick starts no unit after its budget; the next tick runs the rest, and not the first again', async () => {
  const autos = ['a1', 'a2', 'a3'].map((id) => schedule(id, 'org-J', '0 8 * * *', '2026-03-01T00:00:00Z', '2026-03-09T01:00:02Z'));
  const w = makeWorld(autos, { 'org-J': 'Asia/Jakarta' });
  let clock = 0;
  await runDispatchTick(w.deps('2026-03-10T01:00:00Z', { nowMs: () => (clock += 100_000), tickBudgetMs: 150_000 }) as never);
  assertEquals(w.firedOwners.length, 1);              // the first starts at 100 s of a 150 s budget, the others would start at 200 s and 300 s
  await runDispatchTick(w.deps('2026-03-10T01:05:00Z', { nowMs: () => 0 }) as never);
  assertEquals(w.firedOwners.length, 3);              // the two that were deferred ran at the next tick
  assertEquals(new Set(w.firedOwners).size, 3);       // and the first did not run twice
});

Deno.test('#3805 the tick returns how many units ran, failed and were left for the next tick', async () => {
  const autos = ['a1', 'a2', 'a3'].map((id) => schedule(id, 'org-J', '0 8 * * *', '2026-03-01T00:00:00Z', '2026-03-09T01:00:02Z'));
  const w = makeWorld(autos, { 'org-J': 'Asia/Jakarta' });
  let clock = 0;
  const first = await runDispatchTick(w.deps('2026-03-10T01:00:00Z', { nowMs: () => (clock += 100_000), tickBudgetMs: 150_000 }) as never);
  assertEquals(first, { fired: 1, failed: 0, deferred: 2 });
  const second = await runDispatchTick(w.deps('2026-03-10T01:05:00Z', { nowMs: () => 0 }) as never);
  assertEquals(second, { fired: 2, failed: 0, deferred: 0 });
});

Deno.test('#3805 a unit that throws is counted as failed', async () => {
  const w = makeWorld([schedule('a1', 'org-J', '0 8 * * *', '2026-03-01T00:00:00Z', '2026-03-09T01:00:02Z')], { 'org-J': 'Asia/Jakarta' });
  const deps = w.deps('2026-03-10T01:00:00Z', { verifyOtp: async () => { throw new Error('mint down'); } });
  assertEquals(await runDispatchTick(deps as never), { fired: 0, failed: 1, deferred: 0 });
});
