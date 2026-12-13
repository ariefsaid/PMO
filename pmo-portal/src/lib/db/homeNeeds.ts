import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { Json } from '@/src/lib/supabase/database.types';
import type { Role } from '@/src/auth/AuthContext';

export interface HomeNeedsSnapshot {
  sources: Record<string, Json | undefined>;
  failed: string[];
  counts: Record<string, number>;
}

/** One caller-scoped snapshot; failed sources remain unknown rather than becoming zeroes. */
export async function readHomeNeeds(homeRole?: Role, waitsOnly = false, client: typeof supabase = supabase): Promise<HomeNeedsSnapshot> {
  const { data, error } = homeRole || waitsOnly
    ? await client.rpc('my_home_needs', { ...(homeRole ? { p_home_role: homeRole } : {}), ...(waitsOnly ? { p_waits_only: true } : {}) })
    : await client.rpc('my_home_needs');
  if (error) throw toAppError(error);
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || !data.sources || typeof data.sources !== 'object' || Array.isArray(data.sources)
    || !Array.isArray(data.sources.approvals)
    || !Array.isArray(data.failed) || !data.failed.every((source) => typeof source === 'string')
    || !data.counts || typeof data.counts !== 'object' || Array.isArray(data.counts)) {
    throw new AppError('Home queues unavailable', 'PGRST103');
  }
  const counts = Object.fromEntries(Object.entries(data.counts).map(([kind, count]) => {
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
      throw new AppError('Home queues unavailable', 'PGRST103');
    }
    return [kind, count];
  }));
  return { sources: data.sources, failed: data.failed.filter((source): source is string => typeof source === 'string'), counts };
}
