/**
 * repositories/workOrderFinance.ts (#2519) — the seam over plan versus actual per work order (ADR-0017).
 * Standalone module (same shape as `workOrderCosts.ts`): imported directly by its consumers. Errors keep their
 * Postgres code via `wrap`.
 *
 * `projectPlanVsActual` gathers the six sources one project's figures need and hands them to the pure
 * `rollupProject` — the only place a figure is computed (FR-WPVA-010: the screens never re-sum).
 */
import {
  parseCostAmountRows, parsePlanRows, parseSplitRows,
  getDashboardWorkOrderCosts,
  listProjectCostAmounts,
  listCarriedClaimAmounts,
  listProjectPlanLines,
  setWorkOrderPlan,
  getSharedSplit,
  setSharedSplit,
  clearSharedSplit,
  type PlanChange,
  type CarriedClaimAmount,
} from '@/src/lib/db/workOrderFinance';
import { listProjectWorkOrders } from '@/src/lib/db/workOrders';
import { parseBillingRows, listWorkOrderBilling, type WorkOrderBillingRow } from '@/src/lib/db/workOrderBilling';
import { readPackEarnedBilled, type PackEarnedRow } from '@/src/lib/db/earnedBilled';
import { parseProjectFinances, getProjectFinances } from '@/src/lib/db/revenue';
import { rollupProject, type CostAmountLine, type PlanLine, type ProjectRollup, type PvaWorkOrder, type SplitPercent } from '@/src/lib/workOrderPlanVsActual';
import type { ProjectFinances, ProjectLabourCost } from '@/src/lib/projectFinances';
import { AppError, toAppError } from '@/src/lib/appError';
import { wrap } from './repositoryErrors';

export type { PlanChange };

export interface ProjectPlanVsActual {
  workOrders: PvaWorkOrder[];
  /** Every plan figure of the project. A whole-order `direct_budget` figure with a `categoryId` is a portion of the total (migration 3040). */
  plans: PlanLine[];
  split: SplitPercent[] | null;
  rollup: ProjectRollup;
  /** The read's own lines, each with the reason it is or is not summed (empty when restricted). */
  costLines?: CostAmountLine[];
  /** Labour in project cost, from the project's finances; absent while the organisation does not count it. */
  labour?: ProjectLabourCost;
}

/**
 * Only a real refusal reads as restricted: not allowed (42501), a rule raised by the function (P0001) or the project
 * is not visible (P0002). A timeout (57014), a lost connection or any other fault is an error the screen retries (#3799).
 */
const REFUSAL_CODES: ReadonlySet<string> = new Set(['42501', 'P0001', 'P0002']);
function isRefused(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && REFUSAL_CODES.has(code);
}

async function load(projectId: string, readBilling: () => Promise<WorkOrderBillingRow[]> = () => listWorkOrderBilling(projectId), readCost: () => Promise<CostAmountLine[]> = () => listProjectCostAmounts(projectId)): Promise<ProjectPlanVsActual> {
  let unavailableProject = false;
  // The cost read is the access gate for the plan. Once it resolves, the plan does not
  // need to wait for the unrelated work-order, billing, or project-finance reads.
  const moneyRead = readCost().then((lines): CostAmountLine[] | null => lines, (err) => {
    if (isRefused(err)) { unavailableProject = (err as { code?: string }).code === 'P0002'; return null; }
    throw err;
  });
  const planReads = moneyRead.then((money) => money === null
    ? [[], null] as [PlanLine[], SplitPercent[] | null]
    : Promise.all([listProjectPlanLines(projectId), getSharedSplit(projectId)]));
  const [orders, billing, money, projectFinances, [plans, split]] = await Promise.all([
    listProjectWorkOrders(projectId),
    // Revenue is the shipped per-work-order billing read; when it cannot be read, revenue is unknown, never zero.
    readBilling().catch((): WorkOrderBillingRow[] | null => null),
    // FR-WPVA-013: canonical database refusals produce the restricted state.
    moneyRead,
    getProjectFinances(projectId).catch(() => null),
    planReads,
  ]);

  return assemble(unavailableProject ? [] : orders, unavailableProject ? null : billing, money, plans, split, unavailableProject ? null : projectFinances);
}

export function assemble(
  orders: Pick<import('@/src/lib/db/workOrders').WorkOrderRow, 'id' | 'wo_number' | 'title' | 'status' | 'currency'>[],
  billing: WorkOrderBillingRow[] | null, money: CostAmountLine[] | null, plans: PlanLine[], split: SplitPercent[] | null,
  finances: Pick<ProjectFinances, 'invoices' | 'actuals'> | null,
): ProjectPlanVsActual {
  const restricted = money === null;
  const byWo = new Map((billing ?? []).map((b) => [b.workOrderId, b]));
  const workOrders: PvaWorkOrder[] = orders
    .map((o) => {
      const b = byWo.get(o.id);
      return {
        id: o.id,
        woNumber: o.wo_number,
        title: o.title,
        status: o.status,
        currency: o.currency,
        revenue: b ? b.invoiced.toFixed(2) : null,
        revenueComplete: Boolean(b?.figuresComplete && b.currency === o.currency),
        orderValue: b && b.currency === o.currency && Number.isFinite(b.orderNet) ? b.orderNet.toFixed(2) : null,
      };
    })
    .sort((a, b) => (a.woNumber ?? '').localeCompare(b.woNumber ?? '', undefined, { numeric: true }) || a.id.localeCompare(b.id));

  return {
    workOrders,
    plans,
    split,
    rollup: rollupProject({ workOrders, lines: money ?? [], plans, split, restricted, projectRevenue: finances?.invoices ?? null }),
    costLines: money ?? [],
    ...(finances?.actuals?.labour ? { labour: finances.actuals.labour } : {}),
  };
}

/** Independent source failures retain the single-project read contract. */
async function assembleMany(ids: readonly string[], data: Record<string, unknown>): Promise<Record<string, ProjectPlanVsActual | Error>> {
  const result: Record<string, ProjectPlanVsActual | Error> = {};
  for (const id of ids) {
    try {
      const sources = data[id] as Record<string, { data?: unknown; error?: { message: string; code: string } }> | undefined;
      const read = <T,>(name: string): T => {
        const source = sources?.[name];
        if (!source) throw new AppError('Missing project source', 'malformed-response');
        if (source.error) throw toAppError(source.error);
        return source.data as T;
      };
      const optional = <T,>(fn: () => T): T | null => { try { return fn(); } catch { return null; } };
      const orders = read<Parameters<typeof assemble>[0]>('orders');
      const billing = await (async () => {
        try {
          return await parseBillingRows(read<Parameters<typeof parseBillingRows>[0]>('billing'), false);
        } catch { return null; }
      })();
      let money: CostAmountLine[] | null;
      try { money = parseCostAmountRows(read('money')); }
      catch (err) { if (isRefused(err)) money = null; else throw err; }
      const finances = optional(() => parseProjectFinances(read('finances'), id));
      const plans = money === null ? [] : parsePlanRows(read('plans'));
      const split = money === null ? null : parseSplitRows(read('split'));
      const unavailableProject = sources?.money?.error?.code === 'P0002';
      result[id] = assemble(unavailableProject ? [] : orders, unavailableProject ? null : billing, money, plans, split, unavailableProject ? null : finances);
    } catch (err) { result[id] = err instanceof Error ? err : new Error(String(err)); }
  }
  return result;
}

/** The Finance report's earned rows, project names and the roll-up of each project (#3356). */
export interface PackEarnedBilled {
  rows: PackEarnedRow[];
  names: Record<string, string>;
  /** A project whose own sources failed holds the error, so the other projects keep their figures. */
  rollups: Record<string, ProjectPlanVsActual | Error>;
}

export const workOrderFinanceRepository = {
  /** The project's cost records as the money read returns them; none when the database refuses the caller. */
  projectCostLines: (projectId: string): Promise<CostAmountLine[]> => wrap(() => listProjectCostAmounts(projectId).catch((err) => {
    if (isRefused(err)) return [];
    throw err;
  })),
  /** The part of each paid claim that Spent leaves out, because a counted purchase carries it. A refusal is an error, never an empty list: an empty list would show the whole claim. */
  carriedClaimAmounts: (projectId: string): Promise<CarriedClaimAmount[]> => wrap(() => listCarriedClaimAmounts(projectId)),
  /** One request; every project still uses the project tab's parsers and rollup. */
  packEarnedBilled: (): Promise<PackEarnedBilled> => wrap(async () => {
    const { rows, names, sources } = await readPackEarnedBilled();
    return { rows, names, rollups: await assembleMany([...new Set(rows.map((r) => r.projectId))], sources) };
  }),
  dashboardCosts: (projectIds: readonly string[] | null) => wrap(async () => {
    try {
      return await getDashboardWorkOrderCosts(projectIds);
    } catch (error) {
      if ((error as { code?: string } | null)?.code === '42501') return null;
      throw error;
    }
  }),
  /** `readBilling` lets the caller supply the project's billing read (the page's cached one), so it is fetched once. */
  projectPlanVsActual: (projectId: string, readBilling?: () => Promise<WorkOrderBillingRow[]>, readCost?: () => Promise<CostAmountLine[]>): Promise<ProjectPlanVsActual> => wrap(() => load(projectId, readBilling, readCost)),
  /**
   * Saves one plan form in a single database transaction. A change with a `categoryId` addresses a portion of the
   * whole-order direct budget; the database refuses a form whose portions would exceed the total (`23514`) and
   * writes none of it.
   */
  setPlan: (projectId: string, workOrderId: string, changes: readonly PlanChange[]): Promise<void> => wrap(() => setWorkOrderPlan(projectId, workOrderId, changes)),
  setSplit: (projectId: string, split: readonly SplitPercent[], opened?: readonly SplitPercent[]): Promise<number> => wrap(() => setSharedSplit(projectId, split, opened)),
  clearSplit: (projectId: string): Promise<number> => wrap(() => clearSharedSplit(projectId)),
};
