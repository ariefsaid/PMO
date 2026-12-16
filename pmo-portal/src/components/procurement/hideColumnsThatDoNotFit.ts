/** The columns that do not fit leave first: Raised by, then Project. Minimums plus 32px padding each plus 80px for the actions column must fit the list width. */
export function hideColumnsThatDoNotFit(columns: ReadonlyArray<{ key: string; minSize?: number; exportOnly?: boolean }>, start: ReadonlySet<string>, listWidth: number): Set<string> {
  const hidden = new Set(start);
  const need = () => 80 + columns.filter((col) => !col.exportOnly && !hidden.has(col.key)).reduce((sum, col) => sum + (col.minSize ?? 120) + 32, 0);
  for (const key of ['owner', 'project']) {
    if (need() <= listWidth) break;
    if (columns.some((col) => col.key === key)) hidden.add(key);
  }
  return hidden;
}
