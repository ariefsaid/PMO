// #3805: the clickup-sweep handler end to end with fakes. An org whose sweep fails is a failure in the response and in the job summary,
// never a good run; a failed member read keeps the saved map and is reported beside the result.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { clickup, installEdgeEnv, jsonResponse, supabaseRpc, supabaseSelect, withFetchMock, type MockRoute } from '../_shared/testing/edgeTestKit.ts';

let served: ((req: Request) => Promise<Response>) | undefined;
(Deno as unknown as { serve: (h: (req: Request) => Promise<Response>) => unknown }).serve = (h) => {
  served = h;
  return { finished: Promise.resolve() };
};
const { summarizeClickupSweep } = await import('./index.ts');

const SECRET = 'synthetic-sweep-secret';
const obj = { headers: { 'content-type': 'application/vnd.pgrst.object+json' } };

function routes(opts: { tasksStatus: number; memberStatus: number }): MockRoute[] {
  return [
    supabaseSelect('external_domain_ownership', () => jsonResponse([{ org_id: 'org-1' }])),
    supabaseRpc('service_feature_enabled', () => jsonResponse(true)),
    supabaseSelect('external_org_bindings', () => jsonResponse({ secret_ref: 'vault-ref', status: 'active', config: {}, kill_switch_enabled: false }, obj)),
    supabaseRpc('read_vault_secret', () => jsonResponse('pat-token')),
    supabaseSelect('external_project_bindings', () => jsonResponse([{ project_id: 'p1', external_container_id: 'list-1', config: { memberMap: { pmoToClickUp: { u1: 1 }, clickUpToPmo: { 1: 'u1' } } } }])),
    supabaseSelect('tasks', () => jsonResponse([])),
    supabaseSelect('profiles', () => jsonResponse([{ id: 'u1', email: 'a@x.id' }])),
    supabaseSelect('external_sync_watermarks', () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } })),
    { label: 'watermark upsert', method: 'POST', pathname: '/rest/v1/external_sync_watermarks', response: () => new Response(null, { status: 201 }) },
    supabaseRpc('merge_external_project_binding_config', () => jsonResponse(null)),
    clickup('/api/v2/list/list-1/member', () => opts.memberStatus === 200 ? jsonResponse({ members: [{ id: 1, email: 'a@x.id' }] }) : jsonResponse({ err: 'no' }, { status: opts.memberStatus })),
    clickup(/\/api\/v2\/list\/list-1\/task/, () => opts.tasksStatus === 200 ? jsonResponse({ tasks: [] }) : jsonResponse({ err: 'no' }, { status: opts.tasksStatus })),
    clickup('/api/v2/list/list-1', () => jsonResponse({ id: 'list-1', statuses: [] })),
  ];
}

async function tick(r: MockRoute[]): Promise<{ status: number; body: Record<string, any> }> {
  const env = installEdgeEnv();
  Deno.env.set('CLICKUP_SWEEP_SECRET', SECRET);
  Deno.env.set('EXTERNAL_CONNECT_ENABLED', 'true');
  try {
    return await withFetchMock(r, async () => {
      const res = await served!(new Request('http://x', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}` }, body: '{}' }));
      return { status: res.status, body: await res.json() };
    });
  } finally {
    env.restore();
    Deno.env.delete('CLICKUP_SWEEP_SECRET');
    Deno.env.delete('EXTERNAL_CONNECT_ENABLED');
  }
}

Deno.test('#3805 an org whose ClickUp read fails is a failure in the response and in the job summary', async () => {
  const { status, body } = await tick(routes({ tasksStatus: 401, memberStatus: 200 }));
  assertEquals(status, 200);
  assertEquals(body.failures.length, 1);
  assertEquals(body.failures[0].orgId, 'org-1');
  assert(body.perOrg[0].error, 'the org result carries its error');
  assert(!String(body.perOrg[0].error).includes('Unexpected fetch'), 'it failed on the ClickUp read, not on a missing fixture');
  assertEquals(summarizeClickupSweep(body)?.failedCode, 'ORG_SWEEP_FAILED');
});

Deno.test('#3805 a failed member read keeps the saved map, is reported, and does not fail the org', async () => {
  const { body } = await tick(routes({ tasksStatus: 200, memberStatus: 403 }));
  assertEquals(body.failures, []);
  assertEquals(body.perOrg[0].memberMapErrors?.length, 1);
  assertEquals(summarizeClickupSweep(body)?.failedCode, undefined);
});

Deno.test('#3805 a page with tasks that are not linked to ClickUp does not send the missing-task round back to its start', async () => {
  const { readLinkedMirrors } = await import('./index.ts');
  const reply = (rows: unknown[]) => { const q: any = { then: (ok: (v: unknown) => unknown) => ok({ data: rows, error: null }) }; for (const m of ['select', 'eq', 'is', 'in', 'order', 'limit', 'gt']) q[m] = () => q; return q; };
  const client = { from: (t: string) => reply(t === 'tasks' ? [{ id: 't1' }, { id: 't2' }] : [{ pmo_record_id: 't1', external_record_id: 'cu-1' }]) };
  assertEquals(await readLinkedMirrors(client as never, 'org-1', 'p1', null, 2), { linked: [{ pmoId: 't1', externalId: 'cu-1' }], lastScanned: 't2' });
  assertEquals((await readLinkedMirrors(client as never, 'org-1', 'p1', null, 3)).lastScanned, null);
});
