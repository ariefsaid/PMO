import { ALLOWED_FILE_TYPES } from '@/src/lib/fileConstants';
import { MAX_FILE_BYTES, type PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

/** The files of the request form before and after they are on the server. A file can serve more than one document. */

type SavedFile = PaymentRequestDetail['files'][number];
type RequestDocument = PaymentRequestDetail['documents'][number];

/** The place of a file that serves no required document. */
export const OTHER_FILES = 'other';

/** One file of the form. `documents` holds the keys of the document rows that use it, or `OTHER_FILES`. */
export interface FormFile {
  key: string; name: string; documents: string[];
  state: 'ready' | 'uploading' | 'failed';
  /** A file that the person chose here. It goes to the server with the save. */
  local?: File;
  saved?: SavedFile;
  /** The id that the server gave a file chosen here, when a later part of the same save failed. */
  uploadedId?: string;
  /** The saved file that this one replaces. */
  replaces?: string;
}

/** A row of a request names the required document it came from. A document that an Admin removed later has its own id. */
export const documentKey = (d: Pick<RequestDocument, 'id' | 'required_document_id'>): string => d.required_document_id ?? d.id;

export function fileProblem(file: Pick<File, 'name' | 'size'>): 'size' | 'type' | null {
  if (file.size > MAX_FILE_BYTES) return 'size';
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  return ALLOWED_FILE_TYPES.includes(extension) ? null : 'type';
}

/** The files that a person took from a document. The request keeps them, and the form does not show them again. */
export const unlinkedFileIds = (events: PaymentRequestDetail['events']): ReadonlySet<string> => new Set(events.flatMap(({ kind, data }) => {
  const id = kind === 'file_unlinked' && data && typeof data === 'object' && !Array.isArray(data) ? data.file_id : null;
  return typeof id === 'string' ? [id] : [];
}));

/** The files of a saved request, each with the rows that use it now. An earlier version has no row: it opens from the version that replaced it (`versionsFrom`). */
export function filesOfRequest({ documents, files, events }: Pick<PaymentRequestDetail, 'documents' | 'files' | 'events'>): FormFile[] {
  const gone = new Set([...unlinkedFileIds(events), ...files.flatMap((f) => f.replaces_file_id ?? [])]);
  return files.flatMap((saved) => {
    const used = documents.filter((d) => d.file_ids.includes(saved.id)).map(documentKey);
    if (used.length === 0 && gone.has(saved.id)) return [];
    return [{ key: saved.id, name: saved.name, saved, state: 'ready' as const, documents: used.length > 0 ? used : [OTHER_FILES] }];
  });
}

export const addFiles = (files: readonly FormFile[], document: string, chosen: readonly File[], newKey: () => string): FormFile[] =>
  [...files, ...chosen.map((local) => ({ key: newKey(), name: local.name, local, documents: [document], state: 'ready' as const }))];

/** The new version takes the place of the old one in one document. Every other document that uses the old file keeps it. */
export const replaceFile = (files: readonly FormFile[], document: string, key: string, local: File, newKey: () => string): FormFile[] =>
  files.flatMap((f) => {
    if (f.key !== key) return [f];
    const next: FormFile = { key: newKey(), name: local.name, local, documents: [document], state: 'ready', replaces: f.saved?.id ?? f.uploadedId ?? f.replaces };
    const rest = f.documents.filter((d) => d !== document);
    return rest.length > 0 ? [{ ...f, documents: rest }, next] : [next];
  });

export const linkFile = (files: readonly FormFile[], key: string, document: string): FormFile[] =>
  files.map((f) => (f.key === key && !f.documents.includes(document) ? { ...f, documents: [...f.documents, document] } : f));

/** A file that no row uses any more leaves the form. */
export const removeFile = (files: readonly FormFile[], key: string, document: string): FormFile[] =>
  files.map((f) => (f.key === key ? { ...f, documents: f.documents.filter((d) => d !== document) } : f)).filter((f) => f.documents.length > 0);

/** The chain of files that each replaced the one before, from the file with this id back to the first one. */
export function versionsFrom(id: string | null | undefined, all: readonly SavedFile[]): SavedFile[] {
  const chain: SavedFile[] = [];
  for (let at = all.find((f) => f.id === id); at && !chain.includes(at);) {
    chain.push(at);
    const before = at.replaces_file_id;
    at = all.find((f) => f.id === before);
  }
  return chain;
}

/** The number of a file in its chain. The first file is 1. */
export const versionOf = (file: SavedFile, all: readonly SavedFile[]): number => versionsFrom(file.id, all).length;

export interface FileWork {
  uploads: { file: FormFile; documentIds: string[] }[];
  /** A saved file that now serves another document. */
  links: { saved: SavedFile; documentIds: string[] }[];
  /** A saved file that a row does not use any more. A row with a new version of it needs no entry: the server unlinks the old one there. */
  unlinks: { documentId: string; fileId: string }[];
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** What the server must do so that it holds the files of the form. `before` is what it holds now, `documents` the rows that the save answered. */
export function fileWork(files: readonly FormFile[], before: readonly FormFile[], documents: readonly Pick<RequestDocument, 'id' | 'required_document_id'>[]): FileWork {
  const idOf = new Map(documents.map((d) => [documentKey(d), d.id]));
  const idsOf = (keys: readonly string[]) => keys.flatMap((k) => idOf.get(k) ?? []);
  const work: FileWork = { uploads: [], links: [], unlinks: [] };
  for (const file of files) {
    const had = before.find((b) => b.key === file.key)?.documents ?? [];
    if (!file.saved) {
      if (file.uploadedId && same(had, file.documents)) continue;
      const documentIds = idsOf(file.documents);
      if (documentIds.length > 0 || file.documents.includes(OTHER_FILES)) work.uploads.push({ file: file.uploadedId ? { ...file, replaces: file.uploadedId } : file, documentIds });
      continue;
    }
    const documentIds = idsOf(file.documents.filter((d) => !had.includes(d)));
    if (documentIds.length > 0) work.links.push({ saved: file.saved, documentIds });
  }
  for (const old of before) {
    const fileId = old.saved?.id ?? old.uploadedId;
    if (!fileId) continue;
    const now = files.filter((f) => f.key === old.key || f.replaces === fileId).flatMap((f) => f.documents);
    for (const documentId of idsOf(old.documents.filter((d) => !now.includes(d)))) work.unlinks.push({ documentId, fileId });
  }
  return work;
}
