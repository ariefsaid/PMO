import { AppError, toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';

/**
 * Resolve the organisation of a settings read or write using the caller's organization read policy.
 * A writer passes its refusal message. A reader passes `null` and gets `null` back when no organisation is visible, so it
 * can show its own default. A failed read and a second visible organisation always throw.
 */
export async function getVisibleOrganizationId(refusal?: string): Promise<string>;
export async function getVisibleOrganizationId(whenNone: null): Promise<string | null>;
export async function getVisibleOrganizationId(refusal?: string | null): Promise<string | null> {
  const { data, error } = await supabase.from('organizations').select('id').limit(2); // bounded: the read policy shows only the caller's own organisation; two rows are read to refuse an answer that is not exactly one, below
  if (error) throw toAppError(error);
  if (!data?.length && refusal === null) return null;
  if (!data?.length && refusal) throw new AppError(refusal, '42501');
  if (data?.length !== 1) throw new AppError('No single organisation is readable for the current user', 'no-org');
  return data[0].id;
}
