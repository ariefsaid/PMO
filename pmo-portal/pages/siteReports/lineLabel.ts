import type { DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { FormLine } from './siteReportForm';

/**
 * The label of a changed line says who changed it last and how (REQ-17). Nothing is stored on the line for it: it is read from the latest
 * history row of the line. "Removed by you" is for the author who looks at their own removal.
 */
export type LineLabelKey = 'removedByYou' | 'removedByAuthor' | 'removedByChecker' | 'addedByChecker' | 'itemChosenByChecker' | 'changedByChecker' | 'changedByAuthor';

const FALLBACK: Record<LineLabelKey, string> = {
  removedByYou: 'Removed by you',
  removedByAuthor: 'Removed by author',
  removedByChecker: 'Removed by checker',
  addedByChecker: 'Added by checker',
  itemChosenByChecker: 'Item chosen by checker',
  changedByChecker: 'Changed by checker',
  changedByAuthor: 'Changed by author',
};

export const lineLabelKey = (k: LineLabelKey) => `lines.${k}`;

export function lineLabel(changes: DsrLineChange[], line: FormLine, viewerIsAuthor: boolean): { key: LineLabelKey | null; fallback: string; party: 'author' | 'checker' | null } {
  const mine = line.id ? changes.filter((c) => c.line_id === line.id) : [];
  const last = mine.reduce<DsrLineChange | null>((a, c) => (a === null || c.changed_at >= a.changed_at ? c : a), null);
  if (!last) return { key: null, fallback: '', party: null };
  let key: LineLabelKey;
  if (last.party === 'checker') {
    key = last.field === 'added' ? 'addedByChecker' : last.field === 'removed' ? 'removedByChecker' : last.field === 'item' ? 'itemChosenByChecker' : 'changedByChecker';
  } else {
    key = last.field === 'removed' ? (viewerIsAuthor ? 'removedByYou' : 'removedByAuthor') : 'changedByAuthor';
  }
  return { key, fallback: FALLBACK[key], party: last.party };
}
