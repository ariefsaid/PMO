/**
 * The instant of a PostgREST `timestamptz` in MICROSECONDS since the epoch. `Date.parse` keeps only
 * milliseconds while PostgreSQL stores microseconds (migration 0247 does not narrow precision), so
 * `…:00.000001Z` and `…:00.000999Z` would compare equal and fall through to the id tie-break, reversing
 * real chronology. The UTC offset is normalised, so `…T03:00:00.000400Z` and
 * `…T10:00:00.000400+07:00` are the same instant.
 */
export function instantMicros(value: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return Date.parse(value) * 1000;
  return Date.parse(`${m[1]}T${m[2]}${m[4]}`) * 1000 + Number((m[3] ?? '').padEnd(6, '0').slice(0, 6));
}
