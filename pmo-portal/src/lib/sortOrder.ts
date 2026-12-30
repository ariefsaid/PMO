import { instantMicros } from '@/src/lib/instantMicros';

/** Byte-wise text order. `localeCompare` would order ids and ISO dates by the locale, not by the value. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Earlier instant first, to the microsecond and across UTC offsets. Never compare timestamps as text. */
export function compareInstants(a: string, b: string): number {
  return instantMicros(a) - instantMicros(b);
}

/** Newest `created_at` first, then `id` ascending so equal instants keep one order. */
export function newestFirst(a: { id: string; created_at: string }, b: { id: string; created_at: string }): number {
  return compareInstants(b.created_at, a.created_at) || compareText(a.id, b.id);
}
