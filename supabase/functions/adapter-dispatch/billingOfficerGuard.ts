/**
 * 2895 (OD-SCOPE-3 amendment): the Billing Officer job role runs billing steps and raises the customer invoice; Finance
 * makes every other decision. In PMO the refusal sits on the rows each decision writes, but a command dispatched to a
 * connected accounting system is written by the service role, where those triggers see no user. So the dispatch asks
 * the same held-key test itself, for every command outside the allowlist below, before any outbox or ERP write: with the caller's token on a live request
 * (actor_holds_job_role), and for the stored actor on replay (billing_officer_key_held, service role only).
 * Any read error refuses (fail closed). A person with no key is never refused here.
 */
import { EQUIPMENT_KIND_DOMAIN } from '../../../pmo-portal/src/lib/adapterSeam/odoo/assets/kinds.ts';
import { INVENTORY_DOMAIN, STOCK_DOC_KIND } from '../../../pmo-portal/src/lib/adapterSeam/odoo/stock/constants.ts';

export const BILLING_OFFICER_REFUSAL = 'the Billing Officer runs billing steps; Finance makes this decision';

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/**
 * Non-finance kinds pass to their ordinary gates: purchasing paperwork short of the bill and the payment, master data
 * (supplier, customer, contact, employee), timesheets (the person's own hours; another person's follow their own approval
 * gate), equipment and stock. Each must arrive under its own domain. Payments, receipts, bills, journals, expense and site
 * cash postings, budgets and every sales-invoice command except raising one are finance: refused for the key holder.
 */
const NON_FINANCE_KINDS: Readonly<Record<string, string>> = {
  'purchase-request': 'procurement', rfq: 'procurement', quotation: 'procurement', 'purchase-order': 'procurement',
  'goods-receipt': 'procurement', supplier: 'companies', customer: 'companies', contact: 'companies',
  timesheet: 'timesheets', employee: 'timesheets', ...EQUIPMENT_KIND_DOMAIN, [STOCK_DOC_KIND]: INVENTORY_DOMAIN,
};

/**
 * Allowlist by class, fail closed: a key holder may raise a customer invoice (revenue `sales-invoice` create, no verb),
 * send any non-finance kind above under its own domain, and send task commands. Every other kind, operation or verb,
 * and any kind added later, is refused.
 */
export function billingOfficerAllowedCommand(domain: string, operation: string | null | undefined, record: Record<string, unknown> | null | undefined): boolean {
  const kind = record?.erp_doc_kind;
  if (domain === 'revenue' && kind === 'sales-invoice') return operation === 'create' && record?.verb == null;
  if (domain === 'tasks') return true;
  return typeof kind === 'string' && Object.hasOwn(NON_FINANCE_KINDS, kind) && NON_FINANCE_KINDS[kind] === domain;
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
