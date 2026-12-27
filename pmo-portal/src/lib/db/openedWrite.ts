import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';

/**
 * Save a form's changes to one row without bringing old values back (#3797, REQ-01).
 *
 * A form that writes every field of a row it opened some minutes ago puts the old value back over a colleague's change. This
 * writes only the fields the person changed, and only while each of them still holds the value the person opened (the conditions
 * are part of the UPDATE, so there is no race between a check and the write). A field a colleague changed in the meantime, and
 * the person also changed, refuses the save with `SAV_CHANGED` (`refusals:SAV_CHANGED`, en and id). A field only the colleague
 * changed is left alone. No extra column or read is needed: the opened copy is the version.
 *
 * `opened` omitted (the CLI, the assistant, an import) keeps the earlier behaviour: every field of `next`, no condition
 * (docs/decisions.md OD-SAV-1). A key that `opened` does not carry is written without a condition. When nothing changed
 * nothing is written. The one extra read happens only after a refusal, to tell "a colleague changed it" from "the policy hides it".
 *
 * The caller starts the typed query, so the generated types still check the table and the written columns:
 *   updateFromOpened({ id, next, opened, notFound,
 *     write: (patch) => supabase.from('companies').update(patch as TablesUpdate<'companies'>),
 *     read: (columns, id) => supabase.from('companies').select(columns).eq('id', id).maybeSingle() })
 * Reuse it for any form that saves one row. For a list replaced whole, send the opened rows to the function and refuse under a
 * lock (see migration 3104 and `openedAssessmentQuantities`).
 */
export const SAVE_CHANGED_MESSAGE = 'SAV_CHANGED: this record changed since it was opened';
/** Code of a refused older copy (the database's own stale refusals use 40001). */
export const SAVE_CHANGED_CODE = 'SAV02';

type Reply<T> = PromiseLike<{ data: T; error: { message: string; code?: string } | null }>;
/** The part of the typed update builder this helper uses. */
export interface OpenedWriter {
  eq(column: 'id', value: string): OpenedWriter;
  filter(column: string, operator: string, value: unknown): OpenedWriter;
  select(columns: 'id'): Reply<unknown[] | null>;
}

export interface OpenedWrite {
  id: string;
  /** Every field the form would write. */
  next: Record<string, unknown>;
  /** The values the form opened with. */
  opened?: Record<string, unknown>;
  /** The refusal message when 0 rows were written and the row was not changed by anyone else (the policy, or a deleted row). */
  notFound: string;
  /** Start the update with these values on the typed table. */
  write: (patch: Record<string, unknown>) => OpenedWriter;
  /** Read these columns of the row on the same table (one row by id). */
  read: (columns: string, id: string) => Reply<unknown>;
}

export async function updateFromOpened({ id, next, opened, notFound, write, read }: OpenedWrite): Promise<void> {
  if (!opened) {
    const { data, error } = await write(next).eq('id', id).select('id');
    if (error) throw toAppError(error);
    assertWriteLanded(data, notFound);
    return;
  }
  const patch = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== undefined && !Object.is(opened[key], value)));
  const guarded = Object.keys(patch).filter((key) => opened[key] !== undefined);
  if (Object.keys(patch).length === 0) return;
  let query = write(patch).eq('id', id);
  for (const key of guarded) query = query.filter(key, opened[key] === null ? 'is' : 'eq', opened[key]);
  const { data, error } = await query.select('id');
  if (error) throw toAppError(error);
  if (data?.length) return;
  const current = guarded.length === 0 ? null : (await read(guarded.join(','), id)).data as Record<string, unknown> | null;
  if (current && guarded.some((key) => !Object.is(current[key] ?? null, opened[key]))) throw new AppError(SAVE_CHANGED_MESSAGE, SAVE_CHANGED_CODE);
  assertWriteLanded(data, notFound);
}
