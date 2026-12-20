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
    const rename = applied.filter((change): change is Extract<Change, { type: 'rename' }> => change.type === 'rename' && change.id === row.id).at(-1);
    const archive = applied.filter((change): change is Extract<Change, { type: 'archive' }> => change.type === 'archive' && change.id === row.id).at(-1);
    if (row.label !== original.label && row.label !== rename?.label) return true;
    if (Boolean(row.archived_at) !== Boolean(original.archived_at) && Boolean(row.archived_at) !== archive?.archived) return true;
  }
  return current.some((row) => !known.has(row.id) && !applied.some((change) => change.type === 'add' && change.label === row.label));
}
