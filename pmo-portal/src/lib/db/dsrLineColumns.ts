import { supabase } from '@/src/lib/supabase/client';
import { assertSaved, toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';
import type { Json } from '@/src/lib/supabase/database.types';

/**
 * #3952 (REQ-11): the organisation's own extra columns for the lines of a daily site report (migration 3183). An Admin adds,
 * renames, reorders, changes the choices of and archives a column. Its type is fixed once it exists: the database refuses a change
 * and the update here never sends one. The database stamps org_id and refuses the 13th active column.
 */
export type LineColumnKind = 'text' | 'number' | 'choice';
export interface LineColumn { id: string; label: string; kind: LineColumnKind; options: string[] | null; sort_order: number; archived_at: string | null }
export interface LineColumnInput { label: string; kind: LineColumnKind; options: string[] | null; sortOrder: number }

/** The most active columns an organisation can have, as the database holds them. */
export const LINE_COLUMN_LIMIT = 12;
export const LINE_COLUMN_LABEL_MAX = 80;

/** Every column, live and archived (an old report still shows the value of an archived one), in the organisation's order. */
export async function listLineColumns(): Promise<LineColumn[]> {
  const rows = await fetchAllPages((from, to) => supabase.from('dsr_line_columns')
    .select('id, label, kind, options, sort_order, archived_at').order('sort_order').order('label').order('id').range(from, to));
  return rows.map((r) => ({
    id: r.id, label: r.label, sort_order: r.sort_order, archived_at: r.archived_at,
    kind: r.kind === 'number' || r.kind === 'choice' ? r.kind : 'text',
    options: Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === 'string') : null,
  }));
}

/** One choice per line, trimmed, blank lines dropped. */
export const parseChoices = (text: string): string[] => text.split('\n').map((line) => line.trim()).filter(Boolean);

export async function createLineColumn(input: LineColumnInput): Promise<void> {
  const { error } = await supabase.from('dsr_line_columns').insert({
    label: input.label.trim(), kind: input.kind, options: (input.kind === 'choice' ? input.options : null) as Json, sort_order: input.sortOrder,
  });
  if (error) throw toAppError(error);
}

/** Name, choices and order only: the type stays as it was added. */
export async function updateLineColumn(id: string, patch: { label: string; options: string[] | null; sortOrder: number }): Promise<void> {
  const { data, error } = await supabase.from('dsr_line_columns')
    .update({ label: patch.label.trim(), options: patch.options as Json, sort_order: patch.sortOrder }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertSaved(data);
}

/** Archive hides the column from new reports; the values old reports hold stay readable. */
export async function setLineColumnArchived(id: string, archived: boolean): Promise<void> {
  const { data, error } = await supabase.from('dsr_line_columns').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertSaved(data);
}
