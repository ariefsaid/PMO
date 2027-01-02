import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ImportWizard } from '../ImportWizard';
import type { ImportDescriptor, RowCase, RowOutcome, ServerRow, ServerRows } from '@/src/lib/import';

vi.mock('@/src/lib/import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/import')>();
  return { ...actual, parseWorkbook: vi.fn() };
});
const failedFile = vi.hoisted(() => vi.fn<(input: { headers: string[]; rows: string[][]; failed: { index: number; reason: string }[]; skipped: number[] }) => Promise<ArrayBuffer>>());
vi.mock('@/src/lib/import/failedRowsFile', () => ({ buildFailedRowsWorkbook: failedFile }));
vi.mock('@/src/lib/download', () => ({ triggerBlobDownload: vi.fn() }));
import { parseWorkbook } from '@/src/lib/import';

interface Item { code: string; kind: string; qty: string }

/** In file rows: 2 is refused by the server, 3 changes, 4 and 5 are new, 6 is unchanged, 7 has no code. */
const ROWS = [['X-9', 'A', '1'], ['P-1', 'A', '2'], ['P-2', '', '3'], ['P-3', 'A', '4'], ['P-4', 'A', '5'], ['', 'A', '6']];
const ANSWERS: Record<string, [RowCase, string]> = {
  'X-9': ['refused', 'Code X-9 is not in the list'],
  'P-1': ['changed', '1 ends on 30 Nov'],
  'P-2': ['new', 'First value'],
  'P-3': ['new', 'First value'],
  'P-4': ['unchanged', 'Already saved'],
};
const decide = async (rows: ServerRow[]): Promise<RowOutcome[]> => rows.map(({ index, cells }) => ({
  index, case: ANSWERS[cells.code][0], effect: ANSWERS[cells.code][1],
  display: { ...(cells.code === 'X-9' ? {} : { code: { text: `Name of ${cells.code}` } }), ...(cells.kind ? {} : { kind: { text: 'Basic', standard: true } }) },
}));

function makeDescriptor(over: Partial<ServerRows> = {}): ImportDescriptor<Item> & { serverRows: ServerRows } {
  return {
    entity: 'Items',
    fields: [
      { key: 'code', label: 'Code', required: true, validate: (r) => (r.trim() ? null : 'Code is required.') },
      { key: 'kind', label: 'Kind', required: false, validate: () => null },
      { key: 'qty', label: 'Quantity', required: true, numeric: true, validate: () => null },
    ],
    toInput: (c) => ({ code: c.code, kind: c.kind, qty: c.qty }),
    create: vi.fn(),
    serverRows: {
      batchSize: 1,
      groupOf: (c) => c.code,
      check: vi.fn(decide),
      save: vi.fn(decide),
      confirmLabel: (n) => `Save ${n} items`,
      resultLabels: { refused: 'Items refused', changed: 'Items replaced', new: 'New items saved', unchanged: 'Items left as they were' },
      ...over,
    },
  };
}

async function openPreview(descriptor: ImportDescriptor<Item>, { rows = ROWS, textCells, props = {} }: { rows?: string[][]; textCells?: boolean[][]; props?: Partial<React.ComponentProps<typeof ImportWizard<Item>>> } = {}) {
  vi.mocked(parseWorkbook).mockResolvedValue({ headers: ['Code', 'Kind', 'Quantity'], rows, textCells });
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(<MemoryRouter><ImportWizard descriptor={descriptor} onClose={onClose} {...props} /></MemoryRouter>);
  await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), new File(['x'], 'items.xlsx'));
  await screen.findByText('Review before importing');
  return { user, onClose };
}
const filter = (name: RegExp) => within(screen.getByRole('group', { name: 'Show rows' })).getByRole('button', { name });
const bodyRows = () => screen.getAllByRole('row').slice(1).map((row) => row.textContent ?? '');

describe('ImportWizard with serverRows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    failedFile.mockResolvedValue(new ArrayBuffer(0));
  });

  it('shows every row with its case, refused first, with the row number of the file and the reason as text', async () => {
    const d = makeDescriptor();
    await openPreview(d);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
    expect(screen.getByText('items.xlsx · 6 rows · Nothing is saved yet')).toBeInTheDocument();
    const rows = bodyRows();
    expect(rows.map((text) => text.match(/^\d+/)?.[0])).toEqual(['2', '7', '3', '4', '5', '6']);
    expect(rows[0]).toMatch(/Refused.*X-9.*Code X-9 is not in the list/);
    expect(rows[1]).toMatch(/Refused.*Code is required\./);
    expect(rows[2]).toMatch(/Changed.*Name of P-1.*P-1.*1 ends on 30 Nov/);
    expect(rows[3]).toMatch(/New.*Name of P-2.*Basic.*standard.*First value/);
    expect(rows[5]).toMatch(/Unchanged.*Already saved/);
    expect(screen.getByRole('columnheader', { name: /what happens/i })).toBeInTheDocument();
    expect(d.serverRows.save).not.toHaveBeenCalled();
  });

  it('keeps "What happens" in view when the columns of the import are wider than the window', async () => {
    await openPreview(makeDescriptor());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
    expect(screen.getByRole('columnheader', { name: /What happens/ })).toHaveAttribute('data-pinned', 'end');
  });

  it('gives each column a key that is valid in the name of its CSS width', async () => {
    await openPreview(makeDescriptor());
    const keys = screen.getAllByRole('columnheader').map((header) => header.dataset.colKey);
    expect(keys).toHaveLength(6);
    keys.forEach((key) => expect(key).toMatch(/^[\w-]+$/));
  });

  it('filters by case; a count of zero stays visible and inactive', async () => {
    const { user } = await openPreview(makeDescriptor(), { rows: ROWS.slice(0, 4) });
    await waitFor(() => expect(filter(/^All 4$/)).toHaveAttribute('aria-pressed', 'true'));
    expect(filter(/^Unchanged 0$/)).toBeDisabled();
    await user.click(filter(/^New 2$/));
    expect(bodyRows()).toHaveLength(2);
    expect(filter(/^New 2$/)).toHaveAttribute('aria-pressed', 'true');
    await user.click(filter(/^Refused 1$/));
    expect(bodyRows()).toHaveLength(1);
  });

  it('holds the frame and gives the reason while the check runs', async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    await openPreview(makeDescriptor({ batchSize: 50, check: async (rows) => { await gate; return decide(rows); } }));
    const confirm = screen.getByRole('button', { name: 'Save' });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription('Checking the rows…');
    expect(document.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it('a failed check offers Try again and saves nothing', async () => {
    const d = makeDescriptor({ check: vi.fn(decide).mockRejectedValueOnce(new TypeError('Failed to fetch')) });
    const { user } = await openPreview(d);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(retry);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
    expect(d.serverRows.save).not.toHaveBeenCalled();
  });

  it('is inactive with its reason when no row adds or changes anything', async () => {
    await openPreview(makeDescriptor(), { rows: [ROWS[0], ROWS[4]] });
    await screen.findByText('Already saved');
    const confirm = screen.getByRole('button', { name: 'Save 0 items' });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription('No row is new or changed.');
  });

  it('Choose the file again goes back to the first step', async () => {
    const { user } = await openPreview(makeDescriptor());
    await user.click(screen.getByRole('button', { name: 'Choose the file again' }));
    expect(screen.getByLabelText(/choose an \.xlsx file/i)).toBeInTheDocument();
  });

  it('Download refused rows gives the original cells and the reasons', async () => {
    const { user } = await openPreview(makeDescriptor(), { rows: [['X-9', 'A', '1.250'], ['P-1', 'A', '2']], textCells: [[true, true, true], [true, true, true]] });
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(/choose how to read the numbers/i);
    await user.selectOptions(screen.getByLabelText(/1\.250 in this file means/i), 'thousands');
    await user.click(await screen.findByRole('button', { name: 'Download refused rows' }));
    expect(failedFile).toHaveBeenCalledWith(expect.objectContaining({
      headers: ['Code', 'Kind', 'Quantity'],
      rows: [['X-9', 'A', '1.250'], ['P-1', 'A', '2']],
      failed: [{ index: 0, reason: 'Code X-9 is not in the list' }],
      skipped: [],
    }));
  });

  it('saves, then counts the four cases with the labels of the import and gives the refused rows as a file', async () => {
    const save = vi.fn(async (rows: ServerRow[]): Promise<RowOutcome[]> => (rows[0].cells.code === 'P-3' ? [{ index: rows[0].index, case: 'refused', effect: 'Closed meanwhile' }] : decide(rows)));
    const onImportComplete = vi.fn();
    const { user, onClose } = await openPreview(makeDescriptor({ save }), { props: { onImportComplete } });
    await user.click(await screen.findByRole('button', { name: 'Save 3 items' }));
    expect(await screen.findByRole('heading', { name: 'Some lines were not imported' })).toBeInTheDocument();
    const value = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect([value('New items saved'), value('Items replaced'), value('Items left as they were'), value('Items refused')]).toEqual(['1', '1', '1', '3']);
    await user.click(screen.getByRole('button', { name: 'Download 3 refused rows' }));
    expect(failedFile.mock.calls[0][0].failed).toEqual([
      { index: 0, reason: 'Code X-9 is not in the list' }, { index: 3, reason: 'Closed meanwhile' }, { index: 5, reason: 'Code is required.' },
    ]);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledWith(true);
    expect(onImportComplete).not.toHaveBeenCalled();
  });

  it('reports a complete import once when nothing was refused', async () => {
    const onImportComplete = vi.fn();
    const { user } = await openPreview(makeDescriptor(), { rows: ROWS.slice(1, 5), props: { onImportComplete } });
    await user.click(await screen.findByRole('button', { name: 'Save 3 items' }));
    expect(await screen.findByRole('heading', { name: 'Import complete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /download/i })).toBeNull();
    expect(onImportComplete).toHaveBeenCalledTimes(1);
  });

  it('a lost connection says how many rows are saved and continues with the rest', async () => {
    const save = vi.fn(decide).mockImplementationOnce(decide).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user } = await openPreview(makeDescriptor({ save }));
    await user.click(await screen.findByRole('button', { name: 'Save 3 items' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('1 of 3 rows saved');
    expect(screen.getByRole('alert')).toHaveTextContent(/connection was lost/i);
    await user.click(screen.getByRole('button', { name: 'Continue the import' }));
    await screen.findByText('New items saved');
    expect(save).toHaveBeenCalledTimes(4);
  });

  it('closing an interrupted import asks first, and then tells the page that records changed', async () => {
    const save = vi.fn(decide).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user, onClose } = await openPreview(makeDescriptor({ save }));
    await user.click(await screen.findByRole('button', { name: 'Save 3 items' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Keep importing' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Leave' }));
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it('closing the preview asks first', async () => {
    const { user, onClose } = await openPreview(makeDescriptor());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it('an answer with an unknown case is a failed check, not a broken page', async () => {
    const check = vi.fn(decide).mockImplementationOnce(async (rows) => rows.map(({ index }) => ({ index, case: 'Refused' as string as RowCase, effect: '' })));
    const { user } = await openPreview(makeDescriptor({ batchSize: 50, check }));
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
  });

  it('a field may be called row, status or effect', async () => {
    const d = makeDescriptor();
    await openPreview({ ...d, fields: d.fields.map((f) => (f.key === 'kind' ? { ...f, key: 'status' as string as typeof f.key } : f)) });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 items' })).toBeEnabled());
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Row', 'Status', 'Code', 'Kind', 'Quantity', 'What happens']);
  });

  it('keeps the rows out of session recordings', async () => {
    await openPreview(makeDescriptor());
    expect((await screen.findByText('Code X-9 is not in the list')).closest('[data-ph-mask="true"]')).not.toBeNull();
  });

  it('continues after two lost connections and counts each row once', async () => {
    const save = vi.fn(decide).mockRejectedValueOnce(new TypeError('Failed to fetch')).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user } = await openPreview(makeDescriptor({ save }));
    await user.click(await screen.findByRole('button', { name: 'Save 3 items' }));
    await user.click(await screen.findByRole('button', { name: 'Continue the import' }));
    await user.click(await screen.findByRole('button', { name: 'Continue the import' }));
    expect((await screen.findByText('New items saved', { selector: 'dt' })).nextElementSibling).toHaveTextContent('2');
    expect(save).toHaveBeenCalledTimes(5);
  });
});

it('finishes an import with no new rows when the descriptor allows it', async () => {
  const save = vi.fn(async (rows: ServerRow[]) => rows.map((r) => ({ index: r.index, case: 'unchanged' as const, effect: 'Already saved' })));
  const d = makeDescriptor({ finishWithoutChanges: true, check: async (rows) => rows.map((r) => ({ index: r.index, case: 'unchanged', effect: 'Already saved' })), save });
  const { user } = await openPreview(d, { rows: [['P-4', 'A', '5']] });
  const button = await screen.findByRole('button', { name: 'Save 0 items' });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  await waitFor(() => expect(save).toHaveBeenCalledWith([]));
});
