import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';

/**
 * Do the Billing board and Billing plan entry links have anything behind them? (migration 2876.) One security-invoker read that
 * stops at the first row, instead of reading the whole board and the whole plan only to count them.
 */
export interface BillingEntryLinks {
  hasPlanCandidates: boolean;
  hasBoardClaims: boolean;
}

export async function getBillingEntryLinks(): Promise<BillingEntryLinks> {
  const { data, error } = await supabase.rpc('billing_entry_links');
  if (error) throw new AppError(error.message, error.code);
  const row = data?.[0];
  return { hasPlanCandidates: row?.has_plan_candidates === true, hasBoardClaims: row?.has_board_claims === true };
}
