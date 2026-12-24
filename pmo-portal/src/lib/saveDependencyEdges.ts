import { settleLimited } from '@/src/lib/settleLimited';

/**
 * Adds and removes the edges of one task, four requests at a time, with one refresh after the last.
 * The edges all start at the same task and the database holds no cycle rule for them (the form checks
 * cycles before it offers a choice), so the order of the requests does not matter. Every request runs to the end, so
 * edges that were saved stay saved and refresh. The first failure is then thrown for the form to show.
 */
export async function saveDependencyEdges(
  batch: <T>(run: () => Promise<T>) => Promise<T>,
  deps: { add: readonly string[]; remove: readonly string[] },
  add: (dependsOnId: string) => Promise<unknown>,
  remove: (dependsOnId: string) => Promise<unknown>,
): Promise<void> {
  const ops = [...deps.add.map((id) => () => add(id)), ...deps.remove.map((id) => () => remove(id))];
  if (!ops.length) return;
  const results = await batch(() => settleLimited(ops, 4, (op) => op()));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
}
