import type { DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { FormLine } from './siteReportForm';

/**
 * The label of a changed line says who changed it last and how (REQ-17). Nothing is stored on the line for it: it is read from the latest
 * history row of the line. "Removed by you" is for the author who looks at their own removal.
 */
export type LineViewer = 'author' | 'checker' | 'reader';
export type LineLabelKey = 'mode.checker.changed' | 'mode.checker.removed' | 'mode.checker.added' | 'mode.checker.item' | 'mode.reader.changed' | 'mode.reader.removed' | 'mode.reader.added' | 'mode.reader.item' | 'removedByYou' | 'removedByAuthor' | 'removedByChecker' | 'addedByChecker' | 'itemChosenByChecker' | 'changedByChecker' | 'changedByAuthor';

const FALLBACK: Record<LineLabelKey, string> = {
  'mode.checker.changed': 'Changed', 'mode.checker.removed': 'Removed', 'mode.checker.added': 'Added', 'mode.checker.item': 'Item chosen',
  'mode.reader.changed': 'Quantity changed', 'mode.reader.removed': 'Removed', 'mode.reader.added': 'Added', 'mode.reader.item': 'Item chosen',
  removedByYou: 'Removed by you',
  removedByAuthor: 'Removed by author',
  removedByChecker: 'Removed by checker',
  addedByChecker: 'Added by checker',
  itemChosenByChecker: 'Item chosen by checker',
  changedByChecker: 'Changed by checker',
  changedByAuthor: 'Changed by author',
};

export const lineLabelKey = (k: LineLabelKey) => `lines.${k}`;

/**
 * The words follow the viewer. The person who checks sees short words in grey ("Changed"), the validator sees short words in blue ("Quantity changed"),
 * and the author sees who changed it ("Changed by checker" in blue, "Changed by author" in grey).
 */
export function lineLabel(changes: DsrLineChange[], line: FormLine, viewerIsAuthor: boolean, viewer: LineViewer = viewerIsAuthor ? 'author' : 'reader'): { key: LineLabelKey | null; fallback: string; party: 'author' | 'checker' | null; tone: 'grey' | 'blue' } {
  const mine = line.id ? changes.filter((c) => c.line_id === line.id) : [];
  const last = mine.reduce<DsrLineChange | null>((a, c) => (a === null || c.changed_at >= a.changed_at ? c : a), null);
  if (!last) return { key: null, fallback: '', party: null, tone: 'grey' };
  let key: LineLabelKey;
  if (last.party === 'checker' && viewer !== 'author') {
    const kind = last.field === 'added' ? 'added' : last.field === 'removed' ? 'removed' : last.field === 'item' ? 'item' : 'changed';
    key = `mode.${viewer}.${kind}` as LineLabelKey;
  } else if (last.party === 'checker') {
    key = last.field === 'added' ? 'addedByChecker' : last.field === 'removed' ? 'removedByChecker' : last.field === 'item' ? 'itemChosenByChecker' : 'changedByChecker';
  } else {
    key = last.field === 'removed' ? (viewerIsAuthor ? 'removedByYou' : 'removedByAuthor') : 'changedByAuthor';
  }
  return { key, fallback: FALLBACK[key], party: last.party, tone: last.party === 'checker' && viewer !== 'checker' ? 'blue' : 'grey' };
}
