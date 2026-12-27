import { supabase } from '@/src/lib/supabase/client';
import { BY_IDS_CHUNK } from './limits';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { revenueRefusalCode } from '@/src/lib/db/revenueNative';
import type { Tables, TablesUpdate } from '@/src/lib/supabase/database.types';
import type { AllocationFacts, ContractLineFacts, EarningBasis, ProjectBillingFacts } from '@/src/lib/progressBilling';

/**
 * Progress-billing DAL (#766, migration 0250). BoQ lines are RLS-scoped table writes; an assessment goes
 * through the INVOKER `record_progress_assessment` (#765's rule); billing claims and evidence go ONLY through
 * definer RPCs (no client write grant exists); the summary is the INVOKER `get_project_billing`.
 * org_id is never sent from the client.
 */
export type BoqItemRow = Tables<'boq_items'> & { catalogue_item_id?: string | null; catalogue_variant_id?: string | null; catalogue_priced_as_of?: string | null; discipline_id?: string | null };
export type ProgressClaimRow = Tables<'progress_claims'>;
export type ProgressClaimLineRow = Tables<'progress_claim_lines'>;

export interface ClaimEvidenceRef {
  id: string;
  document_id: string;
  document_status: string;
  document_revision: string | null;
}

export interface ProgressClaimWithInvoice extends ProgressClaimRow {
  lines: ProgressClaimLineRow[];
  evidence: ClaimEvidenceRef[];
  /** The claim's invoice mirror (id = claim id), or null when not yet raised. */
  invoice: { si_number: string | null; pmo_number: string | null; status: string; amount: number | null } | null;
  /** Billing stages not yet completed (FR-BST-020): while above zero the database refuses the claim's invoice. */
  open_stage_count: number;
}

export interface BoqItemInput {
  itemCode: string;
  description: string;
  unit: string;
  quantity: number;
  rate: number;
  earningBasis: EarningBasis;
  lineNo: number | null;
  /** The import identity (`pmo load` / the contract-lines importer); null/absent for a hand-entered line. */
  importKey?: string | null;
  clearCatalogue?: boolean;
}

export interface ProgressClaimInput {
  projectId: string;
  kind: 'down_payment' | 'progress';
  workOrderId: string | null;
  lines?: Array<{ boqItemId: string; quantity: number }>;
  downPaymentAmount?: number;
  recoveryPct?: number;
  recoverRemaining?: boolean;
}

export interface ProgressAssessmentInput {
  projectId: string;
  /** First day of the month, `YYYY-MM-01`. */
  month: string;
  /** Every BoQ line, with its quantity done to date (0 for none). */
  quantities: Array<{ boqItemId: string; quantityToDate: number }>;
  note: string | null;
  /**
   * The month's lines as the person opened them (`openedAssessmentQuantities`). The database refuses the save (`PRG_STALE`) when
   * they differ, so a colleague's lines are never erased. Omitted = no check, as for the CLI and the assistant (docs/decisions.md OD-SAV-1).
   */
  expected?: Array<{ boqItemId: string; quantityToDate: number }>;
}

function fail(error: { message: string; code?: string }): never {
  throw toAppError(error);
}

/**
 * One project's whole bill of quantities, in contract order (line_no nulls last, then
 * created_at, then id — a TOTAL order, which paging requires).
 *
 * ⚑ #1774 — a BOQ line is not a money sum, but a truncated BOQ is still silently wrong: past
 * 1,000 lines the tail vanished with no error. Reads every page via the shared seam.
 */
export async function listBoqItems(projectId: string): Promise<BoqItemRow[]> {
  return fetchAllPages<BoqItemRow>((from, to) =>
    supabase.from('boq_items').select('*')
      .eq('project_id', projectId)
      .order('line_no', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to),
  );
}

export async function createBoqItem(projectId: string, input: BoqItemInput): Promise<BoqItemRow> {
  const { data, error } = await supabase.from('boq_items').insert({
    project_id: projectId, item_code: input.itemCode, description: input.description, unit: input.unit,
    quantity: input.quantity, rate: input.rate, earning_basis: input.earningBasis, line_no: input.lineNo,
    ...(input.importKey ? { import_key: input.importKey } : {}),
  }).select().single();
  if (error) fail(error);
  return data as BoqItemRow;
}

export async function updateBoqItem(id: string, input: BoqItemInput): Promise<void> {
  const update = {
    item_code: input.itemCode, description: input.description, unit: input.unit,
    quantity: input.quantity, rate: input.rate, earning_basis: input.earningBasis, line_no: input.lineNo,
    ...(input.clearCatalogue ? { catalogue_item_id: null, catalogue_variant_id: null, catalogue_priced_as_of: null } : {}),
  };
  // The generated schema predates the catalogue columns; the spread is retained at runtime.
  const { data, error } = await supabase.from('boq_items').update(update as TablesUpdate<'boq_items'>).eq('id', id).select('id');
  if (error) fail(error);
  assertWriteLanded(data, 'Bill of quantities line not found or you do not have permission to edit it.');
}

export async function deleteBoqItem(id: string): Promise<void> {
  const { data, error } = await supabase.from('boq_items').delete().eq('id', id).select('id');
  if (error) fail(error);
  assertWriteLanded(data, 'Bill of quantities line not found or you do not have permission to delete it.');
}

interface ClaimStageGateRow { position?: number; completed_on: string | null; skipped_on?: string | null; invoice_step?: boolean }

/**
 * The steps that still block the claim's invoice. MIRRORS the server gate `billing_stages_open` (migration 2783): a step is open
 * until completed or skipped, and with an invoice step only the steps before it count (#3022). Change both together.
 */
function openStagesBlockingInvoice(stages: ClaimStageGateRow[]): number {
  const mark = stages.find((s) => s.invoice_step)?.position ?? Infinity;
  return stages.filter((s) => s.completed_on === null && !s.skipped_on && (s.position ?? 0) < mark).length;
}

export async function listProjectClaims(projectId: string): Promise<ProgressClaimWithInvoice[]> {
  const data = await fetchAllPages((from, to) => supabase.from('progress_claims')
    .select('*, lines:progress_claim_lines(*), evidence:progress_claim_evidence(id,document_id,document_status,document_revision), stages:claim_billing_stages(position,completed_on,skipped_on,invoice_step)')
    .eq('project_id', projectId).order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to));
  // A claim has at most 20 stages (the table's check), so the embedded read is never truncated.
  const claims = ((data) as Array<ProgressClaimRow & { lines: ProgressClaimLineRow[]; evidence: ClaimEvidenceRef[]; stages?: ClaimStageGateRow[] | null }>)
    .map(({ stages, ...claim }) => ({ ...claim, open_stage_count: openStagesBlockingInvoice(stages ?? []) }));
  if (claims.length === 0) return [];
  // The claim ids go in chunks: a long list of ids would overrun the request line.
  const claimIds = claims.map((claim) => claim.id);
  const invoiceChunks = await Promise.all(Array.from({ length: Math.ceil(claimIds.length / BY_IDS_CHUNK) }, async (_, i) => {
    const { data: invoices, error: invoiceError } = await supabase.from('sales_invoices')
      .select('id,si_number,pmo_number,status,amount').in('id', claimIds.slice(i * BY_IDS_CHUNK, (i + 1) * BY_IDS_CHUNK))
      .limit(BY_IDS_CHUNK); // bounded: a chunk of ids as long as the limit, one invoice per claim id
    if (invoiceError) fail(invoiceError);
    return invoices ?? [];
  }));
  const byId = new Map(invoiceChunks.flat().map((invoice) => [invoice.id, invoice]));
  return claims.map((claim) => {
    const invoice = byId.get(claim.id);
    return { ...claim, invoice: invoice ? { si_number: invoice.si_number, pmo_number: invoice.pmo_number, status: invoice.status, amount: invoice.amount } : null };
  });
}

/** Sends only what a person decides; the server copies rates and computes the recovery (DD-PBL-5). */
export async function createProgressClaim(input: ProgressClaimInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_progress_claim', {
    p_project_id: input.projectId,
    p_kind: input.kind,
    ...(input.workOrderId ? { p_work_order_id: input.workOrderId } : {}),
    ...(input.lines ? { p_lines: input.lines.map((line) => ({ boq_item_id: line.boqItemId, quantity: line.quantity })) } : {}),
    ...(input.downPaymentAmount !== undefined ? { p_down_payment_amount: input.downPaymentAmount } : {}),
    ...(input.recoveryPct !== undefined ? { p_recovery_pct: input.recoveryPct } : {}),
    ...(input.recoverRemaining !== undefined ? { p_recover_remaining: input.recoverRemaining } : {}),
  });
  if (error) fail(error);
  return data as string;
}

/**
 * No ERP owns revenue: the claim's invoice is a PMO Draft with the claim's id, approved by someone outside the claim's author set.
 * Refusal details (`claim-already-invoiced`, `no-client`, `claim-total-mismatch`, `erp-owns-revenue`) become the error code.
 */
export async function createNativeProgressClaimInvoice(claimId: string): Promise<string> {
  const { data, error } = await supabase.rpc('create_native_progress_claim_invoice', { p_claim: claimId });
  if (error) throw toAppError({ message: error.message, code: revenueRefusalCode(error), details: error.details });
  if (typeof data !== 'string' || data === '') throw new AppError('the server recorded the invoice but returned no id', 'claim-invoice-malformed');
  return data;
}

export async function withdrawProgressClaim(id: string): Promise<void> {
  const { error } = await supabase.rpc('withdraw_progress_claim', { p_id: id });
  if (error) fail(error);
}

export async function attachClaimEvidence(claimId: string, documentId: string): Promise<void> {
  const { error } = await supabase.rpc('attach_claim_evidence', { p_claim_id: claimId, p_document_id: documentId });
  if (error) fail(error);
}

/** Returns the month's derived percent complete (DD-PBL-3). */
export async function recordProgressAssessment(input: ProgressAssessmentInput): Promise<number> {
  const { data, error } = await supabase.rpc('record_progress_assessment', {
    p_project_id: input.projectId,
    p_month: input.month,
    p_quantities: input.quantities.map((line) => ({ boq_item_id: line.boqItemId, quantity_to_date: line.quantityToDate })),
    ...(input.note ? { p_note: input.note } : {}),
    ...(input.expected ? { p_expected_quantities: input.expected.map((line) => ({ boq_item_id: line.boqItemId, quantity_to_date: line.quantityToDate })) } : {}),
  });
  if (error) fail(error);
  return Number(data);
}

function malformed(what: string): never {
  throw new AppError(`billing summary has a malformed ${what}`, 'billing-malformed');
}

/** A required finite number; null, missing, blank and non-finite values are errors, never zero. */
function finite(value: unknown, what: string): number {
  const parsed = typeof value === 'string' ? (value.trim() === '' ? NaN : Number(value)) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(parsed)) malformed(what);
  return parsed;
}

function parseAllocation(raw: unknown): AllocationFacts {
  if (typeof raw !== 'object' || raw === null) malformed('allocation');
  const a = raw as Record<string, unknown>;
  if (typeof a.work_order_id !== 'string' || typeof a.boq_item_id !== 'string' || typeof a.final !== 'boolean'
    || !('accepted_quantity' in a)) malformed('allocation');
  return {
    workOrderId: a.work_order_id,
    boqItemId: a.boq_item_id,
    quantity: finite(a.quantity, 'allocation quantity'),
    claimedQuantity: finite(a.claimed_quantity, 'allocation claimed quantity'),
    // null = no confirmed BAST, which is not the same as a BAST of zero.
    acceptedQuantity: a.accepted_quantity === null ? null : finite(a.accepted_quantity, 'allocation accepted quantity'),
    final: a.final,
  };
}

function parseContractLine(line: Record<string, unknown>): ContractLineFacts {
  if (typeof line.boq_item_id !== 'string') malformed('contract line');
  if (line.earning_basis !== 'unit_rate' && line.earning_basis !== 'lump_sum') malformed('earning basis');
  if (!Array.isArray(line.allocations)) malformed('allocations list');
  return {
    boqItemId: line.boq_item_id,
    earningBasis: line.earning_basis,
    lineNo: line.line_no === null || line.line_no === undefined ? null : finite(line.line_no, 'line number'),
    orderedQuantity: finite(line.ordered_quantity, 'ordered quantity'),
    acceptedQuantity: finite(line.accepted_quantity, 'accepted quantity'),
    closedFinal: finite(line.closed_final, 'closed final quantity'),
    earnedQuantity: finite(line.earned_quantity, 'earned quantity'),
    contractBalance: finite(line.contract_balance, 'contract balance'),
    allocations: (line.allocations as unknown[]).map(parseAllocation),
  };
}

/** Validates a `get_project_billing` payload; shared by the per-endpoint read and the Overview read-model. */
export function parseProjectBilling(data: unknown): ProjectBillingFacts | null {
  if (data === null || data === undefined) return null;
  const raw = data as Record<string, unknown>;
  const num = (key: string): number => finite(raw[key], key);
  const boq = Array.isArray(raw.boq) ? (raw.boq as Array<Record<string, unknown>>) : null;
  if (typeof raw.currency !== 'string' || boq === null) throw new AppError('billing summary is malformed', 'billing-malformed');
  const rawAssessment = raw.assessment as { month?: unknown; pct_complete?: unknown } | null | undefined;
  let assessment: ProjectBillingFacts['assessment'] = null;
  if (rawAssessment !== null && rawAssessment !== undefined) {
    const pct = Number(rawAssessment.pct_complete);
    if (typeof rawAssessment.month !== 'string' || !Number.isFinite(pct)) {
      throw new AppError('billing summary has a malformed assessment', 'billing-malformed');
    }
    assessment = { month: rawAssessment.month, pctComplete: pct };
  }
  return {
    currency: raw.currency,
    contractNet: num('contract_net'),
    workBilled: num('work_billed'),
    dpBilled: num('dp_billed'),
    dpRecovered: num('dp_recovered'),
    notSubmitted: num('not_submitted'),
    assessment,
    claimedByBoqItem: Object.fromEntries(boq.map((line) => [line.boq_item_id as string, Number(line.claimed_quantity)])),
    assessedByBoqItem: Object.fromEntries(boq
      .filter((line) => line.assessed_quantity !== null && line.assessed_quantity !== undefined)
      .map((line) => [line.boq_item_id as string, Number(line.assessed_quantity)])),
    earnedValue: num('earned_value'),
    contractLines: boq.map(parseContractLine),
  };
}

/**
 * Adds the certified (surveyed) and quality-ready quantities to each allocation, read under the caller's own access. Where nobody may read
 * survey records the view is empty and every allocation keeps its facts, so the claim ceiling falls back to accepted/ordered. Both reads
 * of the billing facts apply the same mapping, with the Overview read-model supplying its rows directly.
 */
export async function withSurveyFigures(facts: ProjectBillingFacts | null): Promise<ProjectBillingFacts | null> {
  if (!facts) return facts;
  const workOrderIds = [...new Set(facts.contractLines.flatMap((line) => line.allocations.map((a) => a.workOrderId)))];
  if (workOrderIds.length === 0) return facts;
  const byLine = new Map<string, SurveyFigure>();
  for (let i = 0; i < workOrderIds.length; i += BY_IDS_CHUNK) {
    const ids = workOrderIds.slice(i, i + BY_IDS_CHUNK);
    const certified = await fetchAllPages((from, to) => supabase.from('survey_certified_lines')
      .select('work_order_id,boq_item_id,certified_quantity,quality_ready_quantity').in('work_order_id', ids)
      .order('work_order_id').order('boq_item_id').order('org_id').range(from, to));
    for (const row of certified) byLine.set(`${row.work_order_id}:${row.boq_item_id}`, row);
  }
  return applySurveyFigures(facts, [...byLine.values()]);
}

type SurveyFigure = { work_order_id: string | null; boq_item_id: string | null; certified_quantity: number | null; quality_ready_quantity: number | null };
export function applySurveyFigures(facts: ProjectBillingFacts | null, rows: SurveyFigure[]): ProjectBillingFacts | null {
  if (!facts) return facts;
  const byLine = new Map(rows.map((row) => [`${row.work_order_id}:${row.boq_item_id}`, row]));
  return {
    ...facts,
    contractLines: facts.contractLines.map((line) => ({
      ...line,
      allocations: line.allocations.map((a) => {
        const c = byLine.get(`${a.workOrderId}:${line.boqItemId}`);
        return c ? { ...a, surveyedQuantity: Number(c.certified_quantity), qualityReadyQuantity: Number(c.quality_ready_quantity) } : a;
      }),
    })),
  };
}

export async function getProjectBilling(projectId: string): Promise<ProjectBillingFacts | null> {
  const { data, error } = await supabase.rpc('get_project_billing', { p_project_id: projectId });
  if (error) fail(error);
  return withSurveyFigures(parseProjectBilling(data));
}
