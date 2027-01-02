import { describe, expect, it } from 'vitest';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { MAX_FILE_BYTES } from '@/src/lib/paymentRequests/contract';
import { addFiles, fileProblem, filesOfRequest, fileWork, linkFile, removeFile, replaceFile, OTHER_FILES, versionOf, versionsFrom } from './documentFiles';

const file = (name: string) => new File(['x'], name);
const saved = (id: string, replaces: string | null = null): PaymentRequestDetail['files'][number] => ({
  id, name: `${id}.pdf`, path: `org/req/${id}`, mime: 'application/pdf', size: 1, org_id: 'o', request_id: 'r', uploaded_at: '2026-11-01T00:00:00Z', uploaded_by: 'u', uploaded_by_name: 'U', replaces_file_id: replaces,
});
const doc = (id: string, required: string, file_ids: string[] = []): PaymentRequestDetail['documents'][number] => ({
  id, required_document_id: required, name: id, note: '', tax_document: false, sort: 1, org_id: 'o', request_id: 'r', file_ids,
});
const documents = [doc('row1', 'd1', ['f1']), doc('row2', 'd2')];
const key = () => 'new';

describe('the files of the request form', () => {
  it('REQ-07 refuses a file that is too large or of another type', () => {
    expect(fileProblem({ name: 'a.PDF', size: 1 })).toBeNull();
    expect(fileProblem({ name: 'a.pdf', size: MAX_FILE_BYTES + 1 })).toBe('size');
    expect(fileProblem({ name: 'a.exe', size: 1 })).toBe('type');
  });

  it('REQ-07 uploads a new file once for every document that it serves', () => {
    const files = linkFile(addFiles([], 'd1', [file('a.pdf')], key), 'new', 'd2');
    expect(fileWork(files, [], documents)).toMatchObject({ uploads: [{ documentIds: ['row1', 'row2'] }], links: [], unlinks: [] });
  });

  it('REQ-07 links a saved file to another document without a second upload', () => {
    const before = filesOfRequest({ documents, files: [saved('f1')], events: [] });
    expect(fileWork(linkFile(before, 'f1', 'd2'), before, documents)).toMatchObject({ uploads: [], links: [{ saved: { id: 'f1' }, documentIds: ['row2'] }], unlinks: [] });
    expect(fileWork(before, before, documents)).toEqual({ uploads: [], links: [], unlinks: [] });
  });

  it('REQ-07 removes a file from one document, and REQ-17 a replaced file names the version before it', () => {
    const before = filesOfRequest({ documents, files: [saved('f1')], events: [] });
    expect(fileWork(removeFile(before, 'f1', 'd1'), before, documents).unlinks).toEqual([{ documentId: 'row1', fileId: 'f1' }]);
    const work = fileWork(replaceFile(before, 'd1', 'f1', file('b.pdf'), key), before, documents);
    expect(work).toMatchObject({ uploads: [{ file: { replaces: 'f1' }, documentIds: ['row1'] }], unlinks: [] });
  });

  it('REQ-07 a new version in one document leaves the file of the other document', () => {
    const shared = [doc('row1', 'd1', ['f1']), doc('row2', 'd2', ['f1'])];
    const before = filesOfRequest({ documents: shared, files: [saved('f1')], events: [] });
    const files = replaceFile(before, 'd2', 'f1', file('b.pdf'), key);
    expect(files.map((f) => [f.name, f.documents])).toEqual([['f1.pdf', ['d1']], ['b.pdf', ['d2']]]);
    expect(fileWork(files, before, shared)).toMatchObject({ uploads: [{ file: { replaces: 'f1' }, documentIds: ['row2'] }], links: [], unlinks: [] });
    // The file is then taken from the first document as well, in the same save.
    expect(fileWork(removeFile(files, 'f1', 'd1'), before, shared).unlinks).toEqual([{ documentId: 'row1', fileId: 'f1' }]);
  });

  it('REQ-07 a file that serves no required document goes along, and a file that was taken away stays away', () => {
    expect(fileWork(addFiles([], OTHER_FILES, [file('a.pdf')], key), [], documents).uploads).toMatchObject([{ documentIds: [] }]);
    const event = { id: 'e', org_id: 'o', request_id: 'r', kind: 'file_unlinked' as const, actor_id: 'u', actor_name: 'U', at: '2026-11-01T00:00:00Z', comment: null, data: { file_id: 'f3' } };
    expect(filesOfRequest({ documents, files: [saved('f0'), saved('f1', 'f0'), saved('f2'), saved('f3')], events: [event] }).map((f) => [f.key, f.documents])).toEqual([['f1', ['d1']], ['f2', [OTHER_FILES]]]);
  });

  it('a second try sends only what did not arrive', () => {
    const files = addFiles([], 'd1', [file('a.pdf')], key).map((f) => ({ ...f, uploadedId: 'up' }));
    expect(fileWork(files, files, documents)).toEqual({ uploads: [], links: [], unlinks: [] });
    expect(fileWork(linkFile(files, 'new', 'd2'), files, documents)).toMatchObject({ uploads: [{ file: { replaces: 'up' }, documentIds: ['row1', 'row2'] }], unlinks: [] });
  });

  it('REQ-17 counts the versions of a file', () => {
    const all = [saved('f1'), saved('f2', 'f1'), saved('f3', 'f2')];
    expect(all.map((f) => versionOf(f, all))).toEqual([1, 2, 3]);
  });

  it('REQ-21 finds every stored version of a file, and ends on a chain that is not whole', () => {
    const all = [saved('f1'), saved('f2', 'f1'), saved('f3', 'f2')];
    expect(versionsFrom('f3', all).map((f) => f.id)).toEqual(['f3', 'f2', 'f1']);
    expect(versionsFrom(undefined, all)).toEqual([]);
    expect(versionsFrom('f1', [saved('f1', 'gone')]).map((f) => f.id)).toEqual(['f1']);
    expect(versionsFrom('f1', [saved('f1', 'f2'), saved('f2', 'f1')]).map((f) => f.id)).toEqual(['f1', 'f2']);
  });
});
