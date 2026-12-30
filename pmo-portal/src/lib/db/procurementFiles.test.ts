import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setHidePricesActive } from '@/src/lib/priceReadPath';
import * as attachments from '@/src/lib/attachments';

// Chainable supabase query-builder + storage mock — same harness shape as documents.test.ts.
const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const calls = {
    from: [] as unknown[],
    select: [] as unknown[],
    eq: [] as unknown[],
    in: [] as unknown[],
    is: [] as unknown[],
    order: [] as unknown[],
    insert: [] as unknown[],
    update: [] as unknown[],
    maybeSingle: 0,
    single: 0,
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...args: unknown[]) => {
    if (name === 'maybeSingle' || name === 'single') {
      (calls[name] as number)++;
    } else {
      (calls[name] as unknown[]).push(args.length === 1 ? args[0] : args);
    }
    return builder;
  };
  builder.select = chain('select');
  builder.eq = chain('eq');
  builder.in = chain('in');
  builder.is = chain('is');
  builder.order = chain('order');
  builder.insert = chain('insert');
  builder.update = chain('update');
  builder.maybeSingle = chain('maybeSingle');
  builder.single = chain('single');
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });

  // Storage mock — records the bucket + the createSignedUploadUrl path.
  const storageResult: { value: { data: { signedUrl: string; path: string } | null; error: unknown } } = {
    value: { data: { signedUrl: 'https://signed/url', path: 'PATH' }, error: null as unknown },
  };
  const storageCalls = {
    bucket: [] as unknown[],
    createSignedUploadUrl: [] as unknown[],
    createSignedUrl: [] as unknown[],
    remove: [] as unknown[],
  };
  const dlResult: { value: { data: { signedUrl: string } | null; error: unknown } } = {
    value: { data: { signedUrl: 'https://dl/url' }, error: null as unknown },
  };
  const storageBuilder = {
    createSignedUploadUrl: vi.fn((path: string) => {
      storageCalls.createSignedUploadUrl.push(path);
      return Promise.resolve(storageResult.value);
    }),
    createSignedUrl: vi.fn((...args: unknown[]) => {
      storageCalls.createSignedUrl.push(args);
      return Promise.resolve(dlResult.value);
    }),
    remove: vi.fn((paths: unknown) => {
      storageCalls.remove.push(paths);
      return Promise.resolve({ data: [], error: null });
    }),
  };
  const storage = {
    from: vi.fn((bucket: string) => {
      storageCalls.bucket.push(bucket);
      return storageBuilder;
    }),
  };
  return { from, calls, result, storage, storageCalls, storageResult, dlResult };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, storage: h.storage } }));

import {
  listProcurementFiles,
  listProcurementFilesForParents,
  prepareUpload,
  confirmUpload,
  archiveProcurementFile,
  buildProcurementFilePath,
  getSignedDownloadUrl,
  cleanupStorageObject,
} from './procurementFiles';
import type { ProcPhase } from './procurementFiles';
import { AppError } from '@/src/lib/appError';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

beforeEach(() => {
  h.from.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0;
    else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: null, error: null };
  h.storage.from.mockClear();
  h.storageCalls.bucket.length = 0;
  h.storageCalls.createSignedUploadUrl.length = 0;
  h.storageCalls.createSignedUrl.length = 0;
  h.storageCalls.remove.length = 0;
  h.storageResult.value = {
    data: { signedUrl: 'https://signed/url', path: 'PATH' },
    error: null,
  };
  h.dlResult.value = { data: { signedUrl: 'https://dl/url' }, error: null };
});
afterEach(() => setHidePricesActive(false));

it('signs procurement downloads through the shared attachment policy', async () => {
  const sign = vi.spyOn(attachments, 'signAttachmentUrl');
  await expect(getSignedDownloadUrl('org/file.pdf', { expiresIn: 300, download: true })).resolves.toBe('https://dl/url');
  expect(sign).toHaveBeenCalledOnce();
  sign.mockRestore();
});

describe('AC-PERF-2106-2 listProcurementFilesForParents', () => {
  it('AC-PERF-2106-2: one in(parent) read per phase present, rows grouped per record, empty record kept', async () => {
    h.result.value = {
      data: [{ id: 'f1', org_id: 'o1', quotation_id: 'q1', file_path: 'p', created_at: 't' }],
      error: null,
    };
    const out = await listProcurementFilesForParents([
      { phase: 'quotation', parentId: 'q1' },
      { phase: 'quotation', parentId: 'q2' },
      { phase: 'receipt', parentId: 'r1' },
    ]);
    expect(h.calls.from.slice().sort()).toEqual(['procurement_quotation_files', 'procurement_receipt_files']);
    expect(h.calls.in).toContainEqual(['quotation_id', ['q1', 'q2']]);
    expect(h.calls.in).toContainEqual(['receipt_id', ['r1']]);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(out['quotation:q1']?.map((r) => r.id)).toEqual(['f1']);
    expect(out['quotation:q2']).toEqual([]);
    expect(out['receipt:r1']).toEqual([]);
  });
});

describe('AC-PF-008 listProcurementFiles', () => {
  it('AC-PF-008: selects procurement_quotation_files, filters archived_at is null, orders created_at desc', async () => {
    h.result.value = {
      data: [{ id: 'f1', org_id: 'o1', quotation_id: 'q1', file_path: 'p', created_at: 't' }],
      error: null,
    };
    const rows = await listProcurementFiles('quotation', 'q1');
    expect(h.calls.from).toEqual(['procurement_quotation_files']);
    // parent column eq + archived_at is null + order created_at desc
    expect(h.calls.eq).toContainEqual(['quotation_id', 'q1']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(h.calls.order).toContainEqual(['created_at', { ascending: false }]);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('f1');
    // The parent FK (quotation_id) is normalized to parent_id.
    expect(rows[0].parent_id).toBe('q1');
  });

  it('AC-PF-008: receipt phase targets procurement_receipt_files with receipt_id', async () => {
    h.result.value = { data: [], error: null };
    await listProcurementFiles('receipt', 'r1');
    expect(h.calls.from).toEqual(['procurement_receipt_files']);
    expect(h.calls.eq).toContainEqual(['receipt_id', 'r1']);
  });
});

describe('AC-PF-009 prepareUpload (server-fetches org_id — ADR-0017 seam fix)', () => {
  it('AC-PF-009: fetches org_id from procurements table and uses it in the storage path (never from caller)', async () => {
    // Simulate the procurements row returning org_id = 'server-org' (server-side fetch)
    h.result.value = { data: { org_id: 'server-org' }, error: null };
    const res = await prepareUpload('quotation', 'proc1', 'My Quote.pdf');
    expect(res.signedUrl).toBe('https://signed/url');
    expect(h.storageCalls.bucket).toContain('procurement-files');
    // Verify the path uses the SERVER-fetched org_id, not a caller-supplied value
    const path = h.storageCalls.createSignedUploadUrl[0] as string;
    expect(path.split('/')).toHaveLength(5);
    expect(path.startsWith('server-org/proc1/quotation/')).toBe(true);
    expect(path.endsWith('/my-quote.pdf')).toBe(true);
    expect(typeof res.fileId).toBe('string');
    // Verify the DAL queried procurements table for org_id
    expect(h.calls.from).toContain('procurements');
    expect(h.calls.eq).toContainEqual(['id', 'proc1']);
  });

  it('AC-PF-009: reads the request owner through the masked procurement view when price hiding is active', async () => {
    setHidePricesActive(true);
    h.result.value = { data: { org_id: 'server-org' }, error: null };

    await prepareUpload('purchase_request', 'proc1', 'request.pdf');

    expect(h.calls.from).toEqual(['procurements_masked']);
    expect(h.calls.select).toContain('org_id');
  });

  it('AC-PF-009: throws AppError when procurement row is not found (no client-supplied org fallback)', async () => {
    h.result.value = { data: null, error: null };
    await expect(prepareUpload('quotation', 'proc-missing', 'q.pdf')).rejects.toMatchObject({
      message: expect.stringMatching(/procurement not found/i),
    });
    // Storage must NOT be touched on a missing procurement
    expect(h.storageCalls.createSignedUploadUrl).toHaveLength(0);
  });

  it('AC-PF-009: rejects a denied extension before touching the DB or storage', async () => {
    await expect(prepareUpload('quotation', 'proc1', 'evil.exe')).rejects.toThrow();
    // Extension validation fires first — no DB query, no storage call
    expect(h.calls.from).toHaveLength(0);
    expect(h.storageCalls.createSignedUploadUrl).toHaveLength(0);
  });

  it.each([401, '403'])('AC-PF-009: storage authorization status %s maps to 42501', async (status) => {
    h.result.value = { data: { org_id: 'org-x' }, error: null };
    const original = { message: 'no access', name: 'StorageError', status };
    h.storageResult.value = { data: null, error: original };
    await expect(prepareUpload('receipt', 'proc1', 'gr.pdf')).rejects.toMatchObject({
      message: 'The file service could not complete the request.', code: '42501', cause: original,
    });
  });

  it('AC-PF-009: reports a storage failure without a verified status safely', async () => {
    h.result.value = { data: { org_id: 'org-x' }, error: null };
    const original = { message: 'internal storage detail', name: 'StorageError' };
    h.storageResult.value = { data: null, error: original };
    const error = await prepareUpload('receipt', 'proc1', 'gr.pdf').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ message: 'The file service could not complete the request.', code: undefined, cause: original });
    const classified = classifyMutationError(error, undefined, { suppressCapture: true });
    expect(classified.headline).toBe('Update failed');
    expect(classified.detail).not.toContain(original.message);
  });
});

describe('AC-PF-010 archiveProcurementFile', () => {
  it('AC-PF-010: updates archived_at on procurement_invoice_files for the given id', async () => {
    h.result.value = { data: [{ id: 'inv-file-1' }], error: null };
    await archiveProcurementFile('invoice', 'inv-file-1');
    expect(h.calls.from).toEqual(['procurement_invoice_files']);
    const patch = h.calls.update[0] as { archived_at?: string };
    expect(patch.archived_at).toBeTruthy();
    expect(h.calls.eq).toContainEqual(['id', 'inv-file-1']);
  });
});

describe('AC-PF-011 buildProcurementFilePath', () => {
  it('AC-PF-011: returns {org}/{proc}/{phase}/{fileId}/{sanitized-name}', () => {
    const path = buildProcurementFilePath('org1', 'proc1', 'receipt', 'file9', 'GR Scan.PDF');
    expect(path).toBe('org1/proc1/receipt/file9/gr-scan.pdf');
    expect(path.split('/')).toHaveLength(5);
  });

  it('AC-PF-011: sanitizes path-traversal in the filename segment', () => {
    const path = buildProcurementFilePath('org1', 'proc1', 'quotation', 'file9', '../../etc/passwd');
    expect(path.split('/')).toHaveLength(5);
    expect(path).not.toContain('..');
  });
});

describe('AC-PF-003 confirmUpload (insert child row, org_id never sent)', () => {
  it('AC-PF-003: quotation insert targets procurement_quotation_files with quotation_id + file_path', async () => {
    h.result.value = { data: { id: 'row1', quotation_id: 'q1', file_path: 'p' }, error: null };
    const row = await confirmUpload('quotation', 'q1', 'org/proc/quotation/f/q.pdf', 'Quote', 'u1');
    expect(h.calls.from).toEqual(['procurement_quotation_files']);
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.quotation_id).toBe('q1');
    expect(insert.file_path).toBe('org/proc/quotation/f/q.pdf');
    expect(insert.uploaded_by_id).toBe('u1');
    expect('org_id' in insert).toBe(false); // org_id is NEVER client-sent
    expect(row.id).toBe('row1');
  });

  it('AC-PF-003: receipt insert targets procurement_receipt_files with receipt_id', async () => {
    h.result.value = { data: { id: 'row2', receipt_id: 'r1' }, error: null };
    await confirmUpload('receipt', 'r1', 'p', null, 'u1');
    expect(h.calls.from).toEqual(['procurement_receipt_files']);
    expect((h.calls.insert[0] as Record<string, unknown>).receipt_id).toBe('r1');
  });

  it('AC-PF-003: invoice insert targets procurement_invoice_files with invoice_id', async () => {
    h.result.value = { data: { id: 'row3', invoice_id: 'i1' }, error: null };
    await confirmUpload('invoice', 'i1', 'p', '  ', 'u1');
    expect(h.calls.from).toEqual(['procurement_invoice_files']);
    expect((h.calls.insert[0] as Record<string, unknown>).invoice_id).toBe('i1');
    // a blank title trims to null
    expect((h.calls.insert[0] as Record<string, unknown>).title).toBeNull();
  });

  it('AC-PF-003: a write error throws an AppError preserving the Postgres code', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(confirmUpload('quotation', 'q1', 'p', null, 'u1')).rejects.toMatchObject({
      code: '42501',
    });
  });
});

describe('AC-PF-010 archiveProcurementFile (all phases)', () => {
  it('AC-PF-010: quotation archive targets procurement_quotation_files', async () => {
    h.result.value = { data: [{ id: 'qf1' }], error: null };
    await archiveProcurementFile('quotation', 'qf1');
    expect(h.calls.from).toEqual(['procurement_quotation_files']);
    expect(h.calls.eq).toContainEqual(['id', 'qf1']);
  });

  it('AC-PF-010: receipt archive targets procurement_receipt_files', async () => {
    h.result.value = { data: [{ id: 'rf1' }], error: null };
    await archiveProcurementFile('receipt', 'rf1');
    expect(h.calls.from).toEqual(['procurement_receipt_files']);
  });

  it('AC-PF-010: a failure throws an AppError', async () => {
    h.result.value = { data: null, error: { message: 'nope', code: '42501' } };
    await expect(archiveProcurementFile('invoice', 'x')).rejects.toBeInstanceOf(AppError);
  });
});

describe('AC-PF-006 getSignedDownloadUrl', () => {
  it('AC-PF-006: returns a signed URL from the procurement-files bucket', async () => {
    const url = await getSignedDownloadUrl('org/proc/quotation/f/q.pdf');
    expect(url).toBe('https://dl/url');
    expect(h.storageCalls.bucket).toContain('procurement-files');
  });

  it('AC-PF-006: download option forces an attachment filename', async () => {
    await getSignedDownloadUrl('org/proc/quotation/f/q.pdf', { download: true });
    const args = h.storageCalls.createSignedUrl[0] as unknown[];
    expect(args[2]).toEqual({ download: 'q.pdf' });
  });

  it('document-preview AC-005: a shorter expiry is honoured for the public Office viewer', async () => {
    await getSignedDownloadUrl('org/proc/quotation/f/q.docx', { expiresIn: 300 });
    expect((h.storageCalls.createSignedUrl[0] as unknown[])[1]).toBe(300);
  });

  it('AC-PF-006: a storage error throws', async () => {
    h.dlResult.value = { data: null, error: { message: 'bad', name: 'StorageError' } };
    await expect(getSignedDownloadUrl('p')).rejects.toBeInstanceOf(AppError);
  });
});

describe('cleanupStorageObject', () => {
  it('removes the object path from the procurement-files bucket', async () => {
    await cleanupStorageObject('org/proc/quotation/f/q.pdf');
    expect(h.storageCalls.bucket).toContain('procurement-files');
    expect(h.storageCalls.remove[0]).toEqual(['org/proc/quotation/f/q.pdf']);
  });

  it('is a no-op for an empty path', async () => {
    await cleanupStorageObject('');
    expect(h.storageCalls.remove).toHaveLength(0);
  });
});

describe('AC-PR-009 archived-file exclusion — new record-type phases', () => {
  it('AC-PR-009 purchase_order phase targets purchase_order_files with archived_at is null filter', async () => {
    h.result.value = {
      data: [
        { id: 'f1', org_id: 'o1', purchase_order_id: 'po1', file_path: 'p', created_at: 't', archived_at: null },
      ],
      error: null,
    };
    const rows = await listProcurementFiles('purchase_order', 'po1');
    expect(h.calls.from).toEqual(['purchase_order_files']);
    expect(h.calls.eq).toContainEqual(['purchase_order_id', 'po1']);
    // The archived_at filter must be present — the core of AC-PR-009
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(rows).toHaveLength(1);
    expect(rows[0].parent_id).toBe('po1');
  });

  it('AC-PR-009 purchase_request phase targets purchase_request_files with archived_at is null filter', async () => {
    h.result.value = { data: [], error: null };
    await listProcurementFiles('purchase_request', 'pr1');
    expect(h.calls.from).toEqual(['purchase_request_files']);
    expect(h.calls.eq).toContainEqual(['purchase_request_id', 'pr1']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
  });

  it('AC-PR-009 rfq phase targets rfq_files with archived_at is null filter', async () => {
    h.result.value = { data: [], error: null };
    await listProcurementFiles('rfq', 'rfq1');
    expect(h.calls.from).toEqual(['rfq_files']);
    expect(h.calls.eq).toContainEqual(['rfq_id', 'rfq1']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
  });

  it('AC-PR-009 payment phase targets payment_files with archived_at is null filter', async () => {
    h.result.value = { data: [], error: null };
    await listProcurementFiles('payment', 'pay1');
    expect(h.calls.from).toEqual(['payment_files']);
    expect(h.calls.eq).toContainEqual(['payment_id', 'pay1']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
  });

  it('AC-PR-009 archiveProcurementFile uses purchase_order_files for purchase_order phase', async () => {
    h.result.value = { data: [{ id: 'pof1' }], error: null };
    await archiveProcurementFile('purchase_order', 'pof1');
    expect(h.calls.from).toEqual(['purchase_order_files']);
    const patch = h.calls.update[0] as { archived_at?: string };
    expect(patch.archived_at).toBeTruthy();
    expect(h.calls.eq).toContainEqual(['id', 'pof1']);
  });

  it('AC-PR-009 confirmUpload for purchase_order phase inserts into purchase_order_files', async () => {
    h.result.value = {
      data: { id: 'row1', purchase_order_id: 'po1', file_path: 'p', created_at: 't' },
      error: null,
    };
    const row = await confirmUpload('purchase_order', 'po1', 'org/proc/purchase_order/f/po.pdf', 'PO File', 'u1');
    expect(h.calls.from).toEqual(['purchase_order_files']);
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert.purchase_order_id).toBe('po1');
    expect(insert.file_path).toBe('org/proc/purchase_order/f/po.pdf');
    expect('org_id' in insert).toBe(false);
    expect(row.id).toBe('row1');
  });
});

// ---------------------------------------------------------------------------
// #541 — the silent-no-op class on the procurement FILE tables. An RLS `using` denial HIDES the row,
// so the patch touches 0 rows and returns `error === null` — the file stays visible and the UI says
// "Archived". Driven over ALL SEVEN phases from one table, because the fix is one shared patch path
// (`patchProcurementFile` + `FILE_TABLE_BY_PHASE`): an eighth phase cannot compile without a table
// entry, and this table is what makes it also un-shippable without a proof.
// ---------------------------------------------------------------------------

describe('#541 archiveProcurementFile rejects a using-denied 0-row no-op — every phase', () => {
  const PHASES: Array<[ProcPhase, string]> = [
    ['quotation', 'procurement_quotation_files'],
    ['receipt', 'procurement_receipt_files'],
    ['invoice', 'procurement_invoice_files'],
    ['purchase_request', 'purchase_request_files'],
    ['rfq', 'rfq_files'],
    ['purchase_order', 'purchase_order_files'],
    ['payment', 'payment_files'],
  ];

  it.each(PHASES)('#541: %s archive resolves when the row comes back (positive control)', async (phase, table) => {
    h.result.value = { data: [{ id: 'f1' }], error: null };
    await expect(archiveProcurementFile(phase, 'f1')).resolves.toBeUndefined();
    expect(h.calls.from).toEqual([table]);
    expect(h.calls.eq).toContainEqual(['id', 'f1']);
  });

  it.each(PHASES)('#541: %s archive rejects 42501 when 0 rows matched and no error was reported', async (phase, table) => {
    h.result.value = { data: [], error: null };
    const err = await archiveProcurementFile(phase, 'f1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    // …and the write really was attempted against the right table — "nothing threw" is not
    // evidence when a `using` denial throws nothing.
    expect(h.calls.from).toEqual([table]);
    expect(h.calls.update.length).toBeGreaterThan(0);
  });

  it('#541: the phase→table map covers every ProcPhase, so a new phase cannot skip the check', () => {
    expect(PHASES.map(([p]) => p).sort()).toEqual(
      (['invoice', 'payment', 'purchase_order', 'purchase_request', 'quotation', 'receipt', 'rfq'] as ProcPhase[]).sort(),
    );
  });
});

// #2989: the list and the upload record pick the table and the parent column of each phase.
describe('#2989 every phase reads and records its own file table', () => {
  const PHASES: Array<[ProcPhase, string, string]> = [
    ['quotation', 'procurement_quotation_files', 'quotation_id'],
    ['receipt', 'procurement_receipt_files', 'receipt_id'],
    ['invoice', 'procurement_invoice_files', 'invoice_id'],
    ['purchase_request', 'purchase_request_files', 'purchase_request_id'],
    ['rfq', 'rfq_files', 'rfq_id'],
    ['purchase_order', 'purchase_order_files', 'purchase_order_id'],
    ['payment', 'payment_files', 'payment_id'],
  ];

  it.each(PHASES)('%s lists the files of its parent, newest first, without the archived ones', async (phase, table, column) => {
    h.result.value = { data: [{ id: 'f1', org_id: 'o1', [column]: 'p1', file_path: 'p', created_at: 't' }], error: null };
    const rows = await listProcurementFiles(phase, 'p1');
    expect(h.calls.from).toEqual([table]);
    expect(h.calls.select).toEqual(['*']);
    expect(h.calls.eq).toEqual([[column, 'p1']]);
    expect(h.calls.is).toEqual([['archived_at', null]]);
    expect(h.calls.order).toEqual([['created_at', { ascending: false }]]);
    expect(rows.map((r) => [r.id, r.parent_id])).toEqual([['f1', 'p1']]);
  });

  it.each(PHASES)('%s records an upload under its parent and never sends org_id', async (phase, table, column) => {
    h.result.value = { data: { id: 'f1', [column]: 'p1', file_path: 'path', created_at: 't' }, error: null };
    const row = await confirmUpload(phase, 'p1', 'path', '  ', 'u1');
    expect(h.calls.from).toEqual([table]);
    expect(h.calls.insert).toStrictEqual([{ [column]: 'p1', file_path: 'path', title: null, uploaded_by_id: 'u1' }]);
    expect(h.calls.single).toBe(1);
    expect(row).toMatchObject({ id: 'f1', parent_id: 'p1' });
  });

  it.each(PHASES)('%s keeps the code of a refused read and a refused upload record', async (phase) => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(listProcurementFiles(phase, 'p1')).rejects.toMatchObject({ code: '42501' });
    await expect(confirmUpload(phase, 'p1', 'path', null, null)).rejects.toMatchObject({ code: '42501' });
  });
});
