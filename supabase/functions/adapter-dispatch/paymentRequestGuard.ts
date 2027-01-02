// Payment requests in an organisation whose ERP owns supplier bills. The checks of the dispatch, all before any outbox row:
//   checkPaymentRequestRules    who may send a payment, and whether a bill may be written. A live command, a replay and a reissue call it.
//   preparePaymentRequestBill   the one ERP bill of an approved request is built from the database, and a retry continues the stored command
//
// They fail closed: a missing answer, an error or a timeout refuses. The database decides and the payload never does: the actor is the verified
// JWT subject (or the stored actor of a replay), and the facts of a bill come from payment_request_erp_bill_facts under the caller's own token.
import type { AdapterCommand, PmoRecord } from '../../../pmo-portal/src/lib/adapterSeam/contract.ts';
import { requestBillTaxesMatch } from '../../../pmo-portal/src/lib/adapterSeam/odoo/procurementAdapter.ts';
import {
  billTaxesAreDirectoryIds, isPaymentRequestBill, parsePaymentRequestBill, paymentRequestBillCommand, paymentRequestBillForTier,
  type PaymentRequestBillCommand, type PaymentRequestBillFacts,
} from '../../../pmo-portal/src/lib/adapterSeam/paymentRequestBill.ts';

import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import { PAYER_IS_APPROVER } from './paymentGate.ts';

type Answer = { data: unknown; error: { code?: string; message: string } | null };

export interface PaymentRequestRpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<Answer>;
}
interface Query {
  eq(column: string, value: string): Query;
  in(column: string, values: string[]): { limit(rows: number): PromiseLike<Answer> };
  maybeSingle(): PromiseLike<Answer>;
}
/** The service client: the stored command, the mirrored tax directory and the history of the request. */
export interface PaymentRequestClient {
  from(table: string): { select(columns: string): Query; insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }> };
}

export interface PaymentRequestGuardResult {
  ok: boolean;
  status: number;
  message: string;
}
export type BillPress = 'bill_sent' | 'bill_sent_again';
export interface PaymentRequestBillResult extends PaymentRequestGuardResult {
  /** The payload of the command that this press continues. Absent when the command is new. */
  stored?: PmoRecord;
  storedState?: string;
  /** Writes who pressed it in the history of the request. Call it when the command is in the outbox; it throws when the history cannot record it. */
  recordPress?: (kind: BillPress) => Promise<void>;
}

const PASS = { ok: true, status: 200, message: '' };
const refused = (status: number, message: string): PaymentRequestGuardResult => ({ ok: false, status, message });
const CHECK_FAILED = refused(422, 'payment-request-check-failed');
const PAYER_CHECK_FAILED = refused(422, 'payment-request-payer-check-failed');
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
  const { procurementId } = record;
  const invoiceId = record.invoiceId ?? null;
  if (typeof procurementId !== 'string' || !procurementId || (invoiceId !== null && (typeof invoiceId !== 'string' || !invoiceId))) return PAYER_CHECK_FAILED;
  const answer = await answerOf(() => client.rpc('payment_request_payer_refusal', { p_procurement_id: procurementId, p_invoice_id: invoiceId, p_actor: actorUserId }), timeoutMs);
  if (!answer || answer.error) return PAYER_CHECK_FAILED;
  if (answer.data === null) return PASS;
  if (typeof answer.data !== 'string' || !answer.data) return PAYER_CHECK_FAILED;
  return refused(PAYER_IS_THE_REASON.test(answer.data) ? 403 : 422, answer.data);
}

// ── The rules for one command ────────────────────────────────────────────────────────────────────────────────

/** One command, live or stored. A stored one has no key here: its key was checked when it was stored. */
interface RuledCommand { domain: string; operation: string; record: Record<string, unknown>; idempotencyKey?: string }
interface PayTarget { procurementId: unknown; invoiceId: unknown }
const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * What a change of a payment pays: the stored purchase and bill, and each other purchase or bill that the command names. Null when one of them
 * cannot be read, and the command is then refused.
 */
async function changedPaymentTargets(client: PaymentRequestClient, orgId: string, tier: string, record: Record<string, unknown>, timeoutMs: number): Promise<PayTarget[] | null> {
  if (!isText(record.id)) return null;
  const paymentId = record.id;
  const row = await answerOf(() => client.from('payments').select('procurement_id,invoice_id').eq('org_id', orgId).eq('id', paymentId).maybeSingle(), timeoutMs);
  const stored = row && !row.error ? row.data as { procurement_id?: unknown; invoice_id?: unknown } | null : null;
  if (!stored || !isText(stored.procurement_id)) return null;
  const targets: PayTarget[] = [{ procurementId: stored.procurement_id, invoiceId: stored.invoice_id ?? null }];

  const procurementId = record.procurementId ?? stored.procurement_id;
  const samePurchase = procurementId === stored.procurement_id;
  const invoiceId = record.invoiceId ?? (samePurchase ? stored.invoice_id ?? null : null);
  if (!samePurchase || invoiceId !== targets[0].invoiceId) targets.push({ procurementId, invoiceId });

  const references = record.references ?? [];
  if (!Array.isArray(references)) return null;
  const names = [...new Set(references.map((reference) => (reference as { reference_name?: unknown } | null)?.reference_name))];
  if (!names.every(isText)) return null;
  if (names.length === 0) return targets;
  const refs = await answerOf(() => client.from('external_refs').select('external_record_id,pmo_record_id').eq('org_id', orgId).eq('external_tier', tier)
    .eq('domain', 'procurement').in('external_record_id', names).limit(names.length), timeoutMs); // bounded: one row per name, and a missing row refuses
  const ids = refs && !refs.error && Array.isArray(refs.data) ? (refs.data as Array<{ pmo_record_id: string }>).map((ref) => ref.pmo_record_id) : [];
  if (ids.length !== names.length) return null;
  const bills = await answerOf(() => client.from('procurement_invoices').select('id,procurement_id').eq('org_id', orgId).in('id', ids).limit(ids.length), timeoutMs); // bounded: one row per id
  if (!bills || bills.error || !Array.isArray(bills.data) || bills.data.length !== ids.length) return null;
  return [...targets, ...(bills.data as Array<{ id: string; procurement_id: string }>).map((bill) => ({ procurementId: bill.procurement_id, invoiceId: bill.id }))];
}

/** The person rule and the payer rule for one payment command. A create asks the person rule in enforcePaymentGate and at the claim of its stored row. */
async function checkPayment(
  client: PaymentRequestRpcClient & PaymentRequestClient, orgId: string, tier: string, actorUserId: string, command: RuledCommand, timeoutMs: number,
): Promise<PaymentRequestGuardResult> {
  if (command.operation === 'create') return enforcePaymentRequestPayer(client, command.record, actorUserId, timeoutMs);
  const targets = await changedPaymentTargets(client, orgId, tier, command.record, timeoutMs);
  if (!targets) return PAYER_CHECK_FAILED;
  for (const target of targets) {
    const person = await answerOf(() => client.rpc('procurement_amount_approver', { p_proc: target.procurementId, p_uid: actorUserId }), timeoutMs);
    if (!person || person.error || typeof person.data !== 'boolean') return PAYER_CHECK_FAILED;
    if (person.data) return refused(403, PAYER_IS_APPROVER);
    const payer = await enforcePaymentRequestPayer(client, { ...target }, actorUserId, timeoutMs);
    if (!payer.ok) return payer;
  }
  return PASS;
}

/** `payment_request_erp_bill_refusal` decides whether the bill may be written. */
async function checkBill(client: PaymentRequestRpcClient, orgId: string, command: RuledCommand, timeoutMs: number): Promise<PaymentRequestGuardResult> {
  const { record } = command;
  const answer = await answerOf(() => client.rpc('payment_request_erp_bill_refusal', {
    p_org_id: orgId, p_creates: command.operation === 'create', p_record_id: record.id ?? null, p_key: command.idempotencyKey ?? null,
    p_procurement_id: record.procurementId ?? null, p_payment_request_id: record.paymentRequestId ?? null,
  }), timeoutMs);
  if (!answer || answer.error) return CHECK_FAILED;
  if (answer.data === null) return PASS;
  return isText(answer.data) ? refused(422, answer.data) : CHECK_FAILED;
}

/**
 * The rules of payment requests for one procurement command. A payment command asks who pays, and a bill command asks whether the bill may be
 * written. A cancel gives no money out and a submit changes no fact of a bill, so they ask nothing. An unknown verb is asked like an amend.
 */
export async function checkPaymentRequestRules(
  client: PaymentRequestRpcClient & PaymentRequestClient, orgId: string, tier: string, actorUserId: string, command: RuledCommand, timeoutMs = ANSWER_TIMEOUT_MS,
): Promise<PaymentRequestGuardResult> {
  const verb = command.operation === 'transition' ? command.record.verb : undefined;
  if (command.domain !== 'procurement' || verb === 'cancel') return PASS;
  if (command.record.erp_doc_kind === 'payment') return checkPayment(client, orgId, tier, actorUserId, command, timeoutMs);
  if (command.record.erp_doc_kind === 'purchase-invoice' && verb !== 'submit') return checkBill(client, orgId, command, timeoutMs);
  return PASS;
}

// ── The bill ─────────────────────────────────────────────────────────────────────────────────────────────────

const FACTS_STATUS: Readonly<Record<string, number>> = { '42501': 403, P0002: 404, '23514': 422, P0001: 422 };

/** The fields that make two commands the same bill. The chosen directory taxes are not among them: they were checked when the command was stored. */
function billIdentity(bill: PaymentRequestBillCommand): string {
  const { vatAmount, withheldAmount, pphType } = bill.taxAmounts;
  return JSON.stringify([bill.paymentRequestId, bill.procurementId, bill.amount, bill.currency, vatAmount, withheldAmount, pphType]);
}

/** True when the chosen taxes, at the rates of the mirrored directory, give the VAT and the withheld tax of the request. */
async function chosenTaxesMatch(client: PaymentRequestClient, orgId: string, tier: string, bill: PaymentRequestBillCommand, timeoutMs: number): Promise<boolean> {
  const ids = bill.taxAmounts.taxIds ?? [];
  if (ids.length === 0) return requestBillTaxesMatch(bill, []);
  const answer = await answerOf(() => client.from('external_master_records').select('external_id,attrs')
    .eq('org_id', orgId).eq('external_tier', tier).eq('kind', 'tax').in('external_id', ids)
    .limit(ids.length), timeoutMs); // bounded: one row per chosen id, and a missing row is refused below
  if (!answer || answer.error || !Array.isArray(answer.data)) return false;
  const rows = answer.data as Array<{ external_id: string; attrs: { amount?: unknown } | null }>;
  const rates = ids.map((id) => rows.find((row) => row.external_id === id)?.attrs?.amount);
  return rates.every((rate): rate is number => typeof rate === 'number') && requestBillTaxesMatch(bill, rates.map((rate) => ({ rate })));
}

/**
 * Prepare the command of a payment request bill. The approver, or an Admin who presses "send again", may do it while the request waits for its
 * bill. The record is replaced by the facts of the database. When the same command is already stored, its payload is returned and the dispatch
 * continues it: the amount, the supplier and the key stay the same, so the ERP never gets a second bill. `recordPress` writes a press in the history.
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

  const row = await answerOf(() => serviceClient.from('external_command_outbox').select('operation,external_tier,state,payload')
    .eq('org_id', orgId).eq('domain', command.domain).eq('pmo_record_id', requestId).eq('idempotency_key', requestId).maybeSingle(), timeoutMs);
  if (!row || row.error) return CHECK_FAILED;

  const taxIds = (sent.taxAmounts as { taxIds?: string[] } | null | undefined)?.taxIds;
  let bill: PaymentRequestBillCommand;
  try {
    bill = paymentRequestBillCommand(facts.data as PaymentRequestBillFacts, billTaxesAreDirectoryIds(tier) ? taxIds : undefined);
  } catch (error) {
    return refused(422, (error as Error).message);
  }
  if (bill.paymentRequestId !== requestId || bill.procurementId !== sent.procurementId) return refused(422, 'payment request bill: it belongs to another purchase');

  let stored: PmoRecord | undefined;
  let storedState: string | undefined;
  if (row.data) {
    const saved = row.data as { operation?: unknown; external_tier?: unknown; state?: string; payload?: PmoRecord | null };
    try {
      if (saved.operation !== 'create' || saved.external_tier !== tier || saved.payload?.id !== requestId
        || billIdentity(parsePaymentRequestBill(saved.payload)) !== billIdentity(bill)) throw new Error('another command');
    } catch {
      return refused(422, 'idempotency-key-payload-mismatch');
    }
    stored = saved.payload;
    storedState = saved.state;
  } else if (billTaxesAreDirectoryIds(tier) && !(await chosenTaxesMatch(serviceClient, orgId, tier, bill, timeoutMs))) {
    // Before the command is stored, because a stored command keeps its taxes.
    return refused(422, 'payment request bill: the chosen taxes do not give the VAT and the withheld tax of the request');
  }

  const recordPress = async (kind: BillPress): Promise<void> => {
    const event = await answerOf(() => serviceClient.from('payment_request_events')
      .insert({ org_id: orgId, request_id: requestId, kind, actor_id: userId, data: {} }), timeoutMs);
    if (!event || event.error) throw new AppError(CHECK_FAILED.message, 'commit-rejected');
  };
  command.record = { ...paymentRequestBillForTier(bill, tier), id: requestId };
  return { ...PASS, recordPress, ...(stored ? { stored, storedState } : {}) };
}
