/** A tool answer that changed nothing: `error` from a tool, or `refused: true` when the database refused the change. */
export function changeNotDone(result: unknown): boolean {
  return typeof result === 'object' && result !== null && ('error' in result || (result as { refused?: unknown }).refused === true);
}
