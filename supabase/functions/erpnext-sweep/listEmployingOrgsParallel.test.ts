// Finding: the sweep loads an org's settings one table after another. The four reads that need only the org ids
// (domain ownership, poll watermarks, last full run, last statement pass) and each org's resolved switches start
// together, once per run, and the answers are the same as before.
// Verify: cd supabase/functions/erpnext-sweep && deno test listEmployingOrgsParallel.test.ts --config deno.json --allow-env --allow-net --allow-read

(Deno as unknown as { serve: (...a: unknown[]) => unknown }).serve = () => ({ finished: Promise.resolve() });
const { listEmployingOrgsLive } = await import('./index.ts');
import type { SupabaseClient } from '@supabase/supabase-js';

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

const BINDING = {
  id: 'b-1', org_id: 'org-1', site_url: 'http://localhost:8080', secret_ref: 'ref-1',
  config: { company: 'Acme' }, activated_at: '2026-07-01T00:00:00Z', version_major: 16,
};

/** A client whose every read takes a macrotask and records how many reads are open at once. */
function timedClient() {
  const calls: string[] = [];
  let open = 0;
  let maxOpen = 0;
  const answer = (name: string, data: unknown) => {
    calls.push(name);
    open += 1;
    maxOpen = Math.max(maxOpen, open);
    return new Promise((resolve) => setTimeout(() => { open -= 1; resolve({ data, error: null }); }, 5));
  };
  const rows: Record<string, unknown> = {
    external_org_bindings: [BINDING],
    external_domain_ownership: [{ org_id: 'org-1', domain: 'revenue' }],
    external_sync_watermarks: [],
    erp_sweep_full_run: [{ org_id: 'org-1', completed_at: '2026-07-02T00:00:00Z', consecutive_failures: 2 }],
    erp_statement_pass_run: [{ org_id: 'org-1', completed_at: '2026-07-03T00:00:00Z' }],
  };
  const client = {
    from: (table: string) => {
      const builder = {
        eq: () => builder,
        in: () => builder,
        then: (resolve: (v: unknown) => void, reject: (e: unknown) => void) => answer(table, rows[table]).then(resolve, reject),
      };
      return { select: () => builder };
    },
    rpc: (name: string) => answer(name, [{ feature_key: 'imprest', enabled: false }]),
  } as unknown as SupabaseClient;
  return { client, calls, maxOpen: () => maxOpen };
}

Deno.test('the settings reads that need only the org ids run together, not one after another', async () => {
  const { client, calls, maxOpen } = timedClient();
  await listEmployingOrgsLive(client);
  // The four table reads and the one switches read are all open at the same time.
  assert(maxOpen() >= 5, `expected the five settings reads open together, at most ${maxOpen()} were (calls: ${calls.join(', ')})`);
});

Deno.test('the answers are unchanged: ownership, markers and switches still reach the binding', async () => {
  const { client } = timedClient();
  const [org] = await listEmployingOrgsLive(client);
  assert(JSON.stringify(org.ownedDomains) === JSON.stringify(['revenue']), 'owned domains');
  assert(org.lastFullSweepAt === '2026-07-02T00:00:00Z' && org.fullSweepFailures === 2, 'last full run');
  assert(org.lastStatementPassAt === '2026-07-03T00:00:00Z', 'last statement pass');
  assert(JSON.stringify(org.disabledFeatureKeys) === JSON.stringify(['imprest']), 'switches');
});

Deno.test('a failed ownership read still returns no orgs, and a failed switches read still holds every gated module', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const base = timedClient().client as unknown as { from: (t: string) => unknown; rpc: (n: string) => unknown };
    const ownershipDown = {
      from: (t: string) => t === 'external_domain_ownership'
        ? { select: () => { const b = { eq: () => b, in: () => Promise.resolve({ data: null, error: { code: '57014', message: 'timeout' } }) }; return b; } }
        : base.from(t),
      rpc: base.rpc,
    } as unknown as SupabaseClient;
    assert((await listEmployingOrgsLive(ownershipDown)).length === 0, 'ownership failure must return no orgs');
    const switchesDown = {
      from: base.from,
      rpc: () => Promise.resolve({ data: null, error: { message: 'down' } }),
    } as unknown as SupabaseClient;
    const [org] = await listEmployingOrgsLive(switchesDown);
    assert(org.featuresUnreadable === true, 'switch read failure must hold every gated module');
  } finally {
    console.error = originalError;
  }
});
