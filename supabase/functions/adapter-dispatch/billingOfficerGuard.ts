/**
 * 2895 (OD-SCOPE-3 amendment): the Billing Officer job role runs billing steps and raises the customer invoice; Finance
 * makes every other decision. In PMO the refusal sits on the rows each decision writes, but a command dispatched to a
 * connected accounting system is written by the service role, where those triggers see no user. So the dispatch asks
 * the same held-key test itself, before any outbox or ERP write: with the caller's token on a live request
 * (actor_holds_job_role), and for the stored actor on replay (billing_officer_key_held, service role only).
 * Any read error refuses (fail closed). A person with no key is never refused here.
 */
export const BILLING_OFFICER_REFUSAL = 'the Billing Officer runs billing steps; Finance makes this decision';

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** The command kinds the role may not send: a supplier payment, a customer receipt (any operation), an invoice cancel, a journal. */
export function billingOfficerRefusedCommand(domain: string, record: Record<string, unknown> | null | undefined): boolean {
  const kind = record?.erp_doc_kind;
  if (domain === 'procurement') return kind === 'payment';
  if (domain === 'revenue') return kind === 'incoming-payment' || (kind === 'sales-invoice' && record?.verb === 'cancel');
  return domain === 'accounting';
}

/** Live request: the caller's own token answers whether they hold the key. True = refuse. */
export async function callerIsBillingOfficer(callerClient: RpcClient): Promise<boolean> {
  const held = await callerClient.rpc('actor_holds_job_role', { p_key: 'billing_officer' });
  return held.error != null || held.data !== false;
}

/** Replay: the stored actor, read by the service role. True = refuse. */
export async function actorIsBillingOfficer(serviceClient: RpcClient, actorUserId: string): Promise<boolean> {
  const held = await serviceClient.rpc('billing_officer_key_held', { p_user: actorUserId });
  return held.error != null || held.data !== false;
}
