import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import type { Json } from '@/src/lib/supabase/database.types';
import type { Role } from '@/src/auth/AuthContext';

export interface HomeNeedsSnapshot {
  sources: Record<string, Json>;
  failed: string[];
  counts: Record<string, number>;
}

/** One caller-scoped snapshot; failed sources remain unknown rather than becoming zeroes. */
export async function readHomeNeeds(homeRole?: Role): Promise<HomeNeedsSnapshot> {
  const { data, error } = homeRole
    ? await supabase.rpc('my_home_needs', { p_home_role: homeRole })
    : await supabase.rpc('my_home_needs');
  if (error) throw new AppError(error.message, error.code);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !('sources' in data)) {
    throw new AppError('Home queues unavailable', 'PGRST103');
  }
  return data as unknown as HomeNeedsSnapshot;
}
