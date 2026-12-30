import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { AppError, toAppError } from '@/src/lib/appError';
import type { ProjectStatus } from '@/src/lib/db/projectTransitions';
import type { StageNameRow } from '@/src/lib/status/orgStageNames';

/**
 * #2906: the organisation's stage names, on pipeline_stage_config (one row per stage key). `org_id` is never
 * sent: RLS scopes the read to the caller's organisation and lets only an active Admin write.
 */
export async function listStageNames(): Promise<StageNameRow[]> {
  return (await fetchAllPages((from, to) => supabase
    .from('pipeline_stage_config')
    .select('status, label_en, label_id')
    .order('status')
    .range(from, to))) as StageNameRow[];
}

/** `others` = the names the OTHER stages show in the same language; the caller passes the shipped wording
 *  for any stage that has no name of its own in that language. */
export function validateStageName(name: string, others: readonly string[]): 'tooLong' | 'duplicate' | null {
  const n = name.trim();
  if (!n) return null;
  if (n.length > 40) return 'tooLong';
  if (others.some((o) => o.trim().toLowerCase() === n.toLowerCase())) return 'duplicate';
  return null;
}

/** Writes only the languages in `names`: a colleague may have changed the other one since the page loaded (#2989). */
export async function saveStageName(status: string, names: { en?: string; id?: string }): Promise<void> {
  const { data, error } = await supabase
    .from('pipeline_stage_config')
    .update({
      ...(names.en !== undefined ? { label_en: names.en.trim() || null } : {}),
      ...(names.id !== undefined ? { label_id: names.id.trim() || null } : {}),
    })
    .eq('status', status as ProjectStatus)
    .select('status');
  if (error) throw toAppError(error);
  if (!data?.length) throw new AppError('not authorized', '42501');
}
