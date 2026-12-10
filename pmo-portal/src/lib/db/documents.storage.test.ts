import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as attachments from '@/src/lib/attachments';

type QueryResult<TData> = { data: TData; error: { message: string; code?: string } | null };
type StorageResult<TData> = { data: TData; error: { message: string; name?: string } | null };

interface StorageBuilder {
  createSignedUploadUrl: (path: string) => Promise<StorageResult<{ signedUrl: string; path: string; token: string } | null>>;
  remove: (paths: string[]) => Promise<StorageResult<null>>;
  createSignedUrl: (path: string, expiresIn: number) => Promise<StorageResult<{ signedUrl: string } | null>>;
}

interface TableBuilder {
  select: (columns: string) => TableBuilder;
  eq: (column: string, value: string) => TableBuilder;
  update: (values: { file_path: string; source?: 'upload' }) => TableBuilder;
  delete: () => TableBuilder;
  maybeSingle: () => Promise<QueryResult<typeof mockDocRow | null>>;
  then: <TResult1 = QueryResult<null>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<null>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) => Promise<TResult1 | TResult2>;
}

const h = vi.hoisted(() => {
  const storageResult: { value: StorageResult<{ signedUrl: string; path: string; token: string } | { signedUrl: string } | null> } = {
    value: { data: null, error: null },
  };
  const storageCalls = {
    from: [] as string[],
    createSignedUploadUrl: [] as [string][],
    remove: [] as [string[]][],
    createSignedUrl: [] as [string, number][],
  };

  const storageBuilder: StorageBuilder = {
    createSignedUploadUrl: vi.fn((path: string) => {
      storageCalls.createSignedUploadUrl.push([path]);
      return Promise.resolve(storageResult.value as StorageResult<{ signedUrl: string; path: string; token: string } | null>);
    }),
    remove: vi.fn((paths: string[]) => {
      storageCalls.remove.push([paths]);
      return Promise.resolve({ data: null, error: storageResult.value.error });
    }),
    createSignedUrl: vi.fn((path: string, expiresIn: number) => {
      storageCalls.createSignedUrl.push([path, expiresIn]);
      return Promise.resolve(storageResult.value as StorageResult<{ signedUrl: string } | null>);
    }),
  };

  const storageFrom = vi.fn((bucket: string) => {
    storageCalls.from.push(bucket);
    return storageBuilder;
  });

  // #534: a write chain now ends `.select('id')`, so `data` may also resolve as a `{ id }[]` —
  // empty to simulate a using-denied 0-row no-op, or the doc row itself (widened via
  // Object.assign in the deleteProjectDocument cleanup test) to double as both the internal
  // getProjectDocument() read and the delete's own row-landed check.
  const result: {
    value:
      | QueryResult<typeof mockDocRow | null>
      | QueryResult<null>
      | QueryResult<{ id: string }[]>
      | QueryResult<(typeof mockDocRow & { id: string })[]>;
  } = {
    value: { data: null, error: null },
  };
  const calls = {
    from: [] as string[],
    select: [] as string[],
    eq: [] as [string, string][],
    update: [] as [{ file_path: string; source?: 'upload' }][],
    delete: 0,
    maybeSingle: 0,
  };

  const builder: TableBuilder = {
    select: vi.fn((columns: string) => {
      calls.select.push(columns);
      return builder;
    }),
    eq: vi.fn((column: string, value: string) => {
      calls.eq.push([column, value]);
      return builder;
    }),
    update: vi.fn((values: { file_path: string; source?: 'upload' }) => {
      calls.update.push([values]);
      return builder;
    }),
    delete: vi.fn(() => {
      calls.delete += 1;
      return builder;
    }),
    maybeSingle: vi.fn(() => {
      calls.maybeSingle += 1;
      return Promise.resolve(result.value as QueryResult<typeof mockDocRow | null>);
    }),
    then: (onfulfilled, onrejected) => Promise.resolve(result.value as QueryResult<null>).then(onfulfilled, onrejected),
  };

  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });

  return { from, calls, result, storageFrom, storageCalls, storageResult };
});

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: h.from, storage: { from: h.storageFrom } },
}));

import {
  prepareUpload,
  confirmUpload,
  cleanupStorageObject,
  getSignedDownloadUrl,
  deleteProjectDocument,
} from './documents';
import { AppError } from '@/src/lib/appError';

it('signs document downloads through the shared attachment policy', async () => {
  const sign = vi.spyOn(attachments, 'signAttachmentUrl');
  h.storageResult.value = { data: { signedUrl: 'https://example.com/signed' }, error: null };
  await expect(getSignedDownloadUrl('org/file.pdf', { expiresIn: 300, download: true })).resolves.toBe('https://example.com/signed');
  expect(sign).toHaveBeenCalledOnce();
  sign.mockRestore();
});

type MockDocRow = {
  id: string;
  org_id: string;
  project_id: string;
  file_path: string | null;
  status: string;
  code: string;
  category: string;
  title: string;
  revision: string;
  author_id: string;
  doc_date: string | null;
  parent_document_id: string | null;
  created_at: string;
  source?: 'upload' | 'onedrive' | null;
};

const mockDocRow: MockDocRow = {
  id: 'doc-1',
  org_id: 'org-1',
  project_id: 'proj-1',
  file_path: null,
  status: 'Draft',
  code: 'DWG-001',
  category: 'Drawing',
  title: 'Foundation GA',
  revision: 'A',
  author_id: 'user-1',
  doc_date: null,
  parent_document_id: null,
  created_at: '2026-01-01T00:00:00Z',
  source: null,
};

describe('documents DAL — storage operations', () => {
  beforeEach(() => {
    h.from.mockClear();
    h.storageFrom.mockClear();
    h.calls.from.length = 0;
    h.calls.select.length = 0;
    h.calls.eq.length = 0;
    h.calls.update.length = 0;
    h.calls.delete = 0;
    h.calls.maybeSingle = 0;
    h.storageCalls.from.length = 0;
    h.storageCalls.createSignedUploadUrl.length = 0;
    h.storageCalls.remove.length = 0;
    h.storageCalls.createSignedUrl.length = 0;
    h.result.value = { data: null, error: null };
    h.storageResult.value = { data: null, error: null };
  });

  it('AC-DOC-020 (DAL): prepareUpload fetches row + creates signed upload URL', async () => {
    h.result.value = { data: mockDocRow, error: null };
    h.storageResult.value = {
      data: { signedUrl: 'https://storage.example.com/upload?token=abc', path: 'org-1/proj-1/doc-1/file.pdf', token: 'abc' },
      error: null,
    };

    const result = await prepareUpload('doc-1', 'File.PDF');

    expect(h.calls.from).toContain('project_documents');
    expect(h.calls.eq).toContainEqual(['id', 'doc-1']);
    expect(h.storageCalls.from).toContain('project-documents');
    expect(h.storageCalls.createSignedUploadUrl).toContainEqual(['org-1/proj-1/doc-1/file.pdf']);
    expect(result.signedUrl).toBe('https://storage.example.com/upload?token=abc');
    expect(result.path).toBe('org-1/proj-1/doc-1/file.pdf');
    expect(result.oldPath).toBeNull();
  });

  it('FR-DOC-033 (DAL): prepareUpload rejects explicitly denied extensions before the allowlist', async () => {
    await expect(prepareUpload('doc-1', 'archive.zip')).rejects.toThrow('File type not allowed (.zip)');
    expect(h.calls.from).toEqual([]);
    expect(h.storageCalls.createSignedUploadUrl).toEqual([]);
  });

  it('AC-DOC-020 (DAL): prepareUpload throws if document not Draft', async () => {
    h.result.value = { data: { ...mockDocRow, status: 'Issued' }, error: null };

    await expect(prepareUpload('doc-1', 'file.pdf')).rejects.toThrow('not Draft');
  });

  it('AC-DOC-020 (DAL): prepareUpload returns oldPath for replace flow', async () => {
    h.result.value = { data: { ...mockDocRow, file_path: 'org-1/proj-1/doc-1/old.pdf' }, error: null };
    h.storageResult.value = {
      data: { signedUrl: 'https://storage.example.com/upload?token=abc2', path: 'org-1/proj-1/doc-1/new.pdf', token: 'abc2' },
      error: null,
    };

    const result = await prepareUpload('doc-1', 'new.pdf');
    expect(result.oldPath).toBe('org-1/proj-1/doc-1/old.pdf');
    expect(result.path).toBe('org-1/proj-1/doc-1/new.pdf');
  });

  it('AC-DOC-021 I4 (DAL): confirmUpload sets the new path and cleanupStorageObject deletes the old object after a successful replace', async () => {
    h.result.value = { data: [{ id: 'doc-1' }], error: null };

    await confirmUpload('doc-1', 'org-1/proj-1/doc-1/new.pdf');
    await cleanupStorageObject('org-1/proj-1/doc-1/old.pdf');
    expect(h.calls.from).toContain('project_documents');
    expect(h.calls.update).toContainEqual([{ file_path: 'org-1/proj-1/doc-1/new.pdf', source: 'upload' }]);
    expect(h.calls.eq).toContainEqual(['id', 'doc-1']);
    expect(h.storageCalls.remove).toContainEqual([['org-1/proj-1/doc-1/old.pdf']]);
  });

  it('AC-DOC-021 (DAL): confirmUpload updates file_path on the row', async () => {
    h.result.value = { data: [{ id: 'doc-1' }], error: null };

    await confirmUpload('doc-1', 'org-1/proj-1/doc-1/file.pdf');
    expect(h.calls.from).toContain('project_documents');
    expect(h.calls.eq).toContainEqual(['id', 'doc-1']);
  });

  it('AC-M365DOC-002 refuses to sign an upload URL for a Microsoft-linked row', async () => {
    h.result.value = { data: { ...mockDocRow, source: 'onedrive' }, error: null };
    await expect(prepareUpload('doc-1', 'file.pdf')).rejects.toMatchObject({
      code: '23514', details: 'm365-source-collision',
    });
    expect(h.storageCalls.createSignedUploadUrl).toEqual([]);
    expect(h.storageCalls.from).toEqual([]);
  });

  it('AC-M365DOC-002 confirms uploaded source atomically with the file path', async () => {
    h.result.value = { data: [{ id: 'doc-1' }], error: null };
    await confirmUpload('doc-1', 'org-1/proj-1/doc-1/file.pdf');
    expect(h.calls.update).toEqual([[{ file_path: 'org-1/proj-1/doc-1/file.pdf', source: 'upload' }]]);
  });

  it('#534: a using-denied confirmUpload (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(confirmUpload('doc-1', 'org-1/proj-1/doc-1/file.pdf')).rejects.toBeInstanceOf(AppError);
    await expect(confirmUpload('doc-1', 'org-1/proj-1/doc-1/file.pdf')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });

  it('AC-DOC-021 (DAL): cleanupStorageObject removes the old object', async () => {
    h.storageResult.value = { data: null, error: null };

    await cleanupStorageObject('org-1/proj-1/doc-1/old.pdf');
    expect(h.storageCalls.from).toContain('project-documents');
    expect(h.storageCalls.remove).toContainEqual([['org-1/proj-1/doc-1/old.pdf']]);
  });

  it('I6 (DAL): deleteProjectDocument deletes the row first, then best-effort cleans up the storage object', async () => {
    // This mock resolves ONE shared `result.value` for both the internal getProjectDocument()
    // read (.maybeSingle(), wants a single doc-shaped object) and the delete's own
    // `.select('id')` (#534: wants a non-empty array, proving a row actually matched). An array
    // carrying the doc's own fields satisfies both call sites at once.
    h.result.value = {
      data: Object.assign([{ id: 'doc-1' }], { ...mockDocRow, file_path: 'org-1/proj-1/doc-1/old.pdf' }),
      error: null,
    };
    await deleteProjectDocument('doc-1');
    expect(h.calls.from).toEqual(['project_documents', 'project_documents']);
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 'doc-1']);
    expect(h.storageCalls.remove).toContainEqual([['org-1/proj-1/doc-1/old.pdf']]);
  });

  it('AC-M365DOC-042 deletes a linked PMO row without deleting the Microsoft item or calling Graph', async () => {
    h.result.value = {
      data: Object.assign([{ id: 'doc-1' }], { ...mockDocRow, file_path: null }),
      error: null,
    };
    await deleteProjectDocument('doc-1');
    expect(h.calls.delete).toBe(1);
    expect(h.storageCalls.remove).toEqual([]);
    expect(h.storageCalls.from).toEqual([]);
  });

  it('AC-DOC-011 (DAL): getSignedDownloadUrl uses SIGNED_URL_EXPIRY_SECONDS', async () => {
    h.storageResult.value = {
      data: { signedUrl: 'https://example.com/signed' },
      error: null,
    };

    const result = await getSignedDownloadUrl('org-1/proj-1/doc-1/file.pdf');
    expect(h.storageCalls.from).toContain('project-documents');
    expect(h.storageCalls.createSignedUrl).toContainEqual(['org-1/proj-1/doc-1/file.pdf', 3600]);
    expect(result).toBe('https://example.com/signed');
  });

  it('document-preview AC-005 (DAL): a shorter expiry is honoured for the public Office viewer', async () => {
    h.storageResult.value = { data: { signedUrl: 'https://example.com/signed' }, error: null };
    await getSignedDownloadUrl('org-1/proj-1/doc-1/file.docx', { expiresIn: 300 });
    expect(h.storageCalls.createSignedUrl).toContainEqual(['org-1/proj-1/doc-1/file.docx', 300]);
  });
});
