import { useDeferredValue } from 'react';

/** About one screen of table rows. */
export const FIRST_TABLE_ROWS = 16;

/**
 * How many rows of a long list to draw now (#3757). The first screenful is drawn and shown at once. React then draws the
 * rest in the background, in small steps, so a person sees and can use the page sooner. A list that already shows all its
 * rows keeps showing them: later changes are drawn in one go. `whole` turns this off, for a link that points at one row.
 */
export function useFirstRows(total: number, first: number, whole = false): number {
  const rest = useDeferredValue(total > first, false);
  return whole || rest || total <= first ? total : first;
}
