/** Heights, in px, of the line editor's filled block (cards plus add-line action), measured in the browser. */
export interface LinesReserve { phone: number; md: number }

/** Movement forms (receive, issue, return, transfer): one blank line card. */
export const MOVEMENT_LINES_RESERVE: Record<string, LinesReserve> = {
  receive: { phone: 318.4, md: 138.2 },
  issue: { phone: 324.3, md: 138.2 },
  return: { phone: 238.4, md: 138.2 },
  transfer: { phone: 238.4, md: 138.2 },
};

// Measured in the browser for #3362 (the sheet less its heading, less the 16px under the lines): a grid row is 61px, blank or
// with an item (name and code on one line), a card is 174px (count) or 254px (adjustment, with Direction) blank and 14px more with an item.
const COUNT_NEW = { noWarehouse: { phone: 276, md: 143 }, withWarehouse: { phone: 246, md: 143 } };
const ADJUSTMENT_NEW: LinesReserve = { phone: 326, md: 143 };
/** A reopened draft always shows each line's on-hand row; extra lines add a row or a card. */
const COUNT_DRAFT = { first: { phone: 260, md: 143 }, extra: { phone: 188, md: 61 } };
// The phone cost field is 108px in English and 128px in Indonesian, where its label takes one more line: the reserve is the middle
// (measured by AC-NBR-030). On the grid the cost sits in the row.
const ADJUSTMENT_DRAFT = { first: { phone: 340, md: 143 }, extra: { phone: 268, md: 61 }, cost: { phone: 118, md: 0 } };

/**
 * The count / adjustment editor's reserve. A new document is one blank line: a count shows its fill action once a
 * warehouse is chosen; an adjustment is the same either way. A reopened draft sizes to its lines
 * (`inDirectionLines` of an adjustment's lines also carry a unit-cost field).
 */
export function writeOffLinesReserve(o: { kind: 'count' | 'adjustment'; hasWarehouse: boolean; draftLines?: number; inDirectionLines?: number }): LinesReserve {
  const n = o.draftLines ?? 0;
  if (n < 1) {
    if (o.kind === 'adjustment') return ADJUSTMENT_NEW;
    return o.hasWarehouse ? COUNT_NEW.withWarehouse : COUNT_NEW.noWarehouse;
  }
  if (o.kind === 'count') {
    return { phone: COUNT_DRAFT.first.phone + (n - 1) * COUNT_DRAFT.extra.phone, md: COUNT_DRAFT.first.md + (n - 1) * COUNT_DRAFT.extra.md };
  }
  const c = o.inDirectionLines ?? 0;
  return {
    phone: ADJUSTMENT_DRAFT.first.phone + (n - 1) * ADJUSTMENT_DRAFT.extra.phone + c * ADJUSTMENT_DRAFT.cost.phone,
    md: ADJUSTMENT_DRAFT.first.md + (n - 1) * ADJUSTMENT_DRAFT.extra.md + c * ADJUSTMENT_DRAFT.cost.md,
  };
}
