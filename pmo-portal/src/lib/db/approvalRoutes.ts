import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import type { ApprovalRoute } from '@/src/lib/procurement/approvalRoute';

interface RouteRpcRow {
  procurement_id: string;
  route: ApprovalRoute['route'];
  reason: ApprovalRoute['reason'];
  approvers: { id: string; full_name: string; for_name?: string | null }[] | null;
  request_amount: number | string;
  line_budget: number | string | null;
  line_used: number | string | null;
}

const num = (v: number | string | null): number | null => (v == null ? null : Number(v));

/**
 * #803 FR-APR-021 — one RPC for every listed request (internal step of `attachApprovalRoutes`,
 * OE17R02-002: not a supported public entry point). org_id is NEVER sent: the RPC is SECURITY
 * INVOKER and procurements RLS is the org boundary.
 */
async function getProcurementApprovalRoutes(ids: string[], client: typeof supabase = supabase): Promise<ApprovalRoute[]> {
  if (ids.length === 0) return [];
  const { data, error } = await client.rpc('get_procurement_approval_routes', { p_ids: ids });
  if (error) throw toAppError(error);
  return ((data ?? []) as RouteRpcRow[]).map(toApprovalRoute);
}

function toApprovalRoute(r: RouteRpcRow): ApprovalRoute {
  return {
    procurementId: r.procurement_id,
    route: r.route,
    reason: r.reason,
    approvers: (r.approvers ?? []).map((a) => ({ id: a.id, fullName: a.full_name, forName: a.for_name ?? null })),
    requestAmount: Number(r.request_amount),
    lineBudget: num(r.line_budget),
    lineUsed: num(r.line_used),
  };
}

/** The Approvals inbox's form of `attachApprovalRoutes`: the route rows arrive with the cases (`approvals_inbox()`). */
export function attachRawApprovalRoutes<T extends { id: string }>(rows: T[], rawRoutes: unknown[]): (T & { approvalRoute?: ApprovalRoute })[] {
  const byId = new Map((rawRoutes as RouteRpcRow[]).map((r) => [r.procurement_id, toApprovalRoute(r)]));
  return rows.map((r) => {
    const route = byId.get(r.id);
    return route ? { ...r, approvalRoute: route } : r;
  });
}

export interface EarlyRoutes { ids: Set<string>; routes: ApprovalRoute[] }

/**
 * The routes of the requests a list is about to show, read from their ids alone while the full rows still download.
 * Null when either read fails: `attachApprovalRoutes` then reads them for the rows, as it does without this.
 */
export async function readRoutesBesideRows(requestedIds: PromiseLike<{ data: { id: string }[] | null; error: unknown }>, client: typeof supabase = supabase): Promise<EarlyRoutes | null> {
  try {
    const { data, error } = await requestedIds;
    if (error || !data) return null;
    const ids = data.map((row) => row.id);
    return { ids: new Set(ids), routes: await getProcurementApprovalRoutes(ids, client) };
  } catch {
    return null;
  }
}

/**
 * Attach each Requested row's route (FR-APR-030/032), one RPC for the whole page (NFR-APR-003).
 * ponytail: a failed read leaves rows unrouted — the UI then applies the OD-PROC-1 role matrix
 * (FR-APR-035) while transition_procurement still enforces routing, so this degrades the hint, never
 * the control. Ceiling: a persistent RPC failure shows Approve to people the server will refuse.
 */
export async function attachApprovalRoutes<T extends { id: string; status: string }>(
  rows: T[],
  client: typeof supabase = supabase,
  early?: Promise<EarlyRoutes | null>,
): Promise<(T & { approvalRoute?: ApprovalRoute })[]> {
  const ids = rows.filter((r) => r.status === 'Requested').map((r) => r.id);
  if (ids.length === 0) return rows;
  let routes: ApprovalRoute[];
  try {
    const known = await early;
    // A request submitted between the two reads is not in the early answer, so its route is read here.
    const missing = known ? ids.filter((id) => !known.ids.has(id)) : ids;
    routes = [...(known?.routes ?? []), ...await getProcurementApprovalRoutes(missing, client)];
  } catch {
    return rows;
  }
  const requested = new Set(ids);
  const byId = new Map(routes.filter((r) => requested.has(r.procurementId)).map((r) => [r.procurementId, r]));
  return rows.map((r) => {
    const route = byId.get(r.id);
    return route ? { ...r, approvalRoute: route } : r;
  });
}
