import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { RateBasis } from '@/src/lib/db/labourCost';

/**
 * Import of own cost rates from a spreadsheet. `labour_rate_import` decides each row with the real save, and undoes all of
 * it when `p_save` is false, so the preview and the save use one rule. `org_id` is never sent. Amounts are exact text.
 */
export interface LabourRateImportRow {
  /** Row number in the spreadsheet: the header is row 1. */
  n: number;
  code: string; basis: RateBasis; amount: string; start: string;
  class: string | null; overtime: string | null; day_hours: string | null; month_hours: string | null;
}
type StandardValue = 'class' | 'overtime' | 'day_hours' | 'month_hours';
export interface LabourRateImportAnswer {
  n: number; case: 'new' | 'changed' | 'unchanged' | 'refused'; reason: string | null; detail: Record<string, string>;
  person: string | null; code: string; class: string | null;
  /** The values that were empty in the file and came from the standard. */
  used: StandardValue[];
  ended: { amount: string; basis: RateBasis; on: string } | null;
  replaces: { source: 'class' | 'role'; name: string } | null;
}

/** One call, in the order given. The database takes at most 500 rows. */
export async function importLabourRates(rows: LabourRateImportRow[], save: boolean): Promise<LabourRateImportAnswer[]> {
  const { data, error } = await supabase.rpc('labour_rate_import', { p_rows: rows.map((row) => ({ ...row })), p_save: save });
  if (error) throw toAppError(error);
  const answers = (data as { rows?: LabourRateImportAnswer[] } | null)?.rows;
  if (!Array.isArray(answers)) throw new AppError('The import gave no answer.');
  return answers;
}
