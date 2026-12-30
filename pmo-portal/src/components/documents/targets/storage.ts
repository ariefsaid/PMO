import { AppError } from '@/src/lib/appError';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { OFFICE_PREVIEW_URL_SECONDS, TEXT_PREVIEW_MAX_BYTES } from '@/src/lib/fileConstants';
import { officeViewerUrl, selectRenderer } from '../renderers';
import { PreviewFailure, type DocumentViewTarget, type PreviewResult } from '../types';

export type SignedUrlAccessor = (path: string, opts?: { download?: boolean; expiresIn?: number }) => Promise<string>;

export interface StorageTargetInput {
  key: string;
  name: string;
  /** The private Storage key; absent means the record has no file attached. */
  filePath: string | null;
  /** The parent-authorized accessor of the surface (document / procurement-file repository, receipt reader). */
  getSignedUrl: SignedUrlAccessor;
  sourceLabel?: string;
  /** Replaces the default signed-URL download (receipts bring their own parent-authorized accessor). */
  download?: () => void | Promise<void>;
}

/** A classified, user-readable download refusal (FR-010): the viewer states the reason. */
async function downloadFile(filePath: string, getSignedUrl: SignedUrlAccessor): Promise<void> {
  let url: string;
  try {
    url = await getSignedUrl(filePath, { download: true });
  } catch (err) {
    const { headline, detail } = classifyMutationError(err);
    throw new AppError(detail ?? headline);
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = filePath.split('/').pop() || 'file';
  a.click();
}

/** A file's text by its byte-order mark, else UTF-8, else Windows-1252 (what Excel writes for a plain CSV). */
function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Reads the file as text for the viewer, and stops at the preview limit whatever size the server announces. */
async function readText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal, credentials: 'omit' });
  if (!response.ok) throw new PreviewFailure('unavailable');
  const reader = response.body?.getReader();
  // No body means nothing was read. An empty preview would say that the file is empty.
  if (!reader) throw new PreviewFailure('unavailable');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > TEXT_PREVIEW_MAX_BYTES) {
      void reader.cancel().catch(() => {});
      throw new PreviewFailure('too_large');
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return decodeText(bytes);
}

/**
 * One adapter for every private-Storage document: project files, purchase attachments and receipts. The
 * signed URL is acquired on open and on every Retry (never cached or prefetched, NFR-002/004); Office files
 * go to Microsoft's public viewer with that fresh URL (FR-009), text and CSV are read here as text, and anything else is a Download-only viewer.
 */
export function storageTarget(input: StorageTargetInput): DocumentViewTarget {
  const { key, name, filePath, getSignedUrl } = input;
  const download = input.download
    ? async () => { await input.download!(); }
    : filePath ? () => downloadFile(filePath, getSignedUrl) : undefined;
  return {
    key,
    name,
    sourceLabel: input.sourceLabel ?? 'PMO',
    download,
    async load(signal): Promise<PreviewResult> {
      if (!filePath) throw new PreviewFailure('no_file');
      // The display name decides the renderer; the storage key is the fallback when the title has no extension.
      const renderer = selectRenderer({ name: /\.[a-z0-9]+$/iu.test(name) ? name : filePath, source: 'private' });
      if (renderer === 'unsupported' || renderer === 'microsoft') return { mode: 'unsupported' };
      let url: string;
      try {
        // The public Office viewer fetches the file once on open, so its link is short-lived.
        url = renderer === 'office-online'
          ? await getSignedUrl(filePath, { expiresIn: OFFICE_PREVIEW_URL_SECONDS })
          : await getSignedUrl(filePath);
        if (renderer === 'native-text') return { mode: 'text', text: await readText(url, signal) };
      } catch (err) {
        throw err instanceof PreviewFailure ? err : new PreviewFailure('unavailable');
      }
      if (renderer === 'native-pdf') return { mode: 'pdf', url };
      if (renderer === 'native-image') return { mode: 'image', url };
      return { mode: 'embed', provider: 'office-online', url: officeViewerUrl(url) };
    },
  };
}
