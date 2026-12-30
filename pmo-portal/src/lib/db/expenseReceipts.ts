import { toStorageAppError } from '@/src/lib/storageError';
import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { sanitizeFilename } from '@/src/lib/storageKey';
import { signAttachmentUrl } from '@/src/lib/attachments';
import type { Tables } from '@/src/lib/supabase/database.types';
import { newestFirst } from '@/src/lib/sortOrder';

/**
 * Expense receipts (#775, migration 0247 §2/§5): rows in `expense_claim_files`, objects in the private
 * `expense-receipts` bucket at {org}/{claim}/{file}/{filename}. The org segment is read from the claim row,
 * never accepted from the caller (the procurementFiles/documents pattern). Storage RLS is the authority.
 */
export type ExpenseReceiptRow = Tables<'expense_claim_files'>;

const BUCKET = 'expense-receipts';
export const EXPENSE_RECEIPTS_BUCKET = BUCKET;
export const RECEIPT_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg', '.webp'] as const;
export const RECEIPT_INPUT_ACCEPT = RECEIPT_EXTENSIONS.join(',');

function throwWrite(error: { message: string; code?: string }): never {
  throw toAppError(error);
}
function throwStorage(error: { message: string; status?: number | string; statusCode?: string; code?: string }): never {
  throw toStorageAppError(error);
}

export function receiptExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot).toLowerCase() : '';
}

export function buildExpenseReceiptPath(orgId: string, claimId: string, fileId: string, fileName: string): string {
  return `${orgId}/${claimId}/${fileId}/${sanitizeFilename(fileName)}`;
}

/**
 * EVERY live (unarchived) receipt of one claim. A one-shot read is capped by PostgREST (`db-max-rows`) with
 * no error, so a claim with more files than one response would silently hide receipts; the scan is keyed on
 * the unique `id` (see `pagedRead`), then the newest-first order is restored in memory.
 */
export async function listExpenseReceipts(claimId: string): Promise<ExpenseReceiptRow[]> {
  const rows = await fetchAllRowsByKeyset<ExpenseReceiptRow>(async (afterId, limit) => {
    let query = supabase
      .from('expense_claim_files')
      .select('*')
      .eq('claim_id', claimId)
      .is('archived_at', null)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    const { data, error } = await query.limit(limit);
    return { data, error };
  });
  return rows.sort(newestFirst);
}

export type ReceiptRecoveryResult =
  | { objectExists: boolean; objectExistsError?: never }
  | { objectExists?: never; objectExistsError: unknown }
  | { objectExists?: never; objectExistsError?: never };

export async function prepareReceiptUploadWithId(
  claimId: string,
  fileId: string,
  fileName: string,
  stable: boolean,
  checkObjectExists?: (path: string) => Promise<boolean>,
): Promise<{ signedUrl: string; path: string } & ReceiptRecoveryResult> {
  const ext = receiptExtension(fileName);
  if (!(RECEIPT_EXTENSIONS as readonly string[]).includes(ext)) throw new AppError(`File type not allowed (${ext || 'none'})`);
  if (stable && !fileId.trim()) throw new AppError('Receipt capture requires a stable file ID.', '22023');
  const { data: claim, error } = await supabase.from('expense_claims').select('org_id').eq('id', claimId).maybeSingle();
  if (error) throwWrite(error);
  if (!claim) throw new AppError('Expense claim not found');
  const path = buildExpenseReceiptPath((claim as { org_id: string }).org_id, claimId, fileId, fileName);
  const signedUpload = supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  const recovery = checkObjectExists?.(path).then(
    (objectExists): ReceiptRecoveryResult => ({ objectExists }),
    (objectExistsError: unknown): ReceiptRecoveryResult => ({ objectExistsError }),
  );
  const { data, error: storageError } = await signedUpload;
  if (storageError) throwStorage(storageError);
  if (stable && (!data?.signedUrl || data.path !== path)) throw new AppError('Could not create a stable receipt upload URL.');
  if (!data?.signedUrl) throw new AppError('Could not create upload URL');
  return { signedUrl: data.signedUrl, path: data.path, ...await recovery };

}

export async function prepareExpenseReceiptUpload(claimId: string, fileName: string): Promise<{ signedUrl: string; path: string }> {
  return prepareReceiptUploadWithId(claimId, crypto.randomUUID(), fileName, false);
}

export async function confirmExpenseReceiptUpload(claimId: string, path: string, title: string | null): Promise<ExpenseReceiptRow> {
  const { data, error } = await supabase
    .from('expense_claim_files')
    .insert({ claim_id: claimId, file_path: path, title: title?.trim() || null })
    .select()
    .single();
  if (error) throwWrite(error);
  return data as ExpenseReceiptRow;
}

export async function archiveExpenseReceipt(id: string): Promise<void> {
  const { data, error } = await supabase
    .from('expense_claim_files')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) throwWrite(error);
  assertWriteLanded(data, 'Receipt not found, or the claim can no longer be edited.');
}

export async function getExpenseReceiptUrl(path: string, opts?: { download?: boolean }): Promise<string> {
  return signAttachmentUrl(BUCKET, path, { download: opts?.download, downloadFallback: 'receipt' });
}

export async function cleanupExpenseReceiptObject(path: string): Promise<void> {
  if (!path) return;
  await supabase.storage.from(BUCKET).remove([path]);
}
