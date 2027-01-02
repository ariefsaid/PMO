import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import { fetchAllByIds, fetchAllPages } from '@/src/lib/pagedRead';

/**
 * Three-way match DAL (#2622, migration 1018, docs/specs/three-way-match.spec.md). The rule, the payment gate and the
 * exception's separation of duties all live in the database; this module only reads a bill's match and carries a
 * person's exception approval. Nothing here sends `org_id`, an actor or a stamp.
 */

/** A refusal is classified by its machine-readable detail when it carries one, else by its SQLSTATE. */
function fail(error: { message: string; code?: string; details?: string | null }): never {
  const detail = typeof error.details === 'string' && /^[a-z][a-z0-9-]*$/.test(error.details) ? error.details : undefined;
  throw new AppError(error.message, detail ?? error.code);
}

export type BillMatchStatus = 'not_applicable' | 'matched' | 'held' | 'exception_approved';
export type BillMatchReason = 'no_lines' | 'amount_mismatch';
export type BillMatchLineReason = 'not_on_order' | 'over_received' | 'over_ordered' | 'price_variance';

export interface BillMatchLine {
  itemId: string;
  itemName: string | null;
  /** Quantities and rates as the database states them (exact decimal text); null when not on the order. */
  ordered: string | null;
  orderRate: string | null;
  received: string;
  billedToDate: string;
  billQuantity: string;
  billRate: string | null;
  billAmount: string | null;
  reasons: BillMatchLineReason[];
}

export interface BillMatch {
  status: BillMatchStatus;
  reasons: BillMatchReason[];
  lines: BillMatchLine[];
  quantityTolerancePct: string | null;
  amountTolerancePct: string | null;
  exception: { approvedBy: string; approvedAt: string; reason: string } | null;
}

export interface ThreeWayMatchSettings {
  enabled: boolean;
  quantityTolerancePct: string;
  amountTolerancePct: string;
}

export type ThreeWayMatchSettingsWrite = { enabled: boolean; quantityTolerancePct: number; amountTolerancePct: number };
export type GuardedThreeWayMatchSettingsWrite = ThreeWayMatchSettingsWrite & { expected: ThreeWayMatchSettings | null };

const STATUSES: readonly BillMatchStatus[] = ['not_applicable', 'matched', 'held', 'exception_approved'];
const text = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

/** A malformed match is an error, never a plausible status (a wrong "matched" would hide a hold). */
export function parseBillMatch(raw: unknown): BillMatch {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || !STATUSES.includes(m.status as BillMatchStatus)) {
    throw new AppError('Three-way match read: unexpected result', 'bill-match-malformed');
  }
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
  const lines = (Array.isArray(m.lines) ? m.lines : []).map((l: Record<string, unknown>) => ({
    itemId: String(l.item_id),
    itemName: text(l.item_name),
    ordered: text(l.ordered),
    orderRate: text(l.order_rate),
    received: text(l.received) ?? '0',
    billedToDate: text(l.billed_to_date) ?? '0',
    billQuantity: text(l.bill_quantity) ?? '0',
    billRate: text(l.bill_rate),
    billAmount: text(l.bill_amount),
    reasons: list(l.reasons) as BillMatchLineReason[],
  }));
  const e = m.exception as Record<string, unknown> | null | undefined;
  return {
    status: m.status as BillMatchStatus,
    reasons: list(m.reasons) as BillMatchReason[],
    lines,
    quantityTolerancePct: text(m.quantity_tolerance_pct),
    amountTolerancePct: text(m.amount_tolerance_pct),
    exception: e ? { approvedBy: String(e.approved_by), approvedAt: String(e.approved_at), reason: String(e.reason ?? '') } : null,
  };
}

/** One bill's match (Admin, Executive, Project Manager, Finance; 1018 §11). */
export async function getBillMatch(invoiceId: string): Promise<BillMatch> {
  const { data, error } = await supabase.rpc('get_bill_match', { p_invoice_id: invoiceId });
  if (error) fail(error);
  return parseBillMatch(data);
}

/** #3065: the match of every bill on a purchase, by bill id, in one call (3140); each is what `getBillMatch` answers. */
export async function getPurchaseBillMatches(procurementId: string): Promise<Map<string, BillMatch>> {
  const { data, error } = await supabase.rpc('get_purchase_bill_matches', { p_procurement_id: procurementId });
  if (error) fail(error);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new AppError('Three-way match read: unexpected result', 'bill-match-malformed');
  }
  return new Map(Object.entries(data).map(([invoiceId, match]) => [invoiceId, parseBillMatch(match)]));
}

/**
 * Approve a held bill's exception with a reason (Admin or Finance; never the bill's author nor the person who recorded
 * its lines — the database refuses with `three-way-match-own-bill` / `three-way-match-author-unknown`). Returns the match
 * as it now stands.
 */
export async function approveBillMatchException(invoiceId: string, reason: string): Promise<BillMatch> {
  const { data, error } = await supabase.rpc('approve_bill_match_exception', { p_invoice_id: invoiceId, p_reason: reason });
  if (error) fail(error);
  return parseBillMatch(data);
}

/** The organisation's match setting; null when it was never set (the match is off). */
export async function getThreeWayMatchSettings(): Promise<ThreeWayMatchSettings | null> {
  const { data, error } = await supabase.from('org_three_way_match_settings')
    .select('enabled,quantity_tolerance_pct,amount_tolerance_pct').maybeSingle();
  if (error) fail(error);
  if (!data) return null;
  return { enabled: data.enabled === true, quantityTolerancePct: String(data.quantity_tolerance_pct), amountTolerancePct: String(data.amount_tolerance_pct) };
}

// ── #2634: the Admin setting and the line editors (1357 over 1018). Nothing here sends org_id, an actor or a stamp.

/** Save the organisation's match setting (Admin only; the database refuses anyone else with 42501). */
export async function setThreeWayMatchSettings(input: { enabled: boolean; quantityTolerancePct: number; amountTolerancePct: number }): Promise<ThreeWayMatchSettings> {
  const { data, error } = await supabase.rpc('set_three_way_match_settings', {
    p_enabled: input.enabled, p_quantity_tolerance_pct: input.quantityTolerancePct, p_amount_tolerance_pct: input.amountTolerancePct,
  });
  if (error) fail(error);
  const r = data as Record<string, unknown>;
  return { enabled: r.enabled === true, quantityTolerancePct: String(r.quantity_tolerance_pct), amountTolerancePct: String(r.amount_tolerance_pct) };
}

/** Save only if the persisted settings still match the snapshot read by the editor. */
export async function setThreeWayMatchSettingsGuarded(input: GuardedThreeWayMatchSettingsWrite): Promise<ThreeWayMatchSettings> {
  const expected = input.expected;
  const { data, error } = await supabase.rpc('set_three_way_match_settings_guarded', {
    p_enabled: input.enabled, p_quantity_tolerance_pct: input.quantityTolerancePct, p_amount_tolerance_pct: input.amountTolerancePct,
    p_expected: expected === null ? null : {
      enabled: expected.enabled, quantity_tolerance_pct: expected.quantityTolerancePct, amount_tolerance_pct: expected.amountTolerancePct,
    },
  });
  if (error) fail(error);
  const r = data;
  return { enabled: r.enabled === true, quantityTolerancePct: String(r.quantity_tolerance_pct), amountTolerancePct: String(r.amount_tolerance_pct) };
}

/** How many bills of the organisation are held now (Admin only), shown before the match is switched off. */
export async function getThreeWayMatchHeldCount(): Promise<number> {
  const { data, error } = await supabase.rpc('three_way_match_held_count');
  if (error) fail(error);
  return Number(data ?? 0);
}

/** #3232: which purchases' bills the match holds — one set-based call answering the gate's own question (2878).
 *  Rows come back only for the caller's own organisation; other organisations' ids are simply absent. */
export async function getPayablesBillHold(procurementIds: readonly string[]): Promise<Map<string, boolean>> {
  const data = await fetchAllByIds(procurementIds, (group) => supabase.rpc('payables_bill_hold', { p_procurement_ids: group }));
  const holds = new Map<string, boolean>();
  for (const row of data) {
    holds.set(String(row.procurement_id), row.has_held_bill === true);
  }
  return holds;
}

/** A purchase's ordered items: the order lines the receipt and bill lines are keyed on (D-TWM-1). */
export interface OrderedItem { id: string; name: string; quantity: string; rate: string }
export async function listOrderedItems(procurementId: string): Promise<OrderedItem[]> {
  const rows = await fetchAllPages((from, to) => supabase.from('procurement_items').select('id,name,quantity,rate')
    .eq('procurement_id', procurementId).order('name').order('id').range(from, to));
  return rows.map((r) => ({ id: r.id, name: r.name ?? '', quantity: String(r.quantity), rate: String(r.rate) }));
}

/**
 * What the receipts of a purchase hold for each ordered item, as `bill_match_evaluate` counts it: a cancelled receipt does not
 * count. A receipt that the order receiving took back is not marked on the receipt, so it is still in this sum.
 */
export async function getReceivedQuantities(procurementId: string): Promise<Map<string, number>> {
  const rows = await fetchAllPages((from, to) => supabase.from('procurement_receipt_lines').select('item_id,quantity,receipt_id,procurement_receipts!inner(procurement_id,erp_docstatus,erp_cancelled_at)')
    .eq('procurement_receipts.procurement_id', procurementId).is('procurement_receipts.erp_cancelled_at', null).order('receipt_id').order('item_id').range(from, to));
  const sums = new Map<string, number>();
  for (const row of rows) if (row.procurement_receipts.erp_docstatus !== 2) sums.set(row.item_id, ((sums.get(row.item_id) ?? 0) * 1000 + Number(row.quantity) * 1000) / 1000);
  return sums;
}

/**
 * The lines already recorded for a receipt (kind `receipt`) or a bill (kind `bill`), for the editor to start from. The
 * editor replaces every line on save, so a list cut at one page would lose the rest.
 */
export interface MatchLineInput { itemId: string; quantity: string; rate?: string }
export async function getRecordedMatchLines(kind: 'receipt' | 'bill', id: string): Promise<MatchLineInput[]> {
  if (kind === 'receipt') {
    const rows = await fetchAllPages((from, to) => supabase.from('procurement_receipt_lines').select('item_id,quantity')
      .eq('receipt_id', id).order('item_id').range(from, to));
    return rows.map((r) => ({ itemId: r.item_id, quantity: String(r.quantity) }));
  }
  const rows = await fetchAllPages((from, to) => supabase.from('procurement_bill_match_lines').select('item_id,quantity,rate')
    .eq('invoice_id', id).order('item_id').range(from, to));
  return rows.map((r) => ({ itemId: r.item_id, quantity: String(r.quantity), rate: String(r.rate) }));
}

/** Replace a receipt's lines (receipt roles). `opened` = the lines the form started from: the database refuses an older copy (SAV_CHANGED, #3798). Returns nothing the screen needs; it refreshes the bills' matches. */
export async function recordReceiptMatchLines(receiptId: string, lines: Array<{ itemId: string; quantity: number }>, opened?: readonly MatchLineInput[]): Promise<void> {
  const { error } = await supabase.rpc('record_receipt_match_lines', { p_receipt_id: receiptId, p_lines: lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity })),
    ...(opened ? { p_expected_lines: opened.map((l) => ({ item_id: l.itemId, quantity: l.quantity })) } : {}) });
  if (error) fail(error);
}

/** Replace a bill's match lines (bill roles); returns the match as it now stands so a cleared hold shows at once. */
export async function recordBillMatchLines(invoiceId: string, lines: Array<{ itemId: string; quantity: number; rate: number }>, opened?: readonly MatchLineInput[]): Promise<BillMatch> {
  const { data, error } = await supabase.rpc('record_bill_match_lines', {
    p_invoice_id: invoiceId, p_lines: lines.map((l) => ({ item_id: l.itemId, quantity: l.quantity, rate: l.rate })),
    ...(opened ? { p_expected_lines: opened.map((l) => ({ item_id: l.itemId, quantity: l.quantity, rate: l.rate })) } : {}),
  });
  if (error) fail(error);
  return parseBillMatch(data);
}
