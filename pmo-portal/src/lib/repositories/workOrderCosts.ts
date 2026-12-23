/**
 * repositories/workOrderCosts.ts (#2517) — the seam over work-order cost attribution (ADR-0104):
 * the discipline list, the one write path and the one read seam. Standalone module (same shape as
 * `costAttribution.ts`): imported directly by its consumers. Errors keep their Postgres code via `wrap`.
 */
import {
  listCostDisciplines,
  createCostDiscipline,
  updateCostDiscipline,
  archiveCostDiscipline,
  type CostDisciplineInput,
  setCostAttribution,
  setTimesheetAttribution,
  type ObservedTimesheetAttribution,
  listWorkOrderCostLines,
  groupCostLinesBySource,
  hasAttribution,
  type CostAttribution,
  type CostDiscipline,
  type AttributionSource,
  type CostSource,
  type WorkOrderCostLine,
} from '@/src/lib/db/workOrderCosts';
import { listWorkOrderCostMoney, listWorkOrderCostLinks, listWorkOrderTimesheetLabels } from '@/src/lib/db/workOrderCostMoney';
import { wrap } from './repositoryErrors';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';

export type { ObservedTimesheetAttribution, AttributionSource, CostAttribution, CostDiscipline, CostDisciplineInput, CostSource, WorkOrderCostLine };
export { DISCIPLINE_CODE_MAX, DISCIPLINE_NAME_MAX } from '@/src/lib/db/workOrderCosts';
export { NO_ATTRIBUTION, hasAttribution, COST_SOURCES } from '@/src/lib/db/workOrderCosts';

/**
 * The record was saved (and, for a stock movement, posted) but its work order / discipline was refused. Carries the
 * saved record's id so the form can open it instead of creating it again.
 */
export class AttributionRefusedError extends Error {
  readonly refusal: unknown;
  readonly recordId: string;
  constructor(refusal: unknown, recordId: string) {
    super(String((refusal as { message?: string })?.message ?? 'attribution refused'));
    this.name = 'AttributionRefusedError';
    this.refusal = refusal;
    this.recordId = recordId;
  }
}

export const workOrderCostRepository = {
  disciplines: (): Promise<CostDiscipline[]> => wrap(() => listCostDisciplines()),
  /** #2623: the Admin-kept list (RLS is the authority: Admin only, 0950). */
  createDiscipline: (input: CostDisciplineInput): Promise<string> => wrap(() => createCostDiscipline(input)),
  updateDiscipline: (id: string, input: CostDisciplineInput): Promise<void> => wrap(() => updateCostDiscipline(id, input)),
  archiveDiscipline: (id: string): Promise<void> => wrap(() => archiveCostDiscipline(id)),
  setAttribution: (source: AttributionSource, ids: string[], attribution: CostAttribution): Promise<number> =>
    wrap(() => setCostAttribution(source, ids, attribution)).then((n) => { safeTrack(() => trackJobDone('CF-PM-2')); return n; }),
  /** The caller must retain the observed rows until the correction succeeds or the user reloads. */
  setTimesheetAttribution: (observed: ObservedTimesheetAttribution[], attribution: CostAttribution): Promise<number> =>
    wrap(() => setTimesheetAttribution(observed, attribution)).then((n) => { safeTrack(() => trackJobDone('CF-PM-2')); return n; }),
  /**
   * Called by a form right after it created a record: writes the attribution only when one was picked, so a
   * form whose pickers were left empty makes no extra call.
   */
  attributeCreated: async (source: Exclude<CostSource, 'timesheet_entry'>, id: string | null | undefined, attribution: CostAttribution | null | undefined): Promise<void> => {
    if (!id || !hasAttribution(attribution)) return;
    await wrap(() => setCostAttribution(source, [id], attribution));
    safeTrack(() => trackJobDone('CF-PM-2'));
  },
  /**
   * Same, for a create that resolved to a row (or an id): a refusal becomes AttributionRefusedError carrying the
   * saved record's id, so the form can say "saved, but…" instead of offering a retry that would duplicate it.
   */
  attributeOrRefuse: async (source: Exclude<CostSource, 'timesheet_entry'>, created: unknown, attribution: CostAttribution | null | undefined): Promise<void> => {
    const id = typeof created === 'string' ? created : (created as { id?: unknown } | null | undefined)?.id;
    if (typeof id !== 'string' || !id || !hasAttribution(attribution)) return;
    try { await wrap(() => setCostAttribution(source, [id], attribution)); } catch (err) { throw new AttributionRefusedError(err, id); }
    safeTrack(() => trackJobDone('CF-PM-2'));
  },
  /**
   * A purchase's lines, each with its own work order and discipline (wo-per-purchase-line). `byLine` maps a line id to what it names
   * ('' / null = "same as the request": left out by the caller). Run right after the purchase is saved; one write per distinct pair.
   * A refusal becomes AttributionRefusedError carrying the purchase id, so the form says "saved, but…" and never offers a duplicating retry.
   */
  attributeLines: async (purchaseId: string, byLine: Readonly<Record<string, { workOrderId: string; disciplineId: string }>>): Promise<void> => {
    const groups = new Map<string, { attribution: CostAttribution; ids: string[] }>();
    for (const [lineId, v] of Object.entries(byLine)) {
      if (!v.workOrderId && !v.disciplineId) continue;
      const key = `${v.workOrderId}|${v.disciplineId}`;
      const g = groups.get(key) ?? { attribution: { workOrderId: v.workOrderId || null, disciplineId: v.disciplineId || null }, ids: [] };
      g.ids.push(lineId);
      groups.set(key, g);
    }
    try {
      for (const g of groups.values()) await wrap(() => setCostAttribution('procurement_item', g.ids, g.attribution));
    } catch (err) { throw new AttributionRefusedError(err, purchaseId); }
    if (groups.size > 0) safeTrack(() => trackJobDone('CF-PM-2'));
  },
  costLines: (workOrderId: string): Promise<WorkOrderCostLine[]> => wrap(() => listWorkOrderCostLines(workOrderId)),
  /** Per-source money behind the lines (#2518); `null` for a source the caller cannot read. */
  costLinks: (lines: WorkOrderCostLine[]) => wrap(() => listWorkOrderCostLinks(lines)),
  timesheetLabels: (lines: WorkOrderCostLine[]) => wrap(() => listWorkOrderTimesheetLabels(lines)),
  costMoney: (lines: WorkOrderCostLine[], readProject?: (projectId: string) => Promise<import('@/src/lib/db/workOrderFinance').CostAmountRow[]>) => wrap(() => listWorkOrderCostMoney(lines, readProject)),
  /** One work order's cost lines, grouped by source — the foundation #2518/#2519/#2523 read. */
  costLinesBySource: async (workOrderId: string) => groupCostLinesBySource(await wrap(() => listWorkOrderCostLines(workOrderId))),
};
