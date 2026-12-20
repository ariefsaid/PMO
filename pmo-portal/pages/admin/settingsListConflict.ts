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
    if (row.label !== original.label || Boolean(row.archived_at) !== Boolean(original.archived_at)) return true;
  }
  return current.some((row) => !known.has(row.id) && !applied.some((change) => change.type === 'add' && change.label === row.label));
}

// A successful write changes the expected preimage even while other rows remain dirty.
export function rebaseListWrite<T extends Row>(baseline: readonly T[], change: Change): readonly T[] {
  if (change.type === 'add') return baseline;
  return baseline.map((row) => row.id !== change.id ? row : change.type === 'rename'
    ? { ...row, label: change.label }
    : { ...row, archived_at: change.archived ? 'applied' : null });
}
