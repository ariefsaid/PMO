/**
 * What an approved change did, read from the tool's answer:
 * - `not_made`: `error` from a tool, or `refused: true` when the database refused the change;
 * - `unsure`: `outcomeUnknown: true` (no answer came back, so it may be saved) or `partial: true` (a part is saved for certain);
 * - `made`: everything else.
 */
export type ChangeOutcome = 'made' | 'not_made' | 'unsure';

export function changeOutcome(result: unknown): ChangeOutcome {
  if (typeof result !== 'object' || result === null) return 'made';
  const r = result as { refused?: unknown; outcomeUnknown?: unknown; partial?: unknown };
  if (r.outcomeUnknown === true || r.partial === true) return 'unsure';
  return 'error' in result || r.refused === true ? 'not_made' : 'made';
}

/** The same change must not run a second time: it was made, or a part of it is saved. */
export function blocksRepeat(result: unknown): boolean {
  return changeOutcome(result) === 'made' || (result as { partial?: unknown }).partial === true;
}
