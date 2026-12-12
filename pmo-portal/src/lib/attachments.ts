import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import { toStorageAppError } from '@/src/lib/storageError';
import { OFFICE_PREVIEW_URL_SECONDS, SIGNED_URL_EXPIRY_SECONDS } from '@/src/lib/fileConstants';

/**
 * One storage-attachment routine for every data module (#2985): validate the file, upload the object, write the record,
 * remove the object when the record write fails, and sign a time-limited link. Record-before-object removal is the
 * module's own order, so a refused record delete never loses the file.
 */

/** How long a signed link lives: `view` by default, `short` for a link the screen opens once, right away. */
export const ATTACHMENT_URL_SECONDS = { view: SIGNED_URL_EXPIRY_SECONDS, short: OFFICE_PREVIEW_URL_SECONDS } as const;

export type AttachmentRefusal = 'count' | 'size' | 'type';

export interface AttachmentRule {
  maxCount: number;
  maxBytes: number;
  allowedMime: readonly string[];
}

/** Why a file may not be attached (null = fine): the count first, then the size, then the type. `mime` overrides `file.type`. */
export function attachmentRefusal(file: { size: number; type: string }, liveCount: number, rule: AttachmentRule, mime = file.type): AttachmentRefusal | null {
  if (liveCount >= rule.maxCount) return 'count';
  if (file.size > rule.maxBytes) return 'size';
  if (!rule.allowedMime.includes(mime)) return 'type';
  return null;
}

/** Upload the object, then write its record. A failed record write normally removes the object (best effort) and rethrows. */
export async function uploadThenRecord<T>(a: {
  bucket: string;
  path: string;
  file: File;
  contentType?: string;
  record: () => Promise<T>;
  uploadError?: (error: { message: string }) => Error;
  propagateCleanupError?: boolean;
  shouldCleanup?: () => boolean;
}): Promise<T> {
  const bucket = supabase.storage.from(a.bucket);
  const { error } = await bucket.upload(a.path, a.file, { contentType: a.contentType ?? (a.file.type || undefined), upsert: false });
  if (error) throw a.uploadError ? a.uploadError(error) : toStorageAppError(error);
  try {
    return await a.record();
  } catch (recordError) {
    if (a.shouldCleanup && !a.shouldCleanup()) throw recordError;
    try {
      await bucket.remove([a.path]); // no orphan object behind a refused record
    } catch (cleanupError) {
      if (a.propagateCleanupError) throw cleanupError;
      // Best effort: the record error is the one the caller needs.
    }
    throw recordError;
  }
}

/** A signed link to one object. `download` forces an attachment download under the object's file name. */
export async function signAttachmentUrl(bucket: string, path: string, opts?: {
  expiresIn?: number;
  download?: boolean;
  downloadFallback?: string;
  missingMessage?: string;
  storageError?: (error: { message: string }) => Error;
}): Promise<string> {
  const seconds = opts?.expiresIn ?? ATTACHMENT_URL_SECONDS.view;
  const store = supabase.storage.from(bucket);
  const { data, error } = opts?.download
    ? await store.createSignedUrl(path, seconds, { download: path.split('/').pop() || opts.downloadFallback || 'file' })
    : await store.createSignedUrl(path, seconds);
  if (error) throw opts?.storageError ? opts.storageError(error) : toStorageAppError(error);
  if (!data?.signedUrl) throw new AppError(opts?.missingMessage ?? 'Could not generate download link');
  return data.signedUrl;
}

/** Remove the record first, then the object: a refused record delete throws before the object is touched. */
export async function removeRecordThenObject(bucket: string, path: string, removeRecord: () => Promise<void>): Promise<void> {
  await removeRecord();
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw toStorageAppError(error);
}
