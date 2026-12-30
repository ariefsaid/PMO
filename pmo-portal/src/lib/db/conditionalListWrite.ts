import { AppError, toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';

export interface ListPreimage { id: string; label: string; archived_at: string | null }
export type ListPatch = { label: string } | { archived_at: string | null };
type ListTable = 'incident_types' | 'safety_list_items' | 'dsr_idle_reasons' | 'dsr_weather_conditions' | 'work_order_types';

/** Compare the editable preimage in the UPDATE itself, then return the database postimage. */
export async function conditionalListWrite(table: ListTable, expected: ListPreimage, patch: ListPatch): Promise<ListPreimage> {
  const values = 'label' in patch ? { label: patch.label.trim() } : patch;
  let query = supabase.from(table).update(values).eq('id', expected.id).eq('label', expected.label);
  query = expected.archived_at === null ? query.is('archived_at', null) : query.eq('archived_at', expected.archived_at);
  const { data, error } = await query.select('id, label, archived_at');
  if (error) throw toAppError(error);
  if (!data || data.length !== 1) throw new AppError('List item changed or is no longer writable', 'LIST_STALE');
  return data[0];
}
