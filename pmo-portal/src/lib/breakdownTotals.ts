import { sumDecimal } from '@/src/lib/exactDecimal';

/** Totals use only complete authoritative rows and never combine unlike units. */
export function breakdownTotals(rows: ReadonlyArray<{ unit: string; value: string | number | null | undefined }>, complete = true): Array<{ unit: string; value: string }> | null {
  if (!complete || rows.some((row) => !row.unit || row.value == null || !/^-?\d+(?:\.\d+)?$/.test(String(row.value)))) return null;
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const values = grouped.get(row.unit) ?? [];
    values.push(String(row.value));
    grouped.set(row.unit, values);
  }
  return [...grouped].map(([unit, values]) => ({ unit, value: sumDecimal(values, values.reduce((scale, v) => Math.max(scale, (v.split('.')[1] ?? '').length), 0)) }));
}
