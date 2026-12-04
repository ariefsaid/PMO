/** Page-level text matching shared by the My work list queries. */
export function normalizeListSearch(query: string): string {
  return query.trim().toLocaleLowerCase();
}

/** A blank search leaves the collection unchanged; missing fields never match a typed term. */
export function textMatches(fields: readonly (string | null | undefined)[], query: string): boolean {
  const needle = normalizeListSearch(query);
  return !needle || fields.some((field) => (field ?? '').toLocaleLowerCase().includes(needle));
}
