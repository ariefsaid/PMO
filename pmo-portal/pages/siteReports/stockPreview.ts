import { formatDecimal, parseDecimal } from '@/src/lib/exactDecimal';

export type StockPreviewReason = 'no_location' | 'no_work_item' | 'project_not_ongoing' | 'short' | 'not_stocked';

export interface StockPreviewBlockedLine {
  consumableId: string;
  position: number;
  itemCode: string;
  itemName: string;
  quantity: string;
  unit: string;
  reason: StockPreviewReason;
  shortBy: string | null;
}

export interface StockPreviewResult {
  blocked: StockPreviewBlockedLine[];
  readyCount: number;
  location: string | null;
  /** True when the project fails the stock engine's Ongoing/un-archived rule, whichever line check fails first. */
  projectNotActive: boolean;
}

export interface StockPreviewInput {
  settings: { enabled: boolean; items: 'all' | 'consumables' };
  project: { status?: string | null; archived_at?: string | null } | null;
  siteLocation: { id: string; name: string; archivedAt: string | null } | null;
  workOrderLines: readonly { id: string; boqItemId: string }[];
  items: readonly { id: string; code: string; name: string; consumable: boolean }[];
  onHand: readonly { itemId: string; qtyOnHand: string }[];
  consumables: readonly {
    id: string;
    position: number;
    stock_item_id: string;
    quantity: number | string;
    unit: string;
    work_order_line_id?: string | null;
  }[];
  progress: readonly { work_order_line_id: string }[];
}

/**
 * Pre-validation preview of what `dsr_post_stock` (migrations 1323/1324, stock engine 0413/0414) will do to a report's
 * material lines. It reads no ledger and writes nothing; it restates the database's per-line checks in the same order:
 * item scope, work-order site location, the BOQ line resolution, short stock at that location, then the project's
 * Ongoing/un-archived rule at posting time. A line passes only when all checks pass, matching the database's states.
 */
export function previewDsrStock(input: StockPreviewInput): StockPreviewResult {
  const projectActive = input.project != null && input.project.status === 'Ongoing Project' && input.project.archived_at == null;
  const location = input.siteLocation && input.siteLocation.archivedAt === null ? input.siteLocation.name : null;
  if (!input.settings.enabled) return { blocked: [], readyCount: 0, location, projectNotActive: !projectActive };

  const itemById = new Map(input.items.map((item) => [item.id, item] as const));
  const lineById = new Map(input.workOrderLines.map((line) => [line.id, line.boqItemId] as const));
  const onHandByItem = new Map(input.onHand.map((row) => [row.itemId, row.qtyOnHand] as const));
  const progressBoqs = new Set<string>();
  for (const progress of input.progress) {
    const boq = lineById.get(progress.work_order_line_id);
    if (boq) progressBoqs.add(boq);
  }
  const locationValid = Boolean(input.siteLocation && input.siteLocation.archivedAt === null);
  const takenByItem = new Map<string, bigint>();
  const blocked: StockPreviewBlockedLine[] = [];
  let readyCount = 0;

  const lines = [...input.consumables].sort((a, b) => a.position - b.position);
  for (const line of lines) {
    const item = itemById.get(line.stock_item_id);
    const quantity = String(line.quantity);
    let reason: StockPreviewReason | null = null;
    let shortBy: string | null = null;

    if (!item) {
      reason = 'not_stocked';
    } else if (input.settings.items === 'consumables' && !item.consumable) {
      reason = 'not_stocked';
    } else if (!locationValid) {
      reason = 'no_location';
    } else {
      let boq: string | null = null;
      if (line.work_order_line_id) {
        boq = lineById.get(line.work_order_line_id) ?? null;
      } else if (progressBoqs.size === 1) {
        boq = [...progressBoqs][0] ?? null;
      } else if (input.workOrderLines.length === 1) {
        boq = input.workOrderLines[0]?.boqItemId ?? null;
      }
      if (!boq) {
        reason = 'no_work_item';
      } else {
        const qty = parseDecimal(quantity, 3) ?? 0n;
        const available = parseDecimal(onHandByItem.get(line.stock_item_id) ?? '0', 3) ?? 0n;
        const taken = takenByItem.get(line.stock_item_id) ?? 0n;
        const remaining = available - taken;
        if (qty > remaining) {
          reason = 'short';
          shortBy = formatDecimal(qty - (remaining > 0n ? remaining : 0n), 3, { trim: true });
        } else {
          // A line that passes the quantity check is pending in the database, so later lines of the same item see it taken.
          takenByItem.set(line.stock_item_id, taken + qty);
          if (!projectActive) reason = 'project_not_ongoing';
        }
      }
    }

    if (reason) {
      blocked.push({
        consumableId: line.id, position: line.position, itemCode: item?.code ?? '—', itemName: item?.name ?? '—',
        quantity, unit: line.unit, reason, shortBy,
      });
    } else {
      readyCount++;
    }
  }

  return { blocked, readyCount, location, projectNotActive: !projectActive };
}
