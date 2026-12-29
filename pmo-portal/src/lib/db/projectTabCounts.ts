import { toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';

/** The number on each counted project tab. A tab without a number is absent: it is not counted, or the project cannot be read. */
export type ProjectTabCounts = Partial<Record<'procurement' | 'tasks' | 'issues' | 'documents', number>>;

/** Every tab count in one read, each with the meaning of the count the tab reports once it is open (#2133). */
export async function getProjectTabCounts(projectId: string, includeProcurement: boolean): Promise<ProjectTabCounts> {
  const { data, error } = await supabase.rpc('get_project_tab_counts', { p_project_id: projectId, p_include_procurement: includeProcurement });
  if (error) throw toAppError(error);
  const row: Record<string, unknown> = data?.[0] ?? {};
  const out: ProjectTabCounts = {};
  for (const tab of ['procurement', 'tasks', 'issues', 'documents'] as const) {
    const count = row[tab];
    if (typeof count === 'number') out[tab] = count;
  }
  return out;
}
