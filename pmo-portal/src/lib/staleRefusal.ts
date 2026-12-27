import { parseRefusal } from '@/src/lib/refusals';

/**
 * The refusal codes that mean "the record changed after you opened it" (#3797). A form that saves a record or a list from a
 * copy it opened shows these as a recoverable error: the typed values stay, and the person may reload. A new function that
 * refuses an older copy adds its code here and its sentence to `refusals.json` (en and id).
 */
export const STALE_REFUSAL_CODES: readonly string[] = ['SAV_CHANGED', 'PRG_STALE'];

export function isStaleRefusal(err: unknown): boolean {
  const code = parseRefusal(err)?.code;
  return code !== undefined && STALE_REFUSAL_CODES.includes(code);
}
