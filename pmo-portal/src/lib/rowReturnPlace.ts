export interface Place {
  scope: string;
  key: string;
  organisation: string;
  userId: string;
  realRole: string | null | undefined;
  effectiveRole: string | null | undefined;
  rowId: string;
  opener: string;
  detail?: string;
  /** How far the page was scrolled when the record was opened. */
  scrollTop?: number;
  at: number;
}

/** One place at a time, in memory only: it names no data and dies with the tab. */
export const rowReturn: { place?: Place } = {};

/** The current history entry is the list that a remembered row belongs to. */
export function rowReturnPending(): boolean {
  const key = (window.history.state as { key?: unknown } | null)?.key;
  return rowReturn.place !== undefined && rowReturn.place.key === (key ?? 'default');
}
