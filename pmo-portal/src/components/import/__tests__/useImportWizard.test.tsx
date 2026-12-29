import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useImportWizard } from '../useImportWizard';
import type { ImportDescriptor } from '@/src/lib/import';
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
  const { result, unmount } = renderHook(() => useImportWizard({ ...makeDescriptor(vi.fn()), existingKeys: { load, keyOf: (c: Co) => c.name, alreadyThere: 'there', unavailable: 'unavailable', nothingNew: 'nothing new' } }));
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
