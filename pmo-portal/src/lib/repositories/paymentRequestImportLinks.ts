import { AppError } from '@/src/lib/appError';
import { invokeWithTimeout } from '@/src/lib/supabase/invokeWithTimeout';
import { supabase } from '@/src/lib/supabase/client';
import { throwInvokeError } from './repositoryErrors';

/** One call checks at most 200 addresses, 20 at a time, each for at most 5 seconds. */
const INVOKE_TIMEOUT_MS = 90_000;

export interface ImportLinkCheck { checked: number; reached: number; not_reached: number; remaining: number }

const unavailable = (error: unknown) => new AppError(error instanceof Error ? error.message : 'The document links could not be checked', 'LINK_CHECK_FAILED');

/** Checks the next document links of one history import. The caller asks again while `remaining` is above 0. */
export async function checkPaymentRequestImportLinks(batchId: string): Promise<ImportLinkCheck> {
  const { data, error } = await invokeWithTimeout(
    supabase.functions.invoke<ImportLinkCheck>('payment-request-import-links', { body: { batch_id: batchId } }),
    INVOKE_TIMEOUT_MS,
  );
  if (error) await throwInvokeError(error, undefined, unavailable);
  if (!data || typeof data.remaining !== 'number') throw unavailable(null);
  return data;
}
