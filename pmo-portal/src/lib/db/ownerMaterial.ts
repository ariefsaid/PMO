import { BY_IDS_CHUNK } from './limits';
import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { wireValidator, type WireRecord } from '@/src/lib/wireDoc';

/**
 * Owner-supplied material stages (#3010, frozen contract v2.1). The database computes every quantity and percentage
 * (decimal strings, scale <= 3; percentages 0..100 or null); this module only carries the request and the strings.
 * No org argument is ever sent. A missing or malformed field is refused by name (#2983), never shown as blank or 0.
 */
export const MATERIAL_PAGE_SIZE = 50;

export interface MaterialLine {
  planId: string; sectionId: string; itemId: string; itemCode: string; itemName: string; unit: string;
  categoryCode: string | null; ownerCostCode: string | null;
  planned: string; requested: string; setAside: string; received: string; issued: string; returned: string;
  transferIn: string; transferOut: string; ownerReturn: string; closing: string;
  requestedPct: string | null; setAsidePct: string | null; receivedPct: string | null; issuedPct: string | null; closingPct: string | null;
  /** Contract v2: the date the loaded opening position stands at, and its verbatim source text (display only); null when the line has no opening. */
  asOf: string | null; evidence: Record<string, unknown> | null;
}
export interface MaterialRollupRow {
  workOrderId: string; number: string | null; title: string; sectionCount: number;
  requestedPct: string | null; setAsidePct: string | null; receivedPct: string | null; issuedPct: string | null; closingPct: string | null;
  reconciliationStep: string | null; reconciliationPct: string | null; unallocatedMovementCount: number;
  /** Contract v2.4: how many of its locations were loaded with source rows skipped. */
  partialSectionCount: number;
}
export interface Paged<T> { rows: T[]; total: number }
export interface ReconciliationStep { id: string; name: string; position: number; percentage: string }
export interface MaterialCategory { id: string; code: string; name: string }
export interface MaterialConfig { steps: ReconciliationStep[]; categories: MaterialCategory[] }
/** The two numbers a work order can carry: the owner's own (client purchase order) and ours. */
export interface OrderNumbers { workOrderId: string; clientPoNumber: string | null; woNumber: string | null }
/** One location (section) of a work order: its own stage percentages and reconciliation step (contract v2.1). */
export interface SectionStage {
  sectionId: string; code: string | null; name: string; ownerCostCode: string | null; lineCount: number;
  requestedPct: string | null; setAsidePct: string | null; receivedPct: string | null; issuedPct: string | null; closingPct: string | null;
  stepId: string | null; step: string | null; stepPct: string | null; asOf: string | null;
  /** Contract v2.4: source rows of this location the loader skipped, and the loader's reason codes (as stored; never inferred here). */
  skippedSourceRows: number; skippedReasonCodes: string[];
}

const v = wireValidator('Owner material', 'PMO_MALFORMED');
const count = (val: unknown, field: string): number => v.int(val, field, { min: 0 });
/** Reads a list answer row by row; `p` names the row in a refusal. */
const mapRows = <T>(data: unknown, name: string, read: (x: WireRecord, p: string) => T): T[] =>
  v.arr(data, name).map((x, i) => read(v.rec(x, `${name}[${i}]`), `${name}[${i}]`));
/** The five stage percentages, which every stage read carries. */
const stagePcts = (x: WireRecord, p: string) => ({
  requestedPct: v.decimalOrNull(x.requested_pct, `${p}.requested_pct`), setAsidePct: v.decimalOrNull(x.set_aside_pct, `${p}.set_aside_pct`),
  receivedPct: v.decimalOrNull(x.received_pct, `${p}.received_pct`), issuedPct: v.decimalOrNull(x.issued_pct, `${p}.issued_pct`),
  closingPct: v.decimalOrNull(x.closing_pct, `${p}.closing_pct`),
});
const fail = (error: { message: string; code?: string; details?: string }): never => { throw toAppError(error); };
/** The whole count repeats on every row, so an empty page has none. */
const totalOf = (data: unknown): number => {
  const [first] = v.arr(data, 'rows');
  return first === undefined ? 0 : count(v.rec(first, 'rows[0]').total_count, 'rows[0].total_count');
};

export async function listMaterialLines(workOrderId: string, sectionId: string | null, page: number, pageSize = MATERIAL_PAGE_SIZE): Promise<Paged<MaterialLine>> {
  const { data, error } = await supabase.rpc('om_material_lines', { p_work_order_id: workOrderId, ...(sectionId ? { p_section_id: sectionId } : {}), p_page: page, p_page_size: pageSize });
  if (error) return fail(error);
  return {
    total: totalOf(data),
    rows: mapRows(data, 'rows', (x, p) => ({
      planId: v.str(x.plan_id, `${p}.plan_id`), sectionId: v.str(x.section_id, `${p}.section_id`), itemId: v.str(x.item_id, `${p}.item_id`),
      itemCode: v.str(x.item_code, `${p}.item_code`), itemName: v.str(x.item_name, `${p}.item_name`), unit: v.str(x.unit, `${p}.unit`),
      categoryCode: v.strOrNull(x.category_code, `${p}.category_code`), ownerCostCode: v.strOrNull(x.owner_cost_code, `${p}.owner_cost_code`),
      planned: v.decimal(x.planned, `${p}.planned`), requested: v.decimal(x.requested, `${p}.requested`), setAside: v.decimal(x.set_aside, `${p}.set_aside`),
      received: v.decimal(x.received, `${p}.received`), issued: v.decimal(x.issued, `${p}.issued`), returned: v.decimal(x.returned, `${p}.returned`),
      transferIn: v.decimal(x.transfer_in, `${p}.transfer_in`), transferOut: v.decimal(x.transfer_out, `${p}.transfer_out`),
      ownerReturn: v.decimal(x.owner_return, `${p}.owner_return`), closing: v.decimal(x.closing, `${p}.closing`),
      ...stagePcts(x, p),
      asOf: v.strOrNull(x.as_of, `${p}.as_of`), evidence: x.evidence === null || x.evidence === undefined ? null : v.rec(x.evidence, `${p}.evidence`),
    })),
  };
}

export async function listMaterialRollup(projectId: string, page: number, pageSize = MATERIAL_PAGE_SIZE): Promise<Paged<MaterialRollupRow>> {
  const { data, error } = await supabase.rpc('om_material_rollup', { p_project_id: projectId, p_page: page, p_page_size: pageSize });
  if (error) return fail(error);
  return {
    total: totalOf(data),
    rows: mapRows(data, 'rows', (x, p) => ({
      workOrderId: v.str(x.work_order_id, `${p}.work_order_id`), number: v.strOrNull(x.number, `${p}.number`), title: v.text(x.title, `${p}.title`),
      sectionCount: count(x.section_count, `${p}.section_count`),
      ...stagePcts(x, p),
      reconciliationStep: v.strOrNull(x.reconciliation_step, `${p}.reconciliation_step`), reconciliationPct: v.decimalOrNull(x.reconciliation_pct, `${p}.reconciliation_pct`),
      unallocatedMovementCount: count(x.unallocated_movement_count, `${p}.unallocated_movement_count`),
      partialSectionCount: count(x.partial_section_count, `${p}.partial_section_count`),
    })),
  };
}

export async function getMaterialConfig(): Promise<MaterialConfig> {
  const { data, error } = await supabase.rpc('om_material_config');
  if (error) return fail(error);
  const r = v.rec(data, 'response');
  const steps = mapRows(r.steps, 'steps', (s, p) => ({
    id: v.str(s.id, `${p}.id`), name: v.str(s.name, `${p}.name`), position: v.int(s.position, `${p}.position`), percentage: v.decimal(s.percentage, `${p}.percentage`),
  }));
  const categories = mapRows(r.categories, 'categories', (c, p) => ({ id: v.str(c.id, `${p}.id`), code: v.str(c.code, `${p}.code`), name: v.str(c.name, `${p}.name`) }));
  return { steps: steps.sort((a, b) => a.position - b.position), categories };
}

export async function setSectionReconciliation(sectionId: string, stepId: string, reason: string | null): Promise<void> {
  const { error } = await supabase.rpc('om_material_set_reconciliation', { p_section_id: sectionId, p_step_id: stepId, ...(reason ? { p_reason: reason } : {}) });
  if (error) fail(error);
}

export async function listSectionStages(workOrderId: string): Promise<SectionStage[]> {
  const { data, error } = await supabase.rpc('om_material_section_rollup', { p_work_order_id: workOrderId });
  if (error) return fail(error);
  return mapRows(data, 'rows', (x, p) => ({
    sectionId: v.str(x.section_id, `${p}.section_id`), code: v.strOrNull(x.section_code, `${p}.section_code`), name: v.str(x.section_name, `${p}.section_name`),
    ownerCostCode: v.strOrNull(x.owner_cost_code, `${p}.owner_cost_code`), lineCount: count(x.line_count, `${p}.line_count`),
    ...stagePcts(x, p),
    stepId: v.strOrNull(x.reconciliation_step_id, `${p}.reconciliation_step_id`), step: v.strOrNull(x.reconciliation_step, `${p}.reconciliation_step`),
    stepPct: v.decimalOrNull(x.reconciliation_pct, `${p}.reconciliation_pct`), asOf: v.strOrNull(x.as_of, `${p}.as_of`),
    skippedSourceRows: count(x.skipped_source_rows, `${p}.skipped_source_rows`),
    skippedReasonCodes: v.arr(x.skipped_reason_codes, `${p}.skipped_reason_codes`).map((c, i) => v.str(c, `${p}.skipped_reason_codes[${i}]`)),
  }));
}

/** Both order numbers of the work orders on a rollup page (one read; the rollup carries only one of them). */
export async function listOrderNumbers(workOrderIds: string[]): Promise<OrderNumbers[]> {
  if (workOrderIds.length === 0) return [];
  const ids = [...new Set(workOrderIds)];
  const pages = await Promise.all(Array.from({ length: Math.ceil(ids.length / BY_IDS_CHUNK) }, async (_, i) => {
    const { data, error } = await supabase.from('work_orders').select('id, wo_number, client_po_number')
      .in('id', ids.slice(i * BY_IDS_CHUNK, (i + 1) * BY_IDS_CHUNK)).limit(BY_IDS_CHUNK); // bounded: a chunk of ids as long as the limit, one work order per id
    if (error) return fail(error);
    return mapRows(data, 'rows', (x, p) => ({
      workOrderId: v.str(x.id, `${p}.id`), clientPoNumber: v.strOrNull(x.client_po_number, `${p}.client_po_number`), woNumber: v.strOrNull(x.wo_number, `${p}.wo_number`),
    }));
  }));
  return pages.flat();
}
