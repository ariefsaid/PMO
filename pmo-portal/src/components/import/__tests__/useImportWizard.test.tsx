import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useImportWizard } from '../useImportWizard';
import type { ImportDescriptor, RowCase, RowOutcome, ServerRow, ServerRows } from '@/src/lib/import';
import { IMPORT_SKIPPED } from '@/src/lib/import/types';
import { AppError } from '@/src/lib/appError';

// SECURITY (2026-07-27 review round 2 #2): the per-row commit loop must NOT fire one
// `save_failed` event per failed row (a 10k-row import failing wholesale would multiply one
// click into ~10k events — PostHog's overage DISCARDS PERMANENTLY). Mock the analytics facade
// so the test can assert the aggregate-vs-per-row shape directly.
type Analytics = typeof import('@/src/lib/analytics');
const analytics = vi.hoisted(() => ({
  trackSaveFailed: vi.fn<Analytics['trackSaveFailed']>(),
  trackBulkImportFailed: vi.fn<Analytics['trackBulkImportFailed']>(),
}));
vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  ...analytics,
} satisfies Analytics));
beforeEach(() => {
  analytics.trackSaveFailed.mockClear();
  analytics.trackBulkImportFailed.mockClear();
});

interface Co {
  name: string;
  type: string;
}

/** A descriptor with a stub create + a stub parse path (we inject `parsed` directly). */
function makeDescriptor(create: ImportDescriptor<Co>['create']): ImportDescriptor<Co> {
  return {
    entity: 'Companies',
    fields: [
      { key: 'name', label: 'Company name', required: true, validate: (r) => (r.trim() ? null : 'required') },
      { key: 'type', label: 'Type', required: true, validate: (r) => (['Client', 'Vendor'].includes(r.trim()) ? null : 'enum') },
    ],
    toInput: (c) => ({ name: c.name.trim(), type: c.type.trim() }),
    create,
  };
}

/**
 * Drive the hook to the preview step WITHOUT exceljs: stub selectFile by seeding `parsed`
 * via a real File whose parse we mock at the module boundary. Simpler: mock parseWorkbook.
 */
vi.mock('@/src/lib/import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/import')>();
  return { ...actual, parseWorkbook: vi.fn() };
});

import { parseWorkbook } from '@/src/lib/import';

const file = (name = 'x.xlsx') => new File(['x'], name);

describe('useImportWizard', () => {
  // #513: the wizard must actually RUN the descriptor's cross-field rule. A rule that exists but is
  // never called is the worst of both worlds — it reads as enforced, and the row reaches the RPC.
  it('#513: a row rejected by descriptor.validateRow is never sent to create', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Acme', 'Client'], // valid per-cell AND per-row → created
        ['Blocked Co', 'Client'], // valid per-cell, rejected by the cross-field rule
      ],
    });
    const create = vi.fn().mockResolvedValue({ id: '1' });
    const descriptor: ImportDescriptor<Co> = {
      ...makeDescriptor(create),
      validateRow: (cells) =>
        cells.name === 'Blocked Co' ? { type: 'This company may not be a Client.' } : {},
    };

    const { result } = renderHook(() => useImportWizard(descriptor));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());

    expect(result.current.counts).toMatchObject({ valid: 1, invalid: 1, total: 2 });
    expect(result.current.validation[1].errors.type).toBe('This company may not be a Client.');

    await act(async () => {
      await result.current.commit();
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ name: 'Acme', type: 'Client' });
  });

  describe('#1278 round D: the preview does not promise a row the import will skip', () => {
    const sheet = { headers: ['Company name', 'Type'], rows: [['Acme', 'Client'], ['Globex', 'Vendor'], ['Initech', 'Client']] };
    const existing = (load: () => Promise<Iterable<string>>): ImportDescriptor<Co>['existingKeys'] => ({
      load, keyOf: (c) => c.name, alreadyThere: 'there', unavailable: 'unavailable', nothingNew: 'nothing new',
    });
    const open = async (descriptor: ImportDescriptor<Co>) => {
      (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue(sheet);
      const hook = renderHook(() => useImportWizard(descriptor));
      await act(async () => { await hook.result.current.selectFile(file()); });
      await act(async () => { hook.result.current.goPreview(); });
      return hook;
    };

    it('a key already on the record is flagged, left out of counts.valid, and never sent to create', async () => {
      const create = vi.fn().mockResolvedValue({ id: '1' });
      const { result } = await open({ ...makeDescriptor(create), existingKeys: existing(async () => ['Globex']) });
      await waitFor(() => expect(result.current.counts).toEqual({ valid: 2, invalid: 0, total: 3 }));
      expect(result.current.alreadyCount).toBe(1);
      expect(result.current.validation.map((v) => v.already === true)).toEqual([false, true, false]);
      expect(result.current.existingStatus).toBe('ready');
      await act(async () => { await result.current.commit(); });
      expect(create.mock.calls.map((c) => c[0].name)).toEqual(['Acme', 'Initech']);
    });

    it('every row already there: nothing valid, nothing sent', async () => {
      const create = vi.fn();
      const { result } = await open({ ...makeDescriptor(create), existingKeys: existing(async () => ['Acme', 'Globex', 'Initech']) });
      await waitFor(() => expect(result.current.counts).toEqual({ valid: 0, invalid: 0, total: 3 }));
      expect(result.current.alreadyCount).toBe(3);
      await act(async () => { await result.current.commit(); });
      expect(create).not.toHaveBeenCalled();
    });

    it('the read fails: the preview still works, the status says so, and every valid row is still imported (the backstop decides)', async () => {
      const create = vi.fn().mockResolvedValue({ id: '1' });
      const { result } = await open({ ...makeDescriptor(create), existingKeys: existing(async () => { throw new Error('boom'); }) });
      await waitFor(() => expect(result.current.existingStatus).toBe('failed'));
      expect(result.current.counts).toEqual({ valid: 3, invalid: 0, total: 3 });
      expect(result.current.alreadyCount).toBe(0);
      await act(async () => { await result.current.commit(); });
      expect(create).toHaveBeenCalledTimes(3);
    });

    describe('the existing-keys read and an in-flight parse never drop or stale each other', () => {
      const sheet2 = { headers: ['Company name', 'Type'], rows: [['Hooli', 'Client']] };
      const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };
      const seeded = async (loadFn: () => Promise<Iterable<string>>) => {
        (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue(sheet);
        const hook = renderHook(() => useImportWizard({ ...makeDescriptor(vi.fn()), existingKeys: existing(loadFn) }));
        await act(async () => { await hook.result.current.selectFile(file()); });
        return hook;
      };

      it('keys first: the read starts, a new parse starts and the read resolves during it: both apply', async () => {
        const load = deferred<string[]>();
        const parse = deferred<typeof sheet2>();
        const { result } = await seeded(() => load.promise);
        act(() => result.current.goPreview());
        (parseWorkbook as ReturnType<typeof vi.fn>).mockReturnValue(parse.promise);
        let selecting!: Promise<void>;
        act(() => { selecting = result.current.selectFile(file('y.xlsx')); });
        await act(async () => { load.resolve(['Acme']); await load.promise; });
        await act(async () => { parse.resolve(sheet2); await selecting; });
        expect(result.current.parsed).toEqual(sheet2);
        expect(result.current.existingStatus).toBe('ready');
      });

      it('parse first: a parse is in flight, the preview opens and the read resolves: the parse is not dropped', async () => {
        const parse = deferred<typeof sheet2>();
        const { result } = await seeded(async () => ['Acme']);
        (parseWorkbook as ReturnType<typeof vi.fn>).mockReturnValue(parse.promise);
        let selecting!: Promise<void>;
        act(() => { selecting = result.current.selectFile(file('y.xlsx')); });
        await act(async () => { result.current.goPreview(); });
        await waitFor(() => expect(result.current.existingStatus).toBe('ready'));
        await act(async () => { parse.resolve(sheet2); await selecting; });
        expect(result.current.parsed).toEqual(sheet2);
        expect(result.current.parsing).toBe(false);
      });

      it('a read that resolves after the wizard was reset is not applied to the next sheet', async () => {
        const load = deferred<string[]>();
        const { result } = await seeded(() => load.promise);
        act(() => result.current.goPreview());
        act(() => result.current.reset());
        await act(async () => { load.resolve(['Acme']); await load.promise; });
        expect(result.current.alreadyCount).toBe(0);
        expect(result.current.existingStatus).toBe('loading');
      });
    });

    it('a line added between preview and import: the insert-time skip is still reported in the result', async () => {
      const create = vi.fn().mockResolvedValueOnce({ id: '1' }).mockResolvedValueOnce(IMPORT_SKIPPED).mockResolvedValueOnce({ id: '3' });
      const { result } = await open({ ...makeDescriptor(create), existingKeys: existing(async () => []) });
      await waitFor(() => expect(result.current.existingStatus).toBe('ready'));
      await act(async () => { await result.current.commit(); });
      expect(result.current.result).toMatchObject({ created: 2, skipped: 1, skippedIndexes: [1] });
    });

    it('a descriptor with no existingKeys is unchanged', async () => {
      const { result } = await open(makeDescriptor(vi.fn()));
      expect(result.current.existingStatus).toBe('none');
      expect(result.current.counts).toEqual({ valid: 3, invalid: 0, total: 3 });
      expect(result.current.alreadyCount).toBe(0);
    });
  });

  it('AC-1278 descriptor.validateSheet runs in the wizard: a row it rejects is never sent to create', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [['Acme', 'Client'], ['Acme', 'Vendor']],
    });
    const create = vi.fn().mockResolvedValue({ id: '1' });
    const descriptor: ImportDescriptor<Co> = {
      ...makeDescriptor(create),
      validateSheet: (rows) => rows.map((_, i) => (i === 1 ? { name: 'repeated' } : {})),
    };
    const { result } = renderHook(() => useImportWizard(descriptor));
    await act(async () => { await result.current.selectFile(file()); });
    act(() => result.current.goPreview());
    expect(result.current.validation[1].errors.name).toBe('repeated');
    await act(async () => { await result.current.commit(); });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('AC-1278 pasted rows go through the same mapping and validation as an upload, with zero writes until commit', async () => {
    const create = vi.fn().mockResolvedValue({ id: '1' });
    const { result } = renderHook(() => useImportWizard(makeDescriptor(create)));
    act(() => result.current.selectPaste('Company name\tType\nAcme\tClient\nBad\tNope\n'));
    // Every header is the template's, so there is nothing to match: the preview opens at once.
    expect(result.current.step).toBe('preview');
    expect(result.current.mapping).toEqual({ name: 0, type: 1 });
    act(() => result.current.goPreview());
    expect(result.current.counts).toMatchObject({ valid: 1, invalid: 1, total: 2 });
    expect(create).not.toHaveBeenCalled();
    await act(async () => { await result.current.commit(); });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ name: 'Acme', type: 'Client' });
  });

  it('AC-1278 pasting only a header row is refused with no step change', () => {
    const { result } = renderHook(() => useImportWizard(makeDescriptor(vi.fn())));
    act(() => result.current.selectPaste('Company name\tType'));
    expect(result.current.step).toBe('upload');
    expect(result.current.parseError).toMatch(/no data rows/);
  });

  it('AC-IMP-005a: commit creates one record per VALID row via descriptor.create, skips invalid rows, and reports created/failed counts', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Acme', 'Client'], // valid → created
        ['', 'Vendor'], // INVALID (blank name) → never sent to create
        ['Dup Co', 'Vendor'], // valid → create rejects (23505)
      ],
    });
    const create = vi
      .fn()
      .mockResolvedValueOnce({ id: '1' }) // Acme ok
      .mockRejectedValueOnce(new AppError('duplicate key', '23505')); // Dup Co fails
    const descriptor = makeDescriptor(create);

    const { result } = renderHook(() => useImportWizard(descriptor));

    await act(async () => {
      await result.current.selectFile(file());
    });
    expect(result.current.step).toBe('preview');
    expect(result.current.allRequiredMapped).toBe(true);

    act(() => result.current.goPreview());
    expect(result.current.step).toBe('preview');
    // Dry-run summary: 2 valid, 1 invalid, 3 total — and create NOT called yet (no write on preview).
    expect(result.current.counts).toEqual({ valid: 2, invalid: 1, total: 3 });
    expect(create).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.commit();
    });

    await waitFor(() => expect(result.current.step).toBe('result'));
    // create called exactly twice (the two VALID rows), never for the invalid blank-name row.
    expect(create).toHaveBeenCalledTimes(2);
    expect(result.current.result?.created).toBe(1);
    expect(result.current.result?.failed).toHaveLength(1);
    expect(result.current.result?.failed[0].index).toBe(2); // the "Dup Co" row index
  });

  it('includes the classified detail in failed row reasons without dangling separators', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Duplicate Co', 'Client'],
        ['Empty detail', 'Vendor'],
        ['Repeated detail', 'Vendor'],
      ],
    });
    const create = vi.fn()
      .mockRejectedValueOnce(new AppError('duplicate key', '23505'))
      .mockRejectedValueOnce(new AppError('', 'unclassified'))
      .mockRejectedValueOnce(new AppError('Update failed', 'unclassified'));
    const { result } = renderHook(() => useImportWizard(makeDescriptor(create)));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());
    await act(async () => {
      await result.current.commit();
    });

    await waitFor(() => expect(result.current.step).toBe('result'));
    expect(result.current.result?.failed.map((row) => row.reason)).toEqual([
      // the reason only: the wizard puts its own "Not created" headline in front, in the reader's language
      'That already exists. Another record already uses one of these values. Change it and try again.',
      '',
      '',
    ]);
  });

  it('AC-BIMP-011: rows the descriptor SKIPS are counted apart from created, never as created', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Already', 'Client'], // descriptor recognises it as imported → IMPORT_SKIPPED
        ['Fresh', 'Vendor'], // genuinely new → created
      ],
    });
    const create = vi
      .fn()
      .mockResolvedValueOnce(IMPORT_SKIPPED)
      .mockResolvedValueOnce({ id: '2' });
    const { result } = renderHook(() => useImportWizard(makeDescriptor(create)));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());
    await act(async () => {
      await result.current.commit();
    });
    await waitFor(() => expect(result.current.step).toBe('result'));
    // The whole point: a re-run that writes nothing must not report that it wrote something.
    expect(result.current.result?.created).toBe(1);
    expect(result.current.result?.skipped).toBe(1);
    expect(result.current.result?.failed).toHaveLength(0);
  });

  it('AC-IMP-005b: a per-row create rejection does not abort the run — later valid rows still create', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['First', 'Client'], // rejects
        ['Second', 'Vendor'], // must STILL be attempted + created
      ],
    });
    const create = vi
      .fn()
      .mockRejectedValueOnce(new AppError('boom', '42501'))
      .mockResolvedValueOnce({ id: '2' });
    const descriptor = makeDescriptor(create);

    const { result } = renderHook(() => useImportWizard(descriptor));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());
    await act(async () => {
      await result.current.commit();
    });

    await waitFor(() => expect(result.current.step).toBe('result'));
    expect(create).toHaveBeenCalledTimes(2);
    expect(result.current.result?.created).toBe(1);
    expect(result.current.result?.failed.map((f) => f.index)).toEqual([0]);
  });

  it('SECURITY (review round 2 #2, revised per code-quality review #2): multiple failed rows ' +
    'with DIFFERENT classifications fire ONE bulk_import_failed event PER CLASSIFICATION — never ' +
    'save_failed, and never a single lump event that discards the reason distribution', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['First', 'Client'],  // rejects — 42501 (permission_denied)
        ['Second', 'Vendor'], // rejects — 23505 (duplicate)
        ['Third', 'Client'],  // creates
      ],
    });
    const create = vi
      .fn()
      .mockRejectedValueOnce(new AppError('boom', '42501'))
      .mockRejectedValueOnce(new AppError('boom', '23505'))
      .mockResolvedValueOnce({ id: '3' });
    const descriptor = makeDescriptor(create);

    const { result } = renderHook(() => useImportWizard(descriptor));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());
    await act(async () => {
      await result.current.commit();
    });

    await waitFor(() => expect(result.current.step).toBe('result'));
    expect(result.current.result?.failed).toHaveLength(2);
    // Never the old event, never a single lump call.
    expect(analytics.trackSaveFailed).not.toHaveBeenCalled();
    expect(analytics.trackBulkImportFailed).toHaveBeenCalledTimes(2);
    expect(analytics.trackBulkImportFailed).toHaveBeenCalledWith('companies', 'permission_denied', 1);
    expect(analytics.trackBulkImportFailed).toHaveBeenCalledWith('companies', 'duplicate', 1);
  });

  it('SECURITY (review round 2 #2): a clean run (zero failures) fires no aggregate event', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [['First', 'Client']],
    });
    const create = vi.fn().mockResolvedValue({ id: '1' });
    const { result } = renderHook(() => useImportWizard(makeDescriptor(create)));
    await act(async () => {
      await result.current.selectFile(file());
    });
    act(() => result.current.goPreview());
    await act(async () => {
      await result.current.commit();
    });
    await waitFor(() => expect(result.current.step).toBe('result'));
    expect(analytics.trackSaveFailed).not.toHaveBeenCalled();
    expect(analytics.trackBulkImportFailed).not.toHaveBeenCalled();
  });

  it('a parse rejection keeps the wizard on upload with an error and writes nothing', async () => {
    const { ImportParseError } = await vi.importActual<typeof import('@/src/lib/import')>('@/src/lib/import');
    (parseWorkbook as ReturnType<typeof vi.fn>).mockRejectedValue(
      new ImportParseError('too_many_rows', 'Too many rows.'),
    );
    const create = vi.fn();
    const { result } = renderHook(() => useImportWizard(makeDescriptor(create)));

    await act(async () => {
      await result.current.selectFile(file());
    });
    expect(result.current.step).toBe('upload');
    expect(result.current.parseError).toMatch(/too many/i);
    expect(create).not.toHaveBeenCalled();
  });
});

it('keeps the most recently selected file when an earlier parse finishes later', async () => {
  let finishFirst!: (value: { headers: string[]; rows: string[][] }) => void;
  vi.mocked(parseWorkbook).mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockResolvedValueOnce({ headers: ['Company name', 'Type'], rows: [['Second', 'Client']] });
  const descriptor = makeDescriptor(vi.fn());
  const { result } = renderHook(() => useImportWizard(descriptor));
  const first = { name: 'first.xlsx', arrayBuffer: async () => new ArrayBuffer(0) } as File;
  const second = { name: 'second.xlsx', arrayBuffer: async () => new ArrayBuffer(0) } as File;
  let pending!: Promise<void>;
  await act(async () => { pending = result.current.selectFile(first); await Promise.resolve(); });
  await act(async () => { await result.current.selectFile(second); });
  await act(async () => { finishFirst({ headers: ['Company name', 'Type'], rows: [['First', 'Client']] }); await pending; });
  expect(result.current.fileName).toBe('second.xlsx');
  expect(result.current.parsed?.rows[0][0]).toBe('Second');
});

it('reset cancels a pending parser error and permits restart', async () => {
  let reject!: (error: Error) => void;
  vi.mocked(parseWorkbook).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }))
    .mockResolvedValueOnce({ headers: ['Company name', 'Type'], rows: [['New', 'Client']] });
  const descriptor = makeDescriptor(vi.fn());
  const { result } = renderHook(() => useImportWizard(descriptor));
  const input = { name: 'input.xlsx', arrayBuffer: async () => new ArrayBuffer(0) } as File;
  let pending!: Promise<void>;
  await act(async () => { pending = result.current.selectFile(input); await Promise.resolve(); });
  expect(result.current.parsing).toBe(true);
  act(() => result.current.reset());
  await act(async () => result.current.selectFile(input));
  await act(async () => { reject(new Error('late')); await pending; });
  expect(result.current.parseError).toBeNull();
  expect(result.current.parsed?.rows[0][0]).toBe('New');
  expect(result.current.parsing).toBe(false);
});

it('stops reading a file when the wizard unmounts before its buffer arrives', async () => {
  let finish!: (buffer: ArrayBuffer) => void;
  vi.mocked(parseWorkbook).mockClear();
  const descriptor = makeDescriptor(vi.fn());
  const { result, unmount } = renderHook(() => useImportWizard(descriptor));
  const input = { name: 'input.xlsx', arrayBuffer: () => new Promise<ArrayBuffer>(resolve => { finish = resolve; }) } as File;
  let pending!: Promise<void>;
  await act(async () => { pending = result.current.selectFile(input); });
  unmount();
  await act(async () => { finish(new ArrayBuffer(0)); await pending; });
  expect(parseWorkbook).not.toHaveBeenCalled();

});

it('fix/walk-people item 11: a file whose headers are exactly the template goes straight to the preview; any extra or missing column shows the matching', () => {
  const { result } = renderHook(() => useImportWizard(makeDescriptor(vi.fn())));
  act(() => result.current.selectPaste('Company name\tType\nAcme\tClient\n'));
  expect(result.current.step).toBe('preview');
  act(() => result.current.reset());
  act(() => result.current.selectPaste('Company name\tType\tNotes\nAcme\tClient\tx\n'));
  expect(result.current.step).toBe('mapping');
  act(() => result.current.reset());
  act(() => result.current.selectPaste('Company name\nAcme\n'));
  expect(result.current.step).toBe('mapping');
});

it('a read of the existing records that ends after the wizard closed changes nothing', async () => {
  (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Company name', 'Type'], rows: [['Acme', 'Client']] });
  let finish!: (keys: string[]) => void;
  const load = vi.fn(() => new Promise<string[]>((resolve) => { finish = resolve; }));
  const { result, unmount } = renderHook(() => useImportWizard({ ...makeDescriptor(vi.fn()), existingKeys: { load, keyOf: (c) => c.name, alreadyThere: 'there', unavailable: 'unavailable', nothingNew: 'nothing new' } }));
  await act(async () => { await result.current.selectFile(file()); });
  if (!load.mock.calls.length) act(() => result.current.goPreview());
  expect(load).toHaveBeenCalledTimes(1);
  unmount();
  // As in CI: the page is gone when the read ends. A state change would then throw "window is not defined".
  const late: unknown[] = [];
  const onLate = (error: unknown) => { late.push(error); };
  process.on('unhandledRejection', onLate);
  vi.stubGlobal('window', undefined);
  try {
    finish(['Acme']);
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    vi.unstubAllGlobals();
    process.off('unhandledRejection', onLate);
  }
  expect(late).toEqual([]);
});

describe('serverRows: the server decides each row', () => {
  interface Item { code: string; qty: string; note: string }
  const HEADERS = ['Code', 'Quantity', 'Note'];
  const SECRET = 'SECRET-CELL';
  const outcome = (index: number, kind: RowCase, effect: string = kind): RowOutcome => ({ index, case: kind, effect });
  const answer = (kind: RowCase) => async (rows: ServerRow[]) => rows.map((r) => outcome(r.index, kind));

  function makeServerDescriptor(over: Partial<ServerRows> = {}): ImportDescriptor<Item> & { serverRows: ServerRows } {
    return {
      entity: 'Items',
      fields: [
        { key: 'code', label: 'Code', required: true, validate: (r) => (r.trim() ? null : 'Code is required.') },
        { key: 'qty', label: 'Quantity', required: true, numeric: true, validate: (r) => (/^\d+(\.\d+)?$/.test(r.trim()) ? null : 'Quantity is not a number.') },
        { key: 'note', label: 'Note', required: false, validate: () => null },
      ],
      validateSheet: (rows) => rows.map((row, i) => (rows.some((other, j) => j !== i && other.code && other.code === row.code && other.note === row.note) ? { code: 'Repeated row.' } : {})),
      toInput: (c) => ({ code: c.code, qty: c.qty, note: c.note }),
      create: vi.fn(),
      serverRows: {
        batchSize: 2,
        groupOf: (c) => c.code,
        check: vi.fn(answer('new')),
        save: vi.fn(answer('new')),
        confirmLabel: (n) => `Save ${n} items`,
        resultLabels: { refused: 'Refused', changed: 'Replaced', new: 'Added', unchanged: 'Unchanged' },
        ...over,
      },
    };
  }

  async function openPreview(descriptor: ImportDescriptor<Item>, rows: string[][], textCells?: boolean[][]) {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: HEADERS, rows, textCells });
    const hook = renderHook(() => useImportWizard(descriptor));
    await act(async () => { await hook.result.current.selectFile(file()); });
    return hook;
  }
  const sentIndexes = (fn: unknown) => (fn as ReturnType<typeof vi.fn>).mock.calls.map(([rows]) => (rows as ServerRow[]).map((r) => r.index));

  it('sends only rows the browser check accepts, and keeps the browser reasons', async () => {
    const d = makeServerDescriptor({ batchSize: 50 });
    const { result } = await openPreview(d, [['A', '1', ''], ['', '1', ''], ['B', 'many', ''], ['C', '1', ''], ['C', '2', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    expect(sentIndexes(d.serverRows.check)).toEqual([[0]]);
    expect(result.current.server!.rows.map((r) => [r.index, r.case, r.effect])).toEqual([
      [1, 'refused', 'Code is required.'], [2, 'refused', 'Quantity is not a number.'],
      [3, 'refused', 'Repeated row.'], [4, 'refused', 'Repeated row.'], [0, 'new', 'new'],
    ]);
    expect(d.serverRows.save).not.toHaveBeenCalled();
    expect(d.create).not.toHaveBeenCalled();
  });

  it('never splits a group, gives a large group its own call, orders inside a group, and sends calls one after another', async () => {
    let open = 0;
    let most = 0;
    const d = makeServerDescriptor({
      orderOf: (c) => c.note,
      check: vi.fn(async (rows: ServerRow[]) => {
        open += 1; most = Math.max(most, open);
        await new Promise((r) => setTimeout(r, 1));
        open -= 1;
        return rows.map((r) => outcome(r.index, 'new'));
      }),
    });
    // A: rows 0 and 3 (note order 3, 0). B: 1. C: 2, 4, 5 is larger than the limit of 2. D: 6.
    const { result } = await openPreview(d, [['A', '1', '2'], ['B', '1', ''], ['C', '1', 'a'], ['A', '1', '1'], ['C', '1', 'b'], ['C', '1', 'c'], ['D', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    expect(sentIndexes(d.serverRows.check)).toEqual([[3, 0], [1], [2, 4, 5], [6]]);
    expect(most).toBe(1);
  });

  it('a failed check saves nothing, and Try again runs the check again', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('down')).mockImplementation(answer('changed'));
    const d = makeServerDescriptor({ check });
    const { result } = await openPreview(d, [['A', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('failed'));
    await act(async () => { await result.current.commit(); });
    expect(d.serverRows.save).not.toHaveBeenCalled();
    expect(result.current.step).toBe('preview');
    act(() => result.current.server!.retryCheck());
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    expect(result.current.server!.counts).toEqual({ refused: 0, changed: 1, new: 0, unchanged: 0 });
  });

  it('an answer that leaves out a row is a failed check', async () => {
    const d = makeServerDescriptor({ check: vi.fn().mockResolvedValue([]) });
    const { result } = await openPreview(d, [['A', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('failed'));
  });

  it('saves new and changed rows in the same calls, and the save outcome wins over the check', async () => {
    const kinds: RowCase[] = ['new', 'unchanged', 'changed', 'refused', 'new'];
    const d = makeServerDescriptor({
      check: vi.fn(async (rows: ServerRow[]) => rows.map((r) => outcome(r.index, kinds[r.index]))),
      save: vi.fn(async (rows: ServerRow[]) => rows.map((r) => (r.index === 4 ? outcome(4, 'refused', 'Closed meanwhile.') : outcome(r.index, kinds[r.index])))),
    });
    const { result } = await openPreview(d, [['A', '1', ''], ['B', '1', ''], ['C', '1', ''], ['D', '1', ''], ['E', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    expect(result.current.server!.toSave).toBe(3);
    await act(async () => { await result.current.commit(); });
    expect(sentIndexes(d.serverRows.save)).toEqual([[0], [2], [4]]);
    expect(result.current.step).toBe('result');
    expect(result.current.progress).toEqual({ done: 3, total: 3 });
    expect(result.current.server!.counts).toEqual({ refused: 2, changed: 1, new: 1, unchanged: 1 });
    expect(result.current.server!.rows.find((r) => r.index === 4)).toMatchObject({ case: 'refused', effect: 'Closed meanwhile.' });
  });

  it('a lost connection stops the save, and Continue sends the failed call again and the rest, without counting a row twice', async () => {
    const stored = new Set<number>();
    let calls = 0;
    const save = vi.fn(async (rows: ServerRow[]) => {
      calls += 1;
      const answers = rows.map((r) => outcome(r.index, stored.has(r.index) ? 'unchanged' : 'new'));
      rows.forEach((r) => stored.add(r.index));
      if (calls === 2) throw new TypeError('Failed to fetch'); // saved, but the answer was lost
      return answers;
    });
    const d = makeServerDescriptor({ save });
    const { result } = await openPreview(d, ['A', 'B', 'C', 'D', 'E', 'F'].map((c) => [c, '1', '']));
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    await act(async () => { await result.current.commit(); });
    expect(result.current.step).toBe('interrupted');
    expect(result.current.server!.saved).toBe(2);
    expect(result.current.server!.toSave).toBe(6);
    expect(result.current.server!.interruption).toEqual({ connectionLost: true, reason: '' });
    await act(async () => { await result.current.continueSave(); });
    expect(sentIndexes(save)).toEqual([[0, 1], [2, 3], [2, 3], [4, 5]]);
    expect(result.current.step).toBe('result');
    expect(result.current.server!.saved).toBe(6);
    expect(result.current.server!.counts).toEqual({ refused: 0, changed: 0, new: 6, unchanged: 0 });
  });

  it('an unchanged answer to a call that was sent once stays unchanged', async () => {
    const d = makeServerDescriptor({ save: vi.fn(answer('unchanged')) });
    const { result } = await openPreview(d, [['A', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    await act(async () => { await result.current.commit(); });
    expect(result.current.server!.counts).toEqual({ refused: 0, changed: 0, new: 0, unchanged: 1 });
  });

  it('a refused call gives its reason, not a lost connection', async () => {
    const d = makeServerDescriptor({ save: vi.fn().mockRejectedValue(new AppError('The period is closed.', 'P0001')) });
    const { result } = await openPreview(d, [['A', '1', '']]);
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    await act(async () => { await result.current.commit(); });
    expect(result.current.server!.interruption).toMatchObject({ connectionLost: false });
    expect(result.current.server!.interruption!.reason).toContain('The period is closed.');
  });

  it('waits for the number reading, then checks the chosen number, and checks again when the reading changes', async () => {
    const d = makeServerDescriptor();
    const { result } = await openPreview(d, [['A', '1.250', '']], [[true, true, true]]);
    expect(result.current.server?.status).toBe('waiting');
    expect(d.serverRows.check).not.toHaveBeenCalled();
    act(() => result.current.numberReading.setReading('thousands'));
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    act(() => result.current.numberReading.setReading('decimal'));
    expect(result.current.server?.status).toBe('checking');
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    const checked = vi.mocked(d.serverRows.check).mock.calls.map(([rows]) => Number(rows[0].cells.qty));
    expect(checked).toEqual([1250, 1.25]);
    expect(result.current.original?.rows[0][1]).toBe('1.250');
  });

  it('a check that ends after the file was dropped changes nothing', async () => {
    let finish!: (rows: RowOutcome[]) => void;
    const d = makeServerDescriptor({ check: vi.fn(() => new Promise<RowOutcome[]>((resolve) => { finish = resolve; })) });
    const { result } = await openPreview(d, [['A', '1', '']]);
    await waitFor(() => expect(d.serverRows.check).toHaveBeenCalledTimes(1));
    act(() => result.current.reset());
    await act(async () => { finish([outcome(0, 'new')]); });
    expect(result.current.step).toBe('upload');
    expect(result.current.server?.rows).toEqual([]);
  });

  it('reports counts and reason classes only, never a cell value', async () => {
    const raise = () => Object.assign(new Error(`duplicate ${SECRET}`), { code: '23505' });
    const check = vi.fn().mockRejectedValueOnce(raise()).mockImplementation(answer('new'));
    const save = vi.fn()
      .mockImplementationOnce(async (rows: ServerRow[]) => rows.map((r) => outcome(r.index, 'refused', `${SECRET} is closed`)))
      .mockRejectedValueOnce(raise())
      .mockImplementation(answer('new'));
    const d = makeServerDescriptor({ check, save });
    const { result } = await openPreview(d, [[SECRET, '1', 'a'], [SECRET, '2', 'b'], ['B', '1', SECRET]]);
    await waitFor(() => expect(result.current.server?.status).toBe('failed'));
    act(() => result.current.server!.retryCheck());
    await waitFor(() => expect(result.current.server?.status).toBe('ready'));
    await act(async () => { await result.current.commit(); });
    await act(async () => { await result.current.continueSave(); });
    expect(result.current.step).toBe('result');
    expect(analytics.trackBulkImportFailed.mock.calls).toEqual([
      ['unknown', 'duplicate', 2],    // the check call that failed
      ['unknown', 'duplicate', 1],    // the save call that failed
      ['unknown', 'unclassified', 2], // rows refused only at save
    ]);
    expect(analytics.trackSaveFailed).not.toHaveBeenCalled();
    expect(JSON.stringify(analytics.trackBulkImportFailed.mock.calls)).not.toContain(SECRET);
  });
});

it('reads an allowed UTF-8 CSV through the shared mapping and preview', async () => {
  const descriptor = { ...makeDescriptor(vi.fn()), allowCsv: true };
  const { result } = renderHook(() => useImportWizard(descriptor));
  const input = { name: 'companies.csv', arrayBuffer: async () => new TextEncoder().encode('Company name,Type\n"Café, Ltd",Client').buffer } as File;
  await act(async () => { await result.current.selectFile(input); });
  expect(result.current.parsed?.rows).toEqual([['Café, Ltd', 'Client']]);
  expect(result.current.step).toBe('preview');
});

it('keeps a file with a missing required column on the mapping step', async () => {
  vi.mocked(parseWorkbook).mockResolvedValue({ headers: ['Company name'], rows: [['Supplier']] });
  const { result } = renderHook(() => useImportWizard(makeDescriptor(vi.fn())));
  await act(async () => { await result.current.selectFile(file()); });
  expect(result.current.step).toBe('mapping');
  expect(result.current.allRequiredMapped).toBe(false);
  act(() => result.current.goPreview());
  expect(result.current.step).toBe('mapping');
});
