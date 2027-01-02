import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import en from '@/public/locales/en/paymentRequestsImport.json';
import id from '@/public/locales/id/paymentRequestsImport.json';
import type { PaymentHistoryImportOutcome, PaymentHistoryImportRow } from '@/src/lib/paymentRequests/contract';
import { autoMap } from '../autoMap';
import { makePaymentHistoryImportDescriptor, newHistoryImportSession, type HistoryImportSession } from '../paymentHistoryDescriptor';
import { readCsvGrid } from '../readCsvGrid';
import type { ServerRow } from '../types';
import { rowToCells } from '../validateRows';

const calls = { importPreview: vi.fn(), importSave: vi.fn() };
const make = (session: HistoryImportSession = newHistoryImportSession(['files.example.test'], 'batch-1'), lng: 'en' | 'id' = 'en', next: string | undefined = 'PP-0148') => {
  const i18n = i18next.createInstance();
  void i18n.init({ lng, initAsync: false, interpolation: { escapeValue: false }, resources: { en: { paymentRequestsImport: en }, id: { paymentRequestsImport: id } } });
  return makePaymentHistoryImportDescriptor(session, calls, i18n.t, next);
};

const grid = readCsvGrid(readFileSync(join(process.cwd(), 'src/lib/paymentRequests/__fixtures__/history-sample.csv'), 'utf8'));
const [headers, ...body] = grid.rows.map((cells) => cells.map((cell) => cell.text));
const sample = (d = make()): ServerRow[] => body.map((cells, index) => ({ index, cells: rowToCells(cells, d.fields, autoMap(headers, d.fields)) }));
/** What the database answers for the sample, with a project PRJ-A and PRJ-B, a request with the invoice of row 10 and the next number PP-0148. */
const SAMPLE_ANSWERS: [string, string | null, string | null][] = [
  ['new', null, null], ['new', null, null], ['new', null, null], ['new', null, null], ['refused', 'duplicate_in_file', null], ['refused', 'status_unknown', null], ['refused', 'project_unknown', null],
  ['refused', 'amount_invalid', null], ['left_out', 'already_entered', null], ['new', null, null], ['new', null, null], ['new', null, 'number_ahead_of_counter'],
];
const answerSample = (rows: readonly PaymentHistoryImportRow[]) => rows.map((row) => {
  const [kind, reason, warning] = SAMPLE_ANSWERS[row.n - 2];
  return { n: row.n, case: kind, reason, warning } as PaymentHistoryImportOutcome;
});
const save = ({ rows }: { rows: PaymentHistoryImportRow[] }) => Promise.resolve({ batch_id: 'batch-1', rows: answerSample(rows) });

beforeEach(() => {
  vi.resetAllMocks();
  calls.importPreview.mockImplementation((rows: PaymentHistoryImportRow[]) => Promise.resolve(answerSample(rows)));
  calls.importSave.mockImplementation(save);
});

describe('import of earlier requests: the file', () => {
  it('maps the 17 columns of the file by name and by their English and Indonesian labels', () => {
    for (const d of [make(), make(undefined, 'id')]) {
      const straight = Object.fromEntries(d.fields.map((f, i) => [f.key, i]));
      expect(d.fields).toHaveLength(17);
      expect(autoMap(headers, d.fields)).toEqual(straight);
      for (const words of [make(), make(undefined, 'id')]) expect(autoMap(words.fields.map((f) => f.label), d.fields)).toEqual(straight);
      expect(d.fields.filter((f) => f.required)).toHaveLength(9);
    }
  });

  it('sends a closed row with its lists, and an open row with empty values', async () => {
    await make().serverRows!.check(sample().slice(0, 2));
    const [closed, open] = calls.importPreview.mock.calls[0][0];
    expect(closed).toEqual({
      n: 2, source_row_id: 'H-0001', request_number: 'OLD-0001', status: 'Paid', requested_on: '2026-03-02', decided_on: '2026-03-04', paid_on: '2026-03-09', requester_name: 'Person One',
      approver_names: ['Person Two', 'Person Three'], project_code: 'PRJ-A', supplier_name: 'Supplier Alpha', invoice_number: 'INV-100', invoice_date: '2026-02-27', amount: '12500000', currency: 'IDR', tax_amount: '1250000',
      description: 'Rental of lifting equipment', document_links: ['https://files.example.test/OLD-0001/invoice.pdf', 'https://files.example.test/OLD-0001/handover.pdf'],
    });
    expect(open).toMatchObject({ n: 3, decided_on: null, project_code: null, invoice_number: null, tax_amount: null, approver_names: [], document_links: [] });
  });

  it.each([['12,500,000.50', '12500000.5'], ['2,500', '2,500'], ['0x10', '0x10'], ['', null], ['-5', '-5']])('sends the amount "%s" as %s', async (amount, sent) => {
    const [first] = sample();
    await make().serverRows!.check([{ ...first, cells: { ...first.cells, amount } }]);
    expect(calls.importPreview.mock.calls[0][0][0].amount).toBe(sent);
  });
});

describe('import of earlier requests: the preview', () => {
  it('says what each row of the sample becomes, and a left out row is not one of the rows to load', async () => {
    const rows = await make().serverRows!.check(sample());
    expect(rows.map((r) => [r.case, r.effect])).toEqual([
      ['new', 'History record. No cost, invoice or payment'], ['new', 'Draft. A member must send it'], ['new', 'History record. No cost, invoice or payment'], ['new', 'History record. No cost, invoice or payment'],
      ['refused', 'Key H-0001 is in the file twice'], ['refused', 'Status is not known. Use Paid, Rejected, Cancelled or Open'], ['refused', 'Project code PRJ-Z does not exist'], ['refused', 'Amount must be above 0'],
      ['refused', 'Left out: invoice INV-204 of this supplier is already entered by hand'], ['new', 'History record. No cost, invoice or payment'], ['new', 'History record. No cost, invoice or payment'],
      ['new', 'History record. No cost, invoice or payment. Number is above the next number (PP-0148). The automatic number does not move'],
    ]);
    expect(rows[1].display).toEqual({ projectCode: { text: 'Overhead' } });
    expect(rows[0].display).toBeUndefined();
    const indonesian = await make(undefined, 'id').serverRows!.check(sample());
    expect([indonesian[1].effect, indonesian[8].effect]).toEqual(['Draf. Anggota harus mengirimnya', 'Dilewati: invoice INV-204 dari supplier ini sudah dimasukkan manual']);
  });

  it.each([
    ['number_taken', {}, 'Number OLD-0001 is already used'],
    ['date_unreadable', { requestedOn: '2 March', paidOn: '2026-02-30' }, 'Date cannot be read: Date requested, Date paid. Write year-month-day, for example 2026-03-02'],
    ['amount_invalid', { amount: '12 crates' }, 'Amount is not valid'],
    ['amount_invalid', { taxAmount: 'ten' }, 'Tax is not a valid amount'],
    ['currency_invalid', { currency: 'Rp' }, 'Currency must be three letters, for example IDR'],
    ['required_blank', { supplierName: '', description: ' ' }, 'Required, but empty: Supplier, Description'],
    ['text_too_long', { requestNumber: 'x'.repeat(61) }, 'Text is too long: Old number. Use up to 60 characters'],
    ['text_too_long', { approverNames: `Person|${'y'.repeat(201)}` }, 'Text is too long: Approvers. Use up to 200 characters'],
    ['a_later_reason', {}, 'This row cannot be saved'],
  ])('explains %s', async (reason, cells, text) => {
    const [first] = sample();
    calls.importPreview.mockResolvedValue([{ n: 2, case: 'refused', reason, warning: null }]);
    const [row] = await make().serverRows!.check([{ ...first, cells: { ...first.cells, ...cells } }]);
    expect(row.effect).toBe(text);
  });

  it('warns about a number above the counter when the next number is not known', async () => {
    const rows = await make(undefined, 'en', '').serverRows!.check(sample());
    expect(rows[11].effect).toBe('History record. No cost, invoice or payment. Number is above the next number. The automatic number does not move');
  });

  it('shows a row that is loaded already as unchanged', async () => {
    calls.importPreview.mockResolvedValue([{ n: 2, case: 'unchanged', reason: null, warning: null }]);
    expect(await make().serverRows!.check(sample().slice(0, 1))).toEqual([{ index: 0, case: 'unchanged', effect: 'Already loaded' }]);
  });
});

describe('import of earlier requests: the save', () => {
  const numbers = () => calls.importSave.mock.calls.map(([input]) => input.rows.map((row: PaymentHistoryImportRow) => row.n));
  async function previewed(session = newHistoryImportSession(['files.example.test'], 'batch-1')) {
    const d = make(session);
    const rows = sample(d);
    d.validateSheet!(rows.map((row) => row.cells));
    await d.serverRows!.check(rows);
    return { d, good: rows.filter((_, i) => SAMPLE_ANSWERS[i][0] === 'new') };
  }

  it('sends the rows that are not loaded after the last good row, so a repeated key never takes the place of the good row', async () => {
    const { d, good } = await previewed();
    await d.serverRows!.save(good.slice(0, 4));
    expect(numbers()).toEqual([[2, 3, 4, 5]]);
    const last = await d.serverRows!.save(good.slice(4));
    expect(numbers()).toEqual([[2, 3, 4, 5], [11, 12, 13], [6, 7, 8, 9, 10]]);
    expect(last.map((row) => row.index)).toEqual([9, 10, 11]);
    for (const [input] of calls.importSave.mock.calls) expect(input).toMatchObject({ batchId: 'batch-1', allowedHosts: ['files.example.test'] });
  });

  it('sends the same rows again after a call that failed', async () => {
    const { d, good } = await previewed();
    calls.importSave.mockImplementationOnce(save).mockRejectedValueOnce(new Error('offline'));
    await expect(d.serverRows!.save(good)).rejects.toThrow('offline');
    await d.serverRows!.save(good);
    expect(numbers()).toEqual([[2, 3, 4, 5, 11, 12, 13], [6, 7, 8, 9, 10], [2, 3, 4, 5, 11, 12, 13], [6, 7, 8, 9, 10]]);
  });

  it('keeps the batch when the language changes, and takes a new one for the next file', async () => {
    const session = newHistoryImportSession(['files.example.test']);
    const { good } = await previewed(session);
    await make(session, 'id').serverRows!.save(good);
    expect(numbers()).toEqual([[2, 3, 4, 5, 11, 12, 13], [6, 7, 8, 9, 10]]);
    expect(newHistoryImportSession([]).batchId).not.toBe(session.batchId);
  });
});

it('stores every row of a history file with no new rows in the same batch', async () => {
  const session = newHistoryImportSession([], 'batch-repeat');
  const d = make(session);
  const rows = sample(d).slice(0, 2);
  d.validateSheet!(rows.map((row) => row.cells));
  calls.importPreview.mockResolvedValue(rows.map((row) => ({ n: row.index + 2, case: 'unchanged', reason: null, warning: null })));
  await d.serverRows!.check(rows);
  expect(d.serverRows!.finishWithoutChanges).toBe(true);
  await d.serverRows!.save([]);
  expect(calls.importSave).toHaveBeenCalledWith(expect.objectContaining({ batchId: 'batch-repeat', rows: expect.arrayContaining([expect.objectContaining({ n: 2 }), expect.objectContaining({ n: 3 })]) }));
});

it.each([
  ['date_unreadable', { requestedOn: 'bad date' }, 'Date cannot be read: Date requested. Write year-month-day, for example 2026-03-02', 'Tanggal tidak terbaca: Tanggal diajukan. Tulis tahun-bulan-hari, misalnya 2026-03-02'],
  ['amount_invalid', { amount: 'twelve' }, 'Amount is not valid', 'Jumlah tidak sah'],
])('explains %s in English and Indonesian', async (reason, cells, english, indonesian) => {
  calls.importPreview.mockResolvedValue([{ n: 2, case: 'refused', reason, warning: null }]);
  for (const [language, expected] of [['en', english], ['id', indonesian]] as const) {
    const d = make(undefined, language);
    const [first] = sample(d);
    expect((await d.serverRows!.check([{ ...first, cells: { ...first.cells, ...cells } }]))[0].effect).toBe(expected);
  }
});
