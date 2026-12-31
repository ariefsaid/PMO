type Values = Record<string, unknown>;
export interface StoredLine {
  id: string; position: number; work_order_line_id: string | null; description: string | null; removed: boolean;
  sub_stage?: string | null; section_id?: string | null; name?: string | null;
}

const keyOf = (item: unknown, stage: unknown) => `${typeof item === 'string' ? item : ''}|${typeof stage === 'string' ? stage.trim() : ''}`;

/**
 * A save of a report that already has lines must send the id of each of them, or the database refuses it (it would drop a reported quantity).
 * The model sends the lines it knows. A line the model sends without an id takes the id of a stored line with the same contract item and stage.
 * When several lines share item and stage they match in order, and only when the model and the report hold the same number of them: otherwise
 * none matches and the line is a new one. A position alone never gives an id.
 * A stored line without a contract item (written by the foreman) that the model did not send is sent back with all its fields, so the save does not
 * remove it. A stored item line that the model leaves out is removed, as before: it is returned in `removed` so the text the person approves names it.
 * The assistant adds no line without a contract item: a line with no id needs an item and a quantity, or the function returns null.
 */
export function withStoredLineIds(given: Values[], stored: StoredLine[]): { lines: Values[]; removed: StoredLine[] } | null {
  const live = stored.filter((line) => !line.removed).sort((a, b) => a.position - b.position);
  const sent = new Set(given.map((line) => line.id).filter((id): id is string => typeof id === 'string'));
  const free = live.filter((line) => line.work_order_line_id !== null && !sent.has(line.id));
  const byKey = new Map<string, StoredLine[]>();
  for (const line of free) byKey.set(keyOf(line.work_order_line_id, line.sub_stage), [...(byKey.get(keyOf(line.work_order_line_id, line.sub_stage)) ?? []), line]);
  const givenCount = new Map<string, number>();
  for (const line of given) if (typeof line.id !== 'string') givenCount.set(keyOf(line.workOrderLineId, line.subStage), (givenCount.get(keyOf(line.workOrderLineId, line.subStage)) ?? 0) + 1);
  const used = new Map<string, number>();
  const matched = new Set<string>();
  const out = given.map((line) => {
    if (typeof line.id === 'string' || typeof line.workOrderLineId !== 'string') return line;
    const key = keyOf(line.workOrderLineId, line.subStage);
    const candidates = byKey.get(key) ?? [];
    if (candidates.length === 0 || candidates.length !== givenCount.get(key)) return line;
    const n = used.get(key) ?? 0;
    used.set(key, n + 1);
    matched.add(candidates[n].id);
    return { ...line, id: candidates[n].id };
  });
  if (out.some((line) => typeof line.id !== 'string' && (typeof line.workOrderLineId !== 'string' || line.quantity === undefined || line.quantity === null || line.quantity === ''))) return null;
  const kept = live.filter((line) => line.work_order_line_id === null && !sent.has(line.id))
    .map((line) => ({
      id: line.id,
      ...(line.description ? { description: line.description } : {}),
      ...(line.sub_stage ? { subStage: line.sub_stage } : {}),
      ...(line.section_id ? { sectionId: line.section_id } : {}),
    }));
  const removed = free.filter((line) => !matched.has(line.id));
  return { lines: [...out, ...kept], removed };
}

/** The sentence the person approves when the save removes lines the model left out. */
export function removedLinesSentence(removed: StoredLine[], language: 'en' | 'id'): string {
  if (removed.length === 0) return '';
  const names = removed.map((line) => line.name || line.description || `#${line.position}`).join(', ');
  return language === 'id' ? ` Baris yang dihapus: ${names}.` : ` Lines that will be removed: ${names}.`;
}
