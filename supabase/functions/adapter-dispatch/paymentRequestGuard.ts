// Payment requests in an organisation whose ERP owns supplier bills. Two checks of the dispatch, both before any outbox row:
//   enforcePaymentRequestPayer  a payment is refused for the person who requested or approved it, on a live command and on a replay
//   preparePaymentRequestBill   the one ERP bill of an approved request is built from the database, and a retry continues the stored command
//
// Both fail closed: a missing answer, an error or a timeout refuses. The database decides and the payload never does: the actor is the verified
// JWT subject (or the stored actor of a replay), and the facts of a bill come from payment_request_erp_bill_facts under the caller's own token.
import type { AdapterCommand, PmoRecord } from '../../../pmo-portal/src/lib/adapterSeam/contract.ts';
import { ODOO_TIER } from '../../../pmo-portal/src/lib/adapterSeam/odoo/connectAdapter.ts';
import { requestBillTaxesMatch } from '../../../pmo-portal/src/lib/adapterSeam/odoo/procurementAdapter.ts';
import {
  isPaymentRequestBill, parsePaymentRequestBill, paymentRequestBillCommand, paymentRequestBillForTier,
  type PaymentRequestBillCommand, type PaymentRequestBillFacts,
} from '../../../pmo-portal/src/lib/adapterSeam/paymentRequestBill.ts';

type Answer = { data: unknown; error: { code?: string; message: string } | null };

export interface PaymentRequestRpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
}
interface Query {
  eq(column: string, value: string): Query;
  in(column: string, values: string[]): { limit(rows: number): PromiseLike<Answer> };
  maybeSingle(): PromiseLike<Answer>;
}
/** The service client: the stored command, the mirrored Odoo taxes and the history of the request. */
export interface PaymentRequestClient {
  from(table: string): { select(columns: string): Query; insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }> };
}

export interface PaymentRequestGuardResult {
  ok: boolean;
  status: number;
  message: string;
}
export interface PaymentRequestBillResult extends PaymentRequestGuardResult {
  /** The payload of the command that this press continues. Absent when the command is new. */
  stored?: PmoRecord;
}

const PASS = { ok: true, status: 200, message: '' };
const refused = (status: number, message: string): PaymentRequestGuardResult => ({ ok: false, status, message });
const ANSWER_TIMEOUT_MS = 10_000;

/** The answer of one call, or null when it threw, did not answer in time or answered nothing readable. */
async function answerOf<T extends object>(ask: () => PromiseLike<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
    return (await Promise.race([ask(), timeout])) ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ── The payer ────────────────────────────────────────────────────────────────────────────────────────────────

const PAYER_IS_THE_REASON = /^PR_PAYER_(REQUESTER|APPROVER):/;

/**
 * May this person make this supplier payment? `payment_request_payer_refusal` returns the reason, or null when the payment may go on. A payment
 * that names no bill is asked for the whole purchase. An Admin is asked like everyone else.
 */
export async function enforcePaymentRequestPayer(
  client: PaymentRequestRpcClient, record: Record<string, unknown>, actorUserId: string, timeoutMs = ANSWER_TIMEOUT_MS,
): Promise<PaymentRequestGuardResult> {
  const FAILED = refused(422, 'payment-request-payer-check-failed');
  const { procurementId } = record;
  const invoiceId = record.invoiceId ?? null;
  if (typeof procurementId !== 'string' || !procurementId || (invoiceId !== null && (typeof invoiceId !== 'string' || !invoiceId))) return FAILED;
  const answer = await answerOf(() => client.rpc('payment_request_payer_refusal', { p_procurement_id: procurementId, p_invoice_id: invoiceId, p_actor: actorUserId }), timeoutMs);
  if (!answer || answer.error) return FAILED;
  if (answer.data === null) return PASS;
  if (typeof answer.data !== 'string' || !answer.data) return FAILED;
  return refused(PAYER_IS_THE_REASON.test(answer.data) ? 403 : 422, answer.data);
}

// ── The bill ─────────────────────────────────────────────────────────────────────────────────────────────────

const CHECK_FAILED = refused(422, 'payment-request-check-failed');
const FACTS_STATUS: Readonly<Record<string, number>> = { '42501': 403, P0002: 404, '23514': 422, P0001: 422 };

/** The fields that make two commands the same bill. The chosen Odoo taxes are not among them: they were checked when the command was stored. */
function billIdentity(bill: PaymentRequestBillCommand): string {
  const { vatAmount, withheldAmount, pphType } = bill.taxAmounts;
  return JSON.stringify([bill.paymentRequestId, bill.procurementId, bill.amount, bill.currency, vatAmount, withheldAmount, pphType]);
}

/** True when the chosen Odoo taxes, at the rates of the mirrored directory, give the VAT and the withheld tax of the request. */
async function chosenTaxesMatch(client: PaymentRequestClient, orgId: string, bill: PaymentRequestBillCommand, timeoutMs: number): Promise<boolean> {
  const ids = bill.taxAmounts.taxIds ?? [];
  if (ids.length === 0) return requestBillTaxesMatch(bill, []);
  const answer = await answerOf(() => client.from('external_master_records').select('external_id,attrs')
    .eq('org_id', orgId).eq('external_tier', ODOO_TIER).eq('kind', 'tax').in('external_id', ids)
    .limit(ids.length), timeoutMs); // bounded: one row per chosen id, and a missing row is refused below
  if (!answer || answer.error || !Array.isArray(answer.data)) return false;
  const rows = answer.data as Array<{ external_id: string; attrs: { amount?: unknown } | null }>;
  const rates = ids.map((id) => rows.find((row) => row.external_id === id)?.attrs?.amount);
  return rates.every((rate): rate is number => typeof rate === 'number') && requestBillTaxesMatch(bill, rates.map((rate) => ({ rate })));
}

/**
 * Prepare the command of a payment request bill. The approver, or an Admin who presses "send again", may do it while the request waits for its
 * bill. The record is replaced by the facts of the database. When the same command is already stored, its payload is returned and the dispatch
 * continues it: the amount, the supplier and the key stay the same, so the ERP never gets a second bill. Every press is written in the history.
 * A command without a payment request is left as it is, with no read.
 */
export async function preparePaymentRequestBill(args: {
  callerClient: PaymentRequestRpcClient; serviceClient: PaymentRequestClient; orgId: string; userId: string; tier: string; command: AdapterCommand; timeoutMs?: number;
}): Promise<PaymentRequestBillResult> {
  const { callerClient, serviceClient, orgId, userId, tier, command, timeoutMs = ANSWER_TIMEOUT_MS } = args;
  const sent = command.record as Record<string, unknown>;
  if (command.domain !== 'procurement' || !isPaymentRequestBill(sent)) return PASS;
  const requestId = sent.paymentRequestId;
  if (command.operation !== 'create' || sent.erp_doc_kind !== 'purchase-invoice' || typeof requestId !== 'string' || sent.id !== requestId || command.idempotencyKey !== requestId) {
    return refused(422, 'payment request bill: the record, the key and the request are not the same');
  }

  const facts = await answerOf(() => callerClient.rpc('payment_request_erp_bill_facts', { p_request_id: requestId }), timeoutMs);
  const status = facts?.error ? FACTS_STATUS[facts.error.code ?? ''] : undefined;
  if (status) return refused(status, facts!.error!.message);
  if (!facts || facts.error || !facts.data || typeof facts.data !== 'object') return CHECK_FAILED;

  const row = await answerOf(() => serviceClient.from('external_command_outbox').select('operation,external_tier,payload')
    .eq('org_id', orgId).eq('domain', command.domain).eq('pmo_record_id', requestId).eq('idempotency_key', requestId).maybeSingle(), timeoutMs);
  if (!row || row.error) return CHECK_FAILED;

  const taxIds = (sent.taxAmounts as { taxIds?: string[] } | null | undefined)?.taxIds;
  let bill: PaymentRequestBillCommand;
  try {
    bill = paymentRequestBillCommand(facts.data as PaymentRequestBillFacts, tier === ODOO_TIER ? taxIds : undefined);
  } catch (error) {
    return refused(422, (error as Error).message);
  }
  if (bill.paymentRequestId !== requestId || bill.procurementId !== sent.procurementId) return refused(422, 'payment request bill: it belongs to another purchase');

  let stored: PmoRecord | undefined;
  if (row.data) {
    const saved = row.data as { operation?: unknown; external_tier?: unknown; payload?: PmoRecord | null };
    try {
      if (saved.operation !== 'create' || saved.external_tier !== tier || saved.payload?.id !== requestId
        || billIdentity(parsePaymentRequestBill(saved.payload)) !== billIdentity(bill)) throw new Error('another command');
    } catch {
      return refused(422, 'idempotency-key-payload-mismatch');
    }
    stored = saved.payload;
  } else if (tier === ODOO_TIER && !(await chosenTaxesMatch(serviceClient, orgId, bill, timeoutMs))) {
    // Before the command is stored, because a stored command keeps its taxes.
    return refused(422, 'payment request bill: the chosen taxes do not give the VAT and the withheld tax of the request');
  }

  const event = await answerOf(() => serviceClient.from('payment_request_events')
    .insert({ org_id: orgId, request_id: requestId, kind: stored ? 'bill_sent_again' : 'bill_sent', actor_id: userId, data: {} }), timeoutMs);
  if (!event || event.error) return CHECK_FAILED;

  command.record = { ...paymentRequestBillForTier(bill, tier), id: requestId };
  return stored ? { ...PASS, stored } : PASS;
}
