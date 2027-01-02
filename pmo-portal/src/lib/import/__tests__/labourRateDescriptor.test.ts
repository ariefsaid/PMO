import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const h = vi.hoisted(() => ({ check: vi.fn(), save: vi.fn() }));
vi.mock('@/src/lib/repositories/labourRateImport', () => ({ labourRateImportRepository: h }));
import { makeLabourRateImportDescriptor } from '../labourRateDescriptor';
import { autoMap } from '../autoMap';
import { parsePastedRows } from '../parsePaste';
import { rowToCells, validateRows } from '../validateRows';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { LabourRateImportAnswer } from '@/src/lib/db/labourRateImport';

const EN = ['Employee code', 'Rate per', 'Amount', 'Start date', 'Labour class', 'Overtime multiplier', 'Hours per day', 'Hours per month'];
const ID = ['Kode karyawan', 'Tarif per', 'Jumlah', 'Tanggal mulai', 'Kelas tenaga kerja', 'Pengali lembur', 'Jam per hari', 'Jam per bulan'];
const KEYS = ['code', 'basis', 'amount', 'start', 'class', 'overtime', 'dayHours', 'monthHours'];

const catalogue = (lng: string) => JSON.parse(readFileSync(join(process.cwd(), 'public/locales', lng, 'labourCost.json'), 'utf8'));
function make(lng: 'en' | 'id' = 'en') {
  setActiveLocale({ locale: lng, numberLocale: lng, timezone: 'UTC' });
  const i18n = i18next.createInstance();
  void i18n.init({ lng, initAsync: false, interpolation: { escapeValue: false }, resources: { [lng]: { labourCost: catalogue(lng) } } });
  return makeLabourRateImportDescriptor('IDR', i18n.t, (key) => (lng === 'id' && key === 'Engineer' ? 'Insinyur' : key));
}
const words = (text: string | undefined) => text?.replace(/\u00a0/g, ' ');
const errorsOf = (row: string[], lng: 'en' | 'id' = 'en') => {
  const d = make(lng);
  return validateRows([row], d.fields, autoMap(EN, d.fields))[0].errors;
};
const good = ['K-0001', 'hour', '34000', '2026-12-01', '', '', '', ''];
const but = (at: number, value: string) => good.map((cell, i) => (i === at ? value : cell));

const answer = (over: Partial<LabourRateImportAnswer> = {}): LabourRateImportAnswer => ({
  n: 2, case: 'new', reason: null, detail: {}, person: 'Sari Dewi', code: 'K-0001', class: 'Direct', used: [], ended: null, replaces: null, ...over,
});
async function outcome(over: Partial<LabourRateImportAnswer>, lng: 'en' | 'id' = 'en', row = good) {
  h.check.mockResolvedValue([answer(over)]);
  const d = make(lng);
  const [result] = await d.serverRows!.check([{ index: 0, cells: rowToCells(row, d.fields, autoMap(EN, d.fields)) }]);
  return { ...result, effect: words(result.effect) };
}

beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-24T05:00:00Z') }); });
afterEach(() => { vi.useRealTimers(); setActiveLocale({ locale: 'en', numberLocale: 'en', timezone: 'UTC' }); });

describe('import of labour rates: the file', () => {
  it('has the eight columns in order, the first four required, and reads English and Indonesian headers', () => {
    const d = make();
    expect(d.fields.map((f) => f.key)).toEqual(KEYS);
    expect(d.fields.filter((f) => f.required).map((f) => f.key)).toEqual(KEYS.slice(0, 4));
    for (const headers of [EN, ID]) expect(Object.values(autoMap(headers, d.fields))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const headers of [EN, ID]) expect(Object.values(autoMap(headers, make('id').fields))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('takes a file for 1,000 people', () => {
    const text = [EN, ...Array.from({ length: 1000 }, (_, i) => [`K-${i}`, 'hour', '34000', '2026-12-01', '', '', '', ''])].map((row) => row.join('\t')).join('\n');
    expect(parsePastedRows(text, make().maxRows).rows).toHaveLength(1000);
  });

  it.each(['en', 'id'] as const)('the example of the template is a valid row (%s)', (lng) => {
    const d = make(lng);
    expect(errorsOf(KEYS.map((key) => d.template!.example[key]), lng)).toEqual({});
  });

  it.each([
    ['hour', 'hourly'], ['day', 'daily'], ['month', 'monthly'], ['Hourly', 'hourly'], ['DAILY', 'daily'], ['monthly', 'monthly'],
    [' Jam ', 'hourly'], ['hari', 'daily'], ['Bulan', 'monthly'],
  ])('reads "%s" as %s', async (word, basis) => {
    expect(errorsOf(but(1, word))).toEqual({});
    await outcome({}, 'en', but(1, word));
    expect(h.check.mock.calls[0][0][0].basis).toBe(basis);
  });

  it('accepts a good row and the edges of each limit', () => {
    expect(errorsOf(good)).toEqual({});
    expect(errorsOf(['K-0001', 'month', '9800000.50', '2026-12-01', 'Direct', '5', '24', '744'])).toEqual({});
    expect(errorsOf(['K-0001', 'month', '1,250,000', '2026-12-01', 'Direct', '1', '1', '1'])).toEqual({});
  });

  it.each([
    [0, '', 'Code is missing'],
    [1, 'week', '"Rate per" must be hour, day or month'],
    [1, '', '"Rate per" must be hour, day or month'],
    [2, '4,2 jt?', 'Amount is not valid'],
    [2, '', 'Amount is not valid'],
    [2, '0', 'Amount is not valid'],
    [2, '-5', 'Amount is not valid'],
    [2, '12.345', 'Amount is not valid'],
    [2, '1000000000000', 'Amount is not valid'],
    [3, '', 'Start date is not valid'],
    [3, '01/12/2026', 'Start date is not valid'],
    [3, '2026-02-30', 'Start date is not valid'],
    [3, '46357', 'Start date is not valid'],
    [5, '0.9', 'Overtime multiplier must be from 1 to 5, with at most 2 decimals'],
    [5, '5.1', 'Overtime multiplier must be from 1 to 5, with at most 2 decimals'],
    [5, '1.255', 'Overtime multiplier must be from 1 to 5, with at most 2 decimals'],
    [5, 'x', 'Overtime multiplier must be from 1 to 5, with at most 2 decimals'],
    [6, '25', 'Hours per day must be from 1 to 24, with at most 2 decimals'],
    [7, '745', 'Hours per month must be from 1 to 744, with at most 2 decimals'],
  ])('refuses column %i with "%s"', (at, value, message) => {
    expect(Object.values(errorsOf(but(at, value)))).toEqual([message]);
  });

  it('an amount with two readings is refused, never guessed', () => {
    expect(Object.keys(errorsOf(but(2, '34,000')))).toEqual(['amount']);
  });
});

describe('import of labour rates: the rows', () => {
  it('sends the row number of the spreadsheet, exact text and null for an empty cell, and answers by index', async () => {
    h.check.mockResolvedValue([answer({ n: 131 })]);
    const d = make();
    const row = [' K-0001 ', 'Jam', '34,000.00', '2026-12-01', ' Direct ', '', '7.5', ''];
    const cells = rowToCells(row, d.fields, autoMap(EN, d.fields));
    const [result] = await d.serverRows!.check([{ index: 129, cells }]);
    expect(h.check).toHaveBeenCalledWith([{ n: 131, code: 'K-0001', basis: 'hourly', amount: '34000', start: '2026-12-01', class: 'Direct', overtime: null, day_hours: '7.5', month_hours: null }]);
    expect(result.index).toBe(129);
  });

  it('the save uses the same rows as the preview', async () => {
    h.check.mockResolvedValue([answer()]); h.save.mockResolvedValue([answer()]);
    const d = make();
    const rows = [{ index: 0, cells: rowToCells(good, d.fields, autoMap(EN, d.fields)) }];
    await d.serverRows!.check(rows);
    await d.serverRows!.save(rows);
    expect(h.save.mock.calls).toEqual(h.check.mock.calls);
  });

  it('refuses the other row of the same person and date when one of the two cannot be read', () => {
    const d = make();
    const check = (rows: string[][]) => validateRows(rows, d.fields, autoMap(EN, d.fields), d.validateRow, d.validateSheet).map((v) => v.errors);
    const bad = but(2, 'abc').map((cell, i) => (i === 0 ? ' k-0001 ' : cell));
    expect(check([good, but(0, 'K-0002'), bad])).toEqual([
      { start: 'Same person and date as row 4. Both rows are refused' }, {}, { amount: 'Amount is not valid' },
    ]);
    expect(check([but(3, '2027-01-01'), bad])[0]).toEqual({});
    // Two rows that can be read go to the database, which refuses both.
    expect(check([good, good])).toEqual([{}, {}]);
  });
  it('groups a person without regard to case and spaces, orders by start date, and allows two dates of one person', () => {
    const d = make();
    const cells = (code: string, start: string) => ({ code, start });
    expect(d.serverRows!.groupOf(cells(' k-0001 ', ''))).toBe(d.serverRows!.groupOf(cells('K-0001', '')));
    expect(d.serverRows!.orderOf!(cells('', ' 2026-12-01 '))).toBe('2026-12-01');
    expect(d.serverRows!.batchSize).toBeLessThanOrEqual(500);
    const rows = [good, but(3, '2027-01-01')];
    expect(validateRows(rows, d.fields, autoMap(EN, d.fields), d.validateRow, d.validateSheet).every((v) => v.valid)).toBe(true);
  });

  it('shows the looked-up name, the rate with its basis, the class and each standard value', async () => {
    const result = await outcome({ used: ['class', 'overtime', 'day_hours', 'month_hours'] });
    expect(words(result.display!.amount.text)).toMatch(/34,000 per hour$/);
    expect(result.display).toMatchObject({
      code: { text: 'Sari Dewi' }, class: { text: 'Direct', standard: true },
      overtime: { text: '1', standard: true }, dayHours: { text: '8', standard: true }, monthHours: { text: '173', standard: true },
    });
    const own = await outcome({ person: null, class: 'Direct' });
    expect(own.display).not.toHaveProperty('code');
    expect(own.display!.class).toEqual({ text: 'Direct', standard: false });
  });
});

describe('import of labour rates: what happens', () => {
  const ended = { amount: '35000', basis: 'hourly' as const, on: '2026-11-30' };
  it.each([
    [{ case: 'changed', ended }, /35,000 per hour ends 30 Nov$/, /35\.000 per jam berakhir 30 Nov$/],
    [{ case: 'new', replaces: { source: 'class', name: 'Direct' } }, 'Replaces the class rate Direct', 'Menggantikan tarif kelas Direct'],
    [{ case: 'new', replaces: { source: 'role', name: 'Engineer' } }, 'Replaces the role rate Engineer', 'Menggantikan tarif peran Insinyur'],
    [{ case: 'new' }, 'First rate', 'Tarif pertama'],
    [{ case: 'changed' }, 'Replaces the current rate', 'Menggantikan tarif saat ini'],
    [{ case: 'unchanged' }, 'Already saved', 'Sudah tersimpan'],
    [{ case: 'refused', reason: 'unknown_person', person: null, code: 'K-0315' }, 'Code K-0315 is not in the people list', 'Kode K-0315 tidak ada di daftar personel'],
    [{ case: 'refused', reason: 'vendor_worker' }, "This person works for a vendor. The vendor's bill is the cost", 'Orang ini bekerja untuk vendor. Tagihan vendor adalah biayanya'],
    [{ case: 'refused', reason: 'repeated_row', detail: { other: '131' } }, 'Same person and date as row 131. Both rows are refused', 'Orang dan tanggal sama dengan baris 131. Kedua baris ditolak'],
    [{ case: 'refused', reason: 'unknown_basis' }, '"Rate per" must be hour, day or month', '"Tarif per" harus jam, hari, atau bulan'],
    [{ case: 'refused', reason: 'bad_amount' }, 'Amount is not valid', 'Jumlah tidak valid'],
    [{ case: 'refused', reason: 'bad_start' }, 'Start date is not valid', 'Tanggal mulai tidak valid'],
    [{ case: 'refused', reason: 'class_missing' }, 'Class is not in the file or the people list', 'Kelas belum ada di file dan di daftar personel'],
    [{ case: 'refused', reason: 'class_unknown' }, 'Class "Guard" does not exist', 'Kelas "Guard" tidak ada'],
    [{ case: 'refused', reason: 'bad_overtime' }, 'Overtime multiplier must be from 1 to 5, with at most 2 decimals', 'Pengali lembur harus dari 1 sampai 5, dengan paling banyak 2 desimal'],
    [{ case: 'refused', reason: 'bad_day_hours' }, 'Hours per day must be from 1 to 24, with at most 2 decimals', 'Jam per hari harus dari 1 sampai 24, dengan paling banyak 2 desimal'],
    [{ case: 'refused', reason: 'bad_month_hours' }, 'Hours per month must be from 1 to 744, with at most 2 decimals', 'Jam per bulan harus dari 1 sampai 744, dengan paling banyak 2 desimal'],
    [{ case: 'refused', reason: 'settled_hours', detail: { priced_until: '2026-11-23', first_allowed: '2026-11-24' } }, 'Hours until 23 Nov already have a price. Earliest 24 Nov', 'Jam sampai 23 Nov sudah punya harga. Paling awal 24 Nov'],
    [{ case: 'refused', reason: 'something_new' }, 'This row cannot be saved', 'Baris ini tidak dapat disimpan'],
    [{ case: 'refused', reason: null }, 'This row cannot be saved', 'Baris ini tidak dapat disimpan'],
    [{ case: 'refused', reason: 'constructor' }, 'This row cannot be saved', 'Baris ini tidak dapat disimpan'],
  ] as [Partial<LabourRateImportAnswer>, string | RegExp, string | RegExp][])('%j', async (over, en, id) => {
    const row = but(4, 'Guard');
    for (const [lng, text] of [['en', en], ['id', id]] as const) {
      const { effect } = await outcome(over, lng, row);
      if (text instanceof RegExp) expect(effect).toMatch(text);
      else expect(effect).toBe(text);
    }
  });

  it('names the confirm and the results', () => {
    expect([make().serverRows!.confirmLabel(169), make().serverRows!.confirmLabel(1)]).toEqual(['Save 169 rates', 'Save 1 rate']);
    expect(make('id').serverRows!.confirmLabel(169)).toBe('Simpan 169 tarif');
    expect(make().serverRows!.resultLabels).toEqual({ new: 'New rates saved', changed: 'Rates replaced', unchanged: 'Unchanged', refused: 'Refused' });
    expect(make('id').serverRows!.resultLabels).toEqual({ new: 'Tarif baru disimpan', changed: 'Tarif diganti', unchanged: 'Tidak berubah', refused: 'Ditolak' });
  });
});
