export interface WorkOrderProgressCurvePoint {
  date: string;
  /** UTC midnight, used for a true time axis rather than evenly spaced category labels. */
  ts: number;
  planned: number;
  /** Null after the as-of date so the actual line stops at the current point. */
  actual: number | null;
}

export interface WorkOrderProgressCurveInput {
  start_date: string | null;
  end_date: string | null;
  as_of: string;
  allocations: readonly { boq_item_id: string; quantity: number | string }[];
  items: readonly { id: string; rate: number | string }[];
  acceptances: readonly {
    acceptance_date: string;
    status: string;
    lines: readonly { boq_item_id: string; quantity: number | string }[];
  }[];
}

export interface WorkOrderProgressCurve {
  points: WorkOrderProgressCurvePoint[];
}

const roundedPercent = (value: number): number => Math.round(value * 100) / 100;

function utcDay(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ts = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(ts) && new Date(ts).toISOString().slice(0, 10) === date ? ts : null;
}

/**
 * The scheduled work-order window is the planned line. Confirmed BAST quantities are its dated actual line.
 * Both series use the same value-weighted scope basis as `deriveScopeProgress` on the work-order page.
 */
export function buildWorkOrderProgressCurve(input: WorkOrderProgressCurveInput): WorkOrderProgressCurve {
  const { start_date: startDate, end_date: endDate, as_of: asOf } = input;
  const startTs = startDate ? utcDay(startDate) : null;
  const endTs = endDate ? utcDay(endDate) : null;
  const asOfTs = utcDay(asOf);
  if (startTs === null || endTs === null || asOfTs === null || endTs < startTs || input.allocations.length === 0) {
    return { points: [] };
  }

  const itemById = new Map(input.items.map((item) => [item.id, Number(item.rate)]));
  const allocatedByItem = new Map<string, number>();
  const rateByItem = new Map<string, number>();
  let totalValue = 0;
  for (const allocation of input.allocations) {
    const quantity = Number(allocation.quantity);
    const rate = itemById.get(allocation.boq_item_id);
    if (rate === undefined || !Number.isFinite(rate) || !Number.isFinite(quantity) || quantity < 0 || rate < 0) {
      return { points: [] };
    }
    allocatedByItem.set(allocation.boq_item_id, (allocatedByItem.get(allocation.boq_item_id) ?? 0) + quantity);
    rateByItem.set(allocation.boq_item_id, rate);
    totalValue += quantity * rate;
  }
  if (totalValue <= 0) return { points: [] };

  const datedQuantities = new Map<string, Map<string, number>>();
  for (const acceptance of input.acceptances) {
    if (acceptance.status !== 'Confirmed') continue;
    const acceptanceTs = utcDay(acceptance.acceptance_date);
    if (acceptanceTs === null) continue;
    const date = acceptanceTs > asOfTs ? asOf : acceptance.acceptance_date;
    const quantities = datedQuantities.get(date) ?? new Map<string, number>();
    for (const line of acceptance.lines) {
      if (!allocatedByItem.has(line.boq_item_id)) continue;
      const quantity = Number(line.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      quantities.set(line.boq_item_id, (quantities.get(line.boq_item_id) ?? 0) + quantity);
    }
    datedQuantities.set(date, quantities);
  }

  const dates = new Set<string>([startDate!, endDate!, asOf]);
  for (const date of datedQuantities.keys()) dates.add(date);
  const sortedDates = [...dates].sort();
  const acceptanceDays = [...datedQuantities.keys()].sort();
  const acceptedByItem = new Map<string, number>();
  let acceptedValue = 0;
  let acceptanceIndex = 0;

  const points = sortedDates.map((date) => {
    const ts = utcDay(date)!;
    let actual: number | null = null;
    if (ts <= asOfTs) {
      while (acceptanceIndex < acceptanceDays.length && acceptanceDays[acceptanceIndex] <= date) {
        const dayQuantities = datedQuantities.get(acceptanceDays[acceptanceIndex])!;
        for (const [itemId, quantity] of dayQuantities) {
          const prior = acceptedByItem.get(itemId) ?? 0;
          const allocated = allocatedByItem.get(itemId) ?? 0;
          const next = Math.min(allocated, prior + quantity);
          acceptedValue += (next - prior) * (rateByItem.get(itemId) ?? 0);
          acceptedByItem.set(itemId, next);
        }
        acceptanceIndex += 1;
      }
      actual = roundedPercent((acceptedValue / totalValue) * 100);
    }
    const planned = startTs === endTs
      ? (ts < startTs ? 0 : 100)
      : roundedPercent(Math.max(0, Math.min(100, ((ts - startTs) / (endTs - startTs)) * 100)));
    return { date, ts, planned, actual };
  });

  return { points };
}
