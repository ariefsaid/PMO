/** Find the next remaining queue entry, which the success line offers to open, using its position after the decided entry is removed. */
export function nextDecisionItem(keys: readonly string[], decided: string, pageSize: number): { key: string; page: number } | null {
  const index = keys.indexOf(decided);
  if (index < 0 || keys.length < 2) return null;
  const remaining = keys.filter((key) => key !== decided);
  const nextIndex = index % remaining.length;
  return { key: remaining[nextIndex], page: Math.floor(nextIndex / pageSize) + 1 };
}
