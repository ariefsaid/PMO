import { parseQuantity } from '@/src/lib/stockFormat';

/** #1505 P8 (FR-OPP-031): the receipt lines a user entered, checked against what was ordered. */
/** `stock_item_id` is the line's governed stock item (nullable): its unit is the only unit PMO holds for a purchase line. */
export interface ReceiptItem { name: string; quantity: number; stock_item_id?: string | null }
export interface ReceiptLine { itemRef: string; quantity: number }
/** Why a line was refused: `format` is text that does not fit the person's number format, `range` is a figure outside zero to the ordered quantity. */
export type ReceiptQuantityProblem = 'format' | 'range';

/** The lines to send, each figure read in the person's number format (#3692), or the first line refused and why. */
export function parseReceiptQuantities(items: readonly ReceiptItem[], entered: Readonly<Record<string, string>>): { lines: ReceiptLine[] } | { invalid: string; reason: ReceiptQuantityProblem } {
  const lines: ReceiptLine[] = [];
  for (const item of items) {
    const raw = (entered[item.name] ?? '').trim();
    if (raw === '') continue;
    const plain = parseQuantity(raw);
    if (plain === null) return { invalid: item.name, reason: 'format' };
    const quantity = Number(plain);
    if (quantity <= 0 || quantity > item.quantity) return { invalid: item.name, reason: 'range' };
    lines.push({ itemRef: item.name, quantity });
  }
  return { lines };
}
