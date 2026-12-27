import { useDeferredValue, useState } from 'react';
import { listScrollRestorePending } from '@/src/lib/listReturnContext';
import { rowReturnPending } from '@/src/lib/rowReturnPlace';

/** About one screen of table rows. */
export const FIRST_TABLE_ROWS = 16;
/** The same for a table whose rows have a second line under the name. */
const FIRST_TWO_LINE_ROWS = 11;

export function firstTableRows(columns: readonly { secondaryCell?: unknown }[]): number {
  return columns.some((col) => col.secondaryCell) ? FIRST_TWO_LINE_ROWS : FIRST_TABLE_ROWS;
}

/**
 * How many rows of a long list to draw now (#3757). The first screenful is drawn and shown at once. React then draws the
 * rest in the background, in small steps, so a person sees and can use the page sooner. A list that already shows all its
 * rows keeps showing them: later changes are drawn in one go. `whole` turns this off, for a link that points at one row.
 * Going back to a list also draws it whole at once: the remembered place may be below the first screenful.
 */
export function useFirstRows(total: number, first: number, whole = false): number {
  const long = total > first;
  const [returning] = useState(() => listScrollRestorePending() || rowReturnPending());
  // A starting value makes React draw twice even when nothing changes, so a short list gives none.
  const rest = useDeferredValue(long, long ? false : undefined);
  return whole || returning || rest || !long ? total : first;
}
