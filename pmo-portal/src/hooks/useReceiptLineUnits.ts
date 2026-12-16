import { useMemo } from 'react';
import { useStockItemsByIds, useStockUnits } from '@/src/hooks/useStock';
import type { ReceiptItem } from '@/src/lib/procurement/receiptQuantities';

export type ReceiptItemWithUnit = ReceiptItem & { unit?: string | null };

/**
 * The unit of each purchase line, from the stock item the line names (the same unit PMO sends the ERP for that item).
 * A line with no stock item, or whose item or unit is not (yet) readable, carries no unit: nothing is guessed.
 * Only the named items are read, and only while `enabled`.
 */
export function useReceiptLineUnits(items: readonly ReceiptItem[], enabled: boolean): ReceiptItemWithUnit[] {
  const ids = enabled ? items.flatMap((item) => (item.stock_item_id ? [item.stock_item_id] : [])) : [];
  const stock = useStockItemsByIds(ids);
  const units = useStockUnits(true, { enabled: ids.length > 0 });
  return useMemo(() => {
    const unitOf = new Map((stock.data ?? []).map((row) => [row.id, units.data?.find((u) => u.id === row.unit_id)?.code ?? null]));
    return items.map((item) => ({ ...item, unit: item.stock_item_id ? unitOf.get(item.stock_item_id) ?? null : null }));
  }, [items, stock.data, units.data]);
}
