/**
 * The list with the item at `index` moved one place up (-1) or down (1). Every ordered editor moves its rows with this
 * one rule (#2989). At an end of the list, or for an index that is not in it, the same list comes back.
 */
export function moveItem<T>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
