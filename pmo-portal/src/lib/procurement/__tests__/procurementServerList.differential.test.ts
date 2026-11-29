// @vitest-environment node
/**
 * PERF-1130 differential (cloud proof, needs a database): for each signed-in role, the procurement list's figures from
 * the server (migration 2877) equal the browser formulas computed over the old whole-list read, on the same data.
 * Runs only when PMO_DIFF_SUPABASE_URL is set; it reads, never writes.
 *
 *   PMO_DIFF_SUPABASE_URL=http://127.0.0.1:54321 PMO_DIFF_SUPABASE_ANON_KEY=<anon key> \
 *   PMO_DIFF_ACCOUNTS=admin@acme.test,exec@acme.test,finance@acme.test,pm@acme.test,engineer@acme.test,<procurement manager>,<project administrator> \
 *   npx vitest run src/lib/procurement/__tests__/procurementServerList.differential.test.ts
 *
 * The old read is the shipped data layer (listProcurements + listErpPurchases) on the signed-in client, so the oracle
 * sees exactly the rows, embeds and price masking the screen received.
 */
import { describe, expect, it, vi } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { browserProcurementList, type OracleFilters, type OracleSort } from './serverListOracle';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import { listProcurements } from '@/src/lib/db/procurements';
import { listErpPurchases } from '@/src/lib/repositories/erpPurchases';
import { getProcurementListFigures, getProcurementListPage } from '@/src/lib/db/procurementList';
import { projectDisplayName } from '@/src/lib/projectDisplayName';

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/src/lib/supabase/client', () => ({ get supabase() { return state.client; } }));

const URL = process.env.PMO_DIFF_SUPABASE_URL;
const KEY = process.env.PMO_DIFF_SUPABASE_ANON_KEY ?? '';
const PASSWORD = process.env.PMO_DIFF_PASSWORD ?? 'Passw0rd!dev';
const ACCOUNTS = (process.env.PMO_DIFF_ACCOUNTS ?? 'admin@acme.test,exec@acme.test,finance@acme.test,pm@acme.test,engineer@acme.test').split(',').filter(Boolean);

const FILTERS: OracleFilters[] = [
  {}, { tab: 'needs-you' }, { status: 'Open' }, { status: 'Ordered' }, { statusMode: 'exact', status: 'Paid' }, { status: 'Needs approval' },
  { q: 'lg-' }, { q: 'po' }, { category: 'none' }, { stage: 'pay' }, { stage: 'request', tab: 'needs-you' },
];
const SORTS: Array<OracleSort | undefined> = [undefined, { key: 'value', dir: 'desc' }, { key: 'stage', dir: 'asc' }, { key: 'age', dir: 'desc' }, { key: 'title', dir: 'asc' }];

function close(a: unknown, b: unknown, path: string): void {
  if (typeof a === 'number' || typeof b === 'number') {
    if (a == null || b == null) { expect(a ?? null, path).toEqual(b ?? null); return; }
    expect(Math.abs(Number(a) - Number(b)), `${path}: ${a} vs ${b}`).toBeLessThan(0.005);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) { expect(a.length, `${path} length`).toBe(b.length); a.forEach((x, i) => close(x, b[i], `${path}[${i}]`)); return; }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) close((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`);
    return;
  }
  expect(a, path).toEqual(b);
}

const rpcBool = async (client: SupabaseClient, fn: string) => {
  const { data, error } = await client.rpc(fn);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data === true;
};

describe.skipIf(!URL)('2877 differential: server figures equal the browser formulas, role by role', () => {
  for (const email of ACCOUNTS) {
    it(email, async () => {
      const client = createClient(URL as string, KEY, { auth: { persistSession: false } });
      state.client = client;
      const { data: auth, error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
      if (error || !auth.user) throw new Error(`sign-in ${email}: ${error?.message}`);
      const { data: profile } = await client.from('profiles').select('id, role').eq('id', auth.user.id).single();
      const role = (profile as { role: string } | null)?.role ?? null;
      const mayOrder = await rpcBool(client, 'actor_may_order_purchases');
      const mayReadAllCases = await rpcBool(client, 'actor_may_read_purchase_cases');
      const hide = await rpcBool(client, 'get_hide_prices_enabled');
      const maySeePrices = !hide || await rpcBool(client, 'get_may_see_prices');
      setHidePricesActive(hide);
      setPricesHidden(!maySeePrices, true);
      const viewer = { role, userId: auth.user.id, mayOrder, mayReadAllCases, maySeePrices };

      // The old read, as the list once narrowed it for a Project Manager without organisation-wide rights.
      const scope = role === 'Project Manager' && !mayOrder && !mayReadAllCases ? { userId: auth.user.id } : undefined;
      const rows = await listProcurements({ withRefs: true, withSharedDetails: true, ...(scope ? { scope } : {}) });
      const documents = await listErpPurchases();

      for (const filters of FILTERS) {
        const want = browserProcurementList(rows, documents, viewer, filters).figures;
        const got = await getProcurementListFigures(filters);
        const { options, ...rest } = got;
        const { options: wantOptions, ...wantRest } = want;
        close(rest, wantRest, `${email} ${JSON.stringify(filters)}`);
        close(options.projects.map((p) => ({ value: p.value, label: projectDisplayName(p) })).sort((a, b) => a.label.localeCompare(b.label)), wantOptions.projects, `${email} projects`);
        close([...options.suppliers].sort((a, b) => a.label.localeCompare(b.label)), wantOptions.suppliers, `${email} suppliers`);
        close([...options.raisedBy].sort((a, b) => a.label.localeCompare(b.label)), wantOptions.raisedBy, `${email} raisedBy`);
        close([...options.categories].sort(), wantOptions.categories, `${email} categories`);
        expect(options.hasUncategorized).toBe(wantOptions.hasUncategorized);
        const pageSet = await getProcurementListPage({ ...filters, scope: 'page' }, undefined, 0, null);
        expect(pageSet.rows.map((row) => row.id), `${email} page set ${JSON.stringify(filters)}`).toEqual(browserProcurementList(rows, documents, viewer, filters).pageIds);
        for (const sort of SORTS) {
          const oracle = browserProcurementList(rows, documents, viewer, filters, sort);
          const table = await getProcurementListPage(filters, sort, 0, null);
          expect(table.total).toBe(oracle.tableIds.length);
          expect(table.rows.map((row) => row.id), `${email} table ${JSON.stringify(filters)} ${JSON.stringify(sort)}`).toEqual(oracle.tableIds);
        }
      }
      await client.auth.signOut();
    }, 600_000);
  }
});
