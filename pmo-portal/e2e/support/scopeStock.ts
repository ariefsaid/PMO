// Stock and material-request fixtures for the scope journeys that run in a throwaway organisation (see scopeOrg.ts).
// The ledger is append-only for a login, so these journeys keep it in an organisation that is deleted whole at the end.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { need, ok } from './jobFixtures';
import type { ScopeActor } from './scopeOrg';

/** A client signed in as the job-role login: the stock and request functions refuse a service-role call (they need auth.uid()). */
export async function clientFor(actor: ScopeActor): Promise<SupabaseClient> {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('clientFor needs SUPABASE_URL and VITE_SUPABASE_ANON_KEY: run it via scripts/e2e-local.sh');
  const client = createClient(url, anon, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: actor.email, password: actor.password });
  if (error) throw error;
  return client;
}

export async function stockItem(svc: SupabaseClient, orgId: string, code: string, name = code, extra: Record<string, unknown> = {}) {
  const unit = need('unit', await svc.from('stock_units').insert({ org_id: orgId, code: `U-${code}`, name: `${code} unit`, whole_only: true }).select('id').single());
  return need('item', await svc.from('stock_items').insert({ org_id: orgId, code, name, unit_id: unit.id, ...extra }).select('id, code, name').single()) as { id: string; code: string; name: string };
}

export async function warehouse(svc: SupabaseClient, orgId: string, code: string, kind: 'central' | 'site' | 'yard' | 'staging' | 'vendor', projectId?: string) {
  return need('warehouse', await svc.from('stock_warehouses').insert({ org_id: orgId, code, name: `${code} name`, kind, ...(projectId ? { project_id: projectId } : {}) }).select('id, code, name').single()) as { id: string; code: string; name: string };
}

/** A posted receipt of `qty` into a warehouse, made by `as` (a keeper or an administrator login). */
export async function receive(as: SupabaseClient, warehouseId: string, itemId: string, qty: string, cost = '25') {
  const r = await as.rpc('create_stock_document', {
    p_header: { kind: 'receive', warehouse_id: warehouseId }, p_lines: [{ item_id: itemId, quantity: qty, unit_cost: cost }], p_post: true, p_client_request_id: randomUUID(),
  });
  ok('receive', r);
  return r.data as string;
}

/** A project of the organisation with `titles.length` issued work orders (USD, no contract lines). */
export async function orgProject(svc: SupabaseClient, orgId: string, run: string, titles: string[], managerId?: string) {
  const project = need('project', await svc.from('projects').insert({ org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', ...(managerId ? { project_manager_id: managerId } : {}) }).select('id').single());
  const workOrders: { id: string; number: string; title: string }[] = [];
  for (const [i, title] of titles.entries()) {
    const id = randomUUID(); const number = `WO-${run.slice(-6)}-${i + 1}`;
    ok('work order', await svc.from('work_orders').insert({
      id, org_id: orgId, project_id: project.id, title: `${run} ${title}`, status: 'Issued', wo_number: number,
      issued_at: new Date().toISOString(), order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    workOrders.push({ id, number, title: `${run} ${title}` });
  }
  return { projectId: project.id as string, name: `${run} project`, workOrders };
}
