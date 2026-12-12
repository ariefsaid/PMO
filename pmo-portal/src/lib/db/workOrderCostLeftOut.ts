import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { lenient, wireValidator } from '@/src/lib/wireDoc';
import type { ExactMoney } from '@/src/lib/projectFinances';

export const LEFT_OUT_KINDS = [
  'unpaid_bill',
  'purchase_order',
  'goods_receipt',
  'uncounted_stock',
  'unapproved_claim',
  'unapproved_labour',
  'unrated_labour',
  'unapproved_equipment',
  'unrated_equipment',
] as const;

export type LeftOutKind = typeof LEFT_OUT_KINDS[number];

export interface LeftOutItem {
  kind: LeftOutKind;
  count: number;
  currency: string | null;
  total: ExactMoney | null;
}

export interface WorkOrderCostLeftOut {
  workOrderId: string;
  pricesHidden: boolean;
  labourCostEnabled: boolean;
  stockIssueCostEnabled: boolean;
  items: LeftOutItem[];
}

export interface LeftOutSummary {
  totalCount: number;
  /** Non-null only when every left-out kind carries a reliable total in the same currency. */
  combinedTotal: { amount: ExactMoney; currency: string } | null;
}

const v = wireValidator('Work-order left-out cost');

function isRefused(code: unknown): boolean {
  return code === '42501' || code === 'P0002';
}

export function parseWorkOrderCostLeftOut(raw: unknown): WorkOrderCostLeftOut {
  const obj = v.rec(raw, 'response');
  const workOrderId = v.str(obj.workOrderId, 'workOrderId');
  const pricesHidden = v.bool(obj.pricesHidden, 'pricesHidden');
  const labourCostEnabled = v.bool(obj.labourCostEnabled, 'labourCostEnabled');
  const stockIssueCostEnabled = v.bool(obj.stockIssueCostEnabled, 'stockIssueCostEnabled');

  const items: LeftOutItem[] = v.arr(obj.items, 'items').map((entry, i) => {
    const p = `items[${i}]`;
    const r = v.rec(entry, p);
    const kind = v.oneOf(r.kind, LEFT_OUT_KINDS, `${p}.kind`);
    const count = v.int(r.count, `${p}.count`, { min: 1 });
    const total = v.moneyOrNull(r.total === null || r.total === undefined ? null : String(r.total), `${p}.total`);
    // An empty or missing currency reads as none; it must then agree with the total.
    const currency = lenient.nonEmptyStrOrNull(r.currency);
    if ((total === null) !== (currency === null)) v.fail(`${p}.currency`, 'does not match the total');
    return { kind, count, currency, total };
  });

  return { workOrderId, pricesHidden, labourCostEnabled, stockIssueCostEnabled, items };
}

/**
 * Pure summary for the collapsed single line: total record count across all left-out kinds,
 * plus the combined money total only when EVERY kind has a reliable total in ONE currency.
 */
export function summarizeLeftOut(data: WorkOrderCostLeftOut): LeftOutSummary {
  const totalCount = data.items.reduce((sum, item) => sum + item.count, 0);
  if (data.items.length === 0 || data.pricesHidden) {
    return { totalCount, combinedTotal: null };
  }
  const allPriced = data.items.every((item) => item.total !== null && item.currency !== null);
  if (!allPriced) {
    return { totalCount, combinedTotal: null };
  }
  const currencies = new Set(data.items.map((item) => item.currency as string));
  if (currencies.size !== 1) {
    return { totalCount, combinedTotal: null };
  }
  const currency = data.items[0].currency as string;
  const amount = sumDecimal(data.items.map((item) => item.total as string), 2);
  return { totalCount, combinedTotal: { amount, currency } };
}

/** One set-based read of uncounted costs for a work order; returns null if caller is refused (42501/P0002). */
export async function getWorkOrderCostLeftOut(workOrderId: string): Promise<WorkOrderCostLeftOut | null> {
  const { data, error } = await supabase.rpc('work_order_cost_left_out', { p_work_order_id: workOrderId });
  if (error) {
    if (isRefused(error.code)) return null;
    throw toAppError(error);
  }
  return parseWorkOrderCostLeftOut(data);
}
