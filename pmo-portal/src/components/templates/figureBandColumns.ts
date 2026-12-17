/**
 * How many columns a figure band of `count` cells uses on a wide screen, and how far the last cell reaches so no cell
 * is left empty. Up to four cells share one row. Five and six make 3 and 2 (the last cell spans two) or 3 and 3. More use the
 * width (3 to 6) that leaves the fewest empty cells, and the last cell spans what is left.
 */
export function figureBandColumns(count: number): { columns: number; lastSpan: number } {
  if (count <= 4) return { columns: Math.max(count, 1), lastSpan: 1 };
  if (count === 5) return { columns: 3, lastSpan: 2 };
  if (count === 6) return { columns: 3, lastSpan: 1 };
  const empty = (columns: number) => (columns - (count % columns)) % columns;
  let best = 6;
  for (const columns of [5, 4, 3]) if (empty(columns) < empty(best)) best = columns;
  return { columns: best, lastSpan: 1 + empty(best) };
}
