import type { StockOnHandPage, StockOnHandPageFilter, StockOnHandRow } from '@/src/lib/db/stockReports';
import type { BelowReorderRow } from '@/src/lib/db/stockReorder';

/**
 * Test double of the server's page read (get_stock_on_hand_page, 2879 and 3179): the rows a test hands over, searched, tag-filtered, ordered,
 * paged and summarised the way the server does it. The real filter, order and summary are proven in supabase/tests/2879_stock_on_hand_page.test.sql and 3179_stock_on_hand_views.test.sql;
 * the screen tests use this to check what the screen does with a page, not to re-prove the database.
 */
export function pageOf(rows: StockOnHandRow[], f: StockOnHandPageFilter): StockOnHandPage {
  const q = (f.search ?? '').trim().toLowerCase();
  const kept = rows
    .filter((r) => !f.tag || r.tagName === f.tag)
    .filter((r) => !f.kind || r.warehouseKind === f.kind)
    .filter((r) => !q || `${r.itemCode} ${r.itemName} ${r.tagName ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true }) || a.warehouseCode.localeCompare(b.warehouseCode, undefined, { numeric: true }));
  const page = Math.min(Math.max(1, f.page), Math.max(1, Math.ceil(kept.length / f.pageSize)));
  const cost = kept.some((r) => r.valueOnHand !== undefined);
  const names = new Map<string, Set<string>>();
  for (const r of rows) names.set(r.warehouseName, (names.get(r.warehouseName) ?? new Set()).add(r.warehouseId));
  return {
    rows: kept.slice((page - 1) * f.pageSize, page * f.pageSize), page, total: kept.length, allTotal: rows.length,
    items: new Set(kept.map((r) => r.itemId)).size, warehouses: new Set(kept.map((r) => r.warehouseId)).size,
    central: kept.filter((r) => r.warehouseKind === 'central').length,
    site: kept.filter((r) => ['site', 'yard', 'staging'].includes(r.warehouseKind)).length,
    ...(cost ? { totalValue: String(kept.reduce((s, r) => s + Number(r.valueOnHand ?? 0), 0)) } : {}),
    tags: [...new Set(rows.flatMap((r) => (r.tagName ? [r.tagName] : [])))], sharedNames: [...names].filter(([, ids]) => ids.size > 1).map(([n]) => n),
  };
}

/** The below-level view as the server answers it: the balances on the worklist, and a worklist pair without a balance at 0. */
const belowRows = (balances: StockOnHandRow[], low: BelowReorderRow[], warehouseId?: string): StockOnHandRow[] =>
  low.filter((b) => !warehouseId || b.warehouseId === warehouseId).map((b) => ({
    ...(balances.find((r) => r.itemId === b.itemId && r.warehouseId === b.warehouseId)
      ?? { itemId: b.itemId, itemCode: b.itemCode, itemName: b.itemName, unitCode: b.unitCode, wholeOnly: false, warehouseId: b.warehouseId, warehouseCode: b.warehouseCode,
        warehouseName: b.warehouseCode, warehouseKind: 'site' as const, qtyOnHand: b.qtyOnHand, ...(b.tagName ? { tagName: b.tagName } : {}) }),
    reorderLevel: b.reorderLevel, reorderQuantity: b.reorderQuantity,
  }));

/** The page read answered from a test's own `onHand` and `worklist` mocks, so the existing per-test row fixtures keep working. */
export const onHandPageOver = (onHand: (f: { warehouseId?: string; includeZero?: boolean }) => Promise<StockOnHandRow[]>, worklist: () => Promise<BelowReorderRow[]> = async () => []) =>
  async (f: StockOnHandPageFilter): Promise<StockOnHandPage> => {
    const low = f.below ? await worklist() : null;
    const balances = await onHand({ ...(f.warehouseId ? { warehouseId: f.warehouseId } : {}), ...(f.includeZero || low ? { includeZero: true } : {}) });
    return pageOf(low ? belowRows(balances, low, f.warehouseId) : balances, f);
  };
