import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';

/**
 * Do the Billing board and Billing plan entry links have anything behind them? (migrations 2876, 2880.) One security-invoker read that
 * stops at the first row, instead of reading the whole board and the whole plan only to count them.
 */
export interface BillingEntryLinks {
  hasPlanCandidates: boolean;
  hasBoardClaims: boolean;
  /** A billing plan is set: a monthly target, a month target or the reminder on (2880). */
  hasPlanSettings: boolean;
}

export async function getBillingEntryLinks(): Promise<BillingEntryLinks> {
  const { data, error } = await supabase.rpc('billing_entry_links');
  if (error) throw new AppError(error.message, error.code);
  const row = data?.[0];
  return { hasPlanCandidates: row?.has_plan_candidates === true, hasBoardClaims: row?.has_board_claims === true, hasPlanSettings: row?.has_plan_settings === true };
}
