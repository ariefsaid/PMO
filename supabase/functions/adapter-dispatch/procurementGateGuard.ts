import { capturedPurchaseCapabilities } from '../../../pmo-portal/src/lib/adapterSeam/capabilityMap.ts';
import { checkPaymentRequestRules } from './paymentRequestGuard.ts';
/**
 * FR-PFE-010 (#1319): an org's purchase rules (organizations.procurement_gates) for every PMO-authored procurement
 * document that the ERP path would create. Same question the database asks on the transition RPC, record inserts and
 * links (procurement_gate_violation), asked here BEFORE any adapter/outbox/ERP work, because on an ERP-owned org the
 * PMO record is only written after the ERP document exists. Fails closed on any unreadable input.
 */
export type ProcurementGateClient = {
  from(table: string): { select(cols: string): { eq(c: string, v: string): { eq(c: string, v: string): { maybeSingle(): Promise<{ data: unknown; error: { message: string } | null }> } } } };
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
};
export interface ProcurementGateResult { ok: boolean; status: number; message: string }
interface GateCommand { domain: string; operation: string; record: { id: string; procurementId?: unknown; erp_doc_kind?: unknown; capturedInvoiceDocumentId?: unknown } }

const OK: ProcurementGateResult = { ok: true, status: 200, message: '' };
const FAILED: ProcurementGateResult = { ok: false, status: 422, message: 'gate-check-failed' };
const STEP_BY_KIND: Record<string, 'Ordered' | 'Received' | 'Vendor Invoiced' | 'Paid'> = {
  'purchase-order': 'Ordered', 'goods-receipt': 'Received', 'purchase-invoice': 'Vendor Invoiced', payment: 'Paid',
};

export async function checkProcurementGate(client: ProcurementGateClient, orgId: string, command: GateCommand, tier?: string): Promise<ProcurementGateResult> {
  if (command.domain !== 'procurement') return OK;
  const step = STEP_BY_KIND[String(command.record.erp_doc_kind)];
  const procurementId = command.record.procurementId;
  if (typeof procurementId !== 'string' || procurementId === '') return !step || String(command.operation) === 'revise' ? OK : FAILED;
  const { data: row, error: rowError } = await client.from('procurements').select('org_id,record_only').eq('id', procurementId).eq('org_id', orgId).maybeSingle();
  if (rowError) { console.error('[adapter-dispatch] procurement gate read failed:', rowError); return FAILED; }
  if (!row) return { ok: false, status: 422, message: 'purchase_not_found' };
  if (!capturedPurchaseCapabilities(tier).payCapturedInvoice && (row as { record_only?: boolean }).record_only) return { ok: false, status: 422, message: 'capture_tier_unsupported' };
  if (capturedPurchaseCapabilities(tier).applyStepPolicy) {
    const recordOnly = await client.rpc('record_only_step_refusal', { p_procurement_id: procurementId, p_step: String(command.record.erp_doc_kind ?? 'unknown'), p_document_id: command.record.capturedInvoiceDocumentId ?? null });
    if (recordOnly.error) return FAILED;
    if (recordOnly.data != null) return { ok: false, status: 422, message: String(recordOnly.data) };
  }
  if (!step || String(command.operation) !== 'create') return OK;
  const { data, error } = await client.rpc('procurement_gate_violation', { p_procurement_id: procurementId, p_step: step });
  if (error) { console.error('[adapter-dispatch] procurement_gate_violation failed:', error); return FAILED; }
  return data === null || data === undefined ? OK : { ok: false, status: 422, message: String(data) };
}

export interface QueuedCreateCheck { ok: boolean; message: string }
type RpcOnlyClient = Pick<ProcurementGateClient, 'rpc'>;

/**
 * The same question asked again before a QUEUED procurement create is reissued to ERP (a quarantined order, receipt or
 * vendor invoice whose recovery probe found nothing, so a new ERP document would be minted). The rules can have changed
 * since the command was queued: `procurement_create_refusal` (0373) re-checks the target step's purchase rule and, for a
 * payment, the payment rule, the recorded actor and the approved amount, under a lock on the purchase. The outbox claim
 * asks the same function for pending and failed rows. Then the rules of payment requests (`checkPaymentRequestRules`), which a replay of a pending or
 * failed row asks as well. Fails closed: an unanswerable check refuses.
 */
export async function checkQueuedProcurementCreate(
  client: RpcOnlyClient,
  orgId: string,
  command: { domain: string; operation: string; record: { id?: unknown; paymentRequestId?: unknown; invoiceId?: unknown; procurementId?: unknown; erp_doc_kind?: unknown; capturedInvoiceDocumentId?: unknown } },
  actorUserId: string | null | undefined,
): Promise<QueuedCreateCheck> {
  if (command.domain !== 'procurement' || String(command.operation) !== 'create') return { ok: true, message: '' };
  if (!(String(command.record.erp_doc_kind) in STEP_BY_KIND)) return { ok: true, message: '' };
  const procurementId = typeof command.record.procurementId === 'string' && command.record.procurementId !== ''
    ? command.record.procurementId : null;
  const { data, error } = await client.rpc('procurement_create_refusal', {
    p_org_id: orgId, p_procurement_id: procurementId, p_erp_doc_kind: command.record.erp_doc_kind, p_actor_user_id: actorUserId ?? null,
  });
  if (error) {
    console.error('[adapter-dispatch] procurement_create_refusal failed:', error);
    return { ok: false, message: 'purchase rule check failed' };
  }
  if (data !== null && data !== undefined) return { ok: false, message: `purchase rule refused: ${String(data)}` };
  // A create reads no row, so the tier is not asked.
  const rules = await checkPaymentRequestRules(client as never, orgId, '', actorUserId ?? '', command);
  return { ok: rules.ok, message: rules.message };
}
