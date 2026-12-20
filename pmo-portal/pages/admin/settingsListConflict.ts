import { isNoReplyError } from '@/src/lib/classifyMutationError';
import type { ListPatch } from '@/src/lib/db/conditionalListWrite';
type Row = { id: string; label: string; archived_at: string | null };
type Change =
  | { type: 'add'; label: string }
  | { type: 'rename'; id: string; label: string }
  | { type: 'archive'; id: string; archived: boolean };

export function listConflict(baseline: readonly Row[], current: readonly Row[], applied: Change[]): boolean {
  const known = new Set(baseline.map((row) => row.id));
  for (const original of baseline) {
    const row = current.find((item) => item.id === original.id);
    if (!row) return true;
    if (row.label !== original.label || row.archived_at !== original.archived_at) return true;
  }
  return current.some((row) => !known.has(row.id) && !applied.some((change) => change.type === 'add' && change.label === row.label));
}


export type ListUpdate = { expected: Row; patch: ListPatch };
export async function saveListItem(
  rows: readonly Row[] | undefined,
  change: Exclude<Change, { type: 'add' }>,
  write: (value: ListUpdate) => Promise<Row>,
  refresh: () => Promise<{ data?: readonly Row[]; isError: boolean }>,
): Promise<Row> {
  const expected = rows?.find((row) => row.id === change.id);
  if (!expected) throw new Error('List item unavailable');
  const patch = change.type === 'rename'
    ? { label: change.label.trim() }
    : { archived_at: change.archived ? new Date().toISOString() : null };
  try {
    return await write({ expected, patch });
  } catch (error) {
    if (!isNoReplyError(error)) throw error;
    // A lost response may follow a committed update. Only accept the exact desired row.
    const fresh = await refresh();
    const actual = fresh.data?.find((row) => row.id === change.id);
    const desired = { ...expected, ...patch };
    if (!fresh.isError && actual && actual.label === desired.label &&
      (actual.archived_at === desired.archived_at || (actual.archived_at && desired.archived_at &&
        Date.parse(actual.archived_at) === Date.parse(desired.archived_at)))) return actual;
    throw error;
  }
}
