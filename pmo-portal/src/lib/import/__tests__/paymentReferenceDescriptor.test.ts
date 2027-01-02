import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import en from '@/public/locales/en/paymentRequestsImport.json';
import id from '@/public/locales/id/paymentRequestsImport.json';
import type { AccountingReferenceImportOutcome } from '@/src/lib/paymentRequests/contract';
import { autoMap } from '../autoMap';
import { makePaymentReferenceImportDescriptor } from '../paymentReferenceDescriptor';
import { rowToCells } from '../validateRows';

const calls = { importPreview: vi.fn(), importSave: vi.fn() };
const make = (lng: 'en' | 'id' = 'en') => {
  const i18n = i18next.createInstance();
  void i18n.init({ lng, initAsync: false, interpolation: { escapeValue: false }, resources: { en: { paymentRequestsImport: en }, id: { paymentRequestsImport: id } } });
  return makePaymentReferenceImportDescriptor(calls, i18n.t);
};
const row = (index: number, requestNumber: string, reference: string, entity = '') => ({ index, cells: { requestNumber, reference, entity } });
const answers = (...list: [number, string, string | null][]) => calls.importPreview.mockResolvedValue(list.map(([n, kind, reason]) => ({ n, case: kind, reason }) as AccountingReferenceImportOutcome));

beforeEach(() => vi.clearAllMocks());

describe('import of accounting references', () => {
  it('reads English and Indonesian column names, and requires the number and the reference', () => {
    for (const d of [make(), make('id')]) {
      expect(d.fields.filter((f) => f.required).map((f) => f.key)).toEqual(['requestNumber', 'reference']);
      for (const headers of [['request_number', 'accounting_reference', 'entity'], ['Request number', 'Accounting reference', 'Kind'], ['Nomor permintaan', 'Referensi akuntansi', 'Jenis']]) {
        expect(autoMap(headers, d.fields)).toEqual({ requestNumber: 0, reference: 1, entity: 2 });
      }
    }
  });

  it('sends each row with its row number in the file, and a blank cell as no value', async () => {
    answers([2, 'new', null], [5, 'new', null]);
    await make().serverRows!.check([row(0, ' PP-0001 ', ' A-1 ', ' Bill '), row(3, 'PP-0002', 'A-2')]);
    expect(calls.importPreview).toHaveBeenCalledWith([
      { n: 2, request_number: 'PP-0001', accounting_reference: 'A-1', entity: 'Bill' }, { n: 5, request_number: 'PP-0002', accounting_reference: 'A-2', entity: null },
    ]);
  });

  it('keeps the rows of one number and kind in one call', () => {
    const { groupOf, batchSize } = make().serverRows!;
    expect(groupOf({ requestNumber: 'PP-1', entity: '' })).toBe(groupOf({ requestNumber: ' pp-1', entity: 'Request' }));
    expect(groupOf({ requestNumber: 'PP-1', entity: 'bill' })).not.toBe(groupOf({ requestNumber: 'PP-1', entity: '' }));
    expect(batchSize).toBeLessThanOrEqual(500);
  });

  it('says what happens to each row, in both languages', async () => {
    const sent = [row(0, 'PP-1', 'A-1'), row(1, 'PP-2', 'A-2', 'bill'), row(2, 'PP-3', 'A-3', 'payment'), row(3, 'PP-9', 'A-4'), row(4, 'PP-4', ''), row(5, 'PP-5', 'A-5', 'receivable'), row(6, 'PP-1', 'A-6', 'request'),
      row(7, 'PP-6', 'x'.repeat(61)), row(8, 'PP-7', 'A-7', 'bill'), row(9, 'PP-8', 'A-8')];
    answers([2, 'new', null], [3, 'changed', null], [4, 'unchanged', null], [5, 'refused', 'number_unknown'], [6, 'refused', 'reference_blank'], [7, 'refused', 'entity_unknown'], [8, 'refused', 'repeated_in_file'],
      [9, 'refused', 'reference_too_long'], [10, 'refused', 'entity_unknown'], [11, 'refused', 'a_later_reason']);
    const english = await make().serverRows!.check(sent);
    expect(english.map((r) => r.effect)).toEqual([
      'Adds the reference', 'Replaces the stored reference', 'Same as the stored reference', 'Request number does not exist', 'Reference is empty', 'Kind is not known. Enter request, bill or payment',
      'Same number and kind as row 2', 'The reference is too long. Use up to 60 characters.', 'This request has no single invoice or payment of this kind', 'This row cannot be saved',
    ]);
    expect(english.map((r) => r.index)).toEqual(sent.map((r) => r.index));
    const indonesian = await make('id').serverRows!.check(sent);
    expect(indonesian[6].effect).toBe('Nomor dan jenis sama dengan baris 2');
    expect(indonesian[0].display).toEqual({ entity: { text: 'Permintaan' } });
    expect(indonesian[4].display).toEqual({ entity: { text: 'Permintaan' }, reference: { text: 'kosong' } });
    expect(indonesian[5].display).toEqual({});
  });

  it('tells in the template that a part payment stands under its own number, and says when one record is there twice', async () => {
    for (const d of [make(), make('id')]) expect(d.fields.find((f) => String(f.key) === 'requestNumber')?.hint).toMatch(/payment number|nomor pembayaran/);
    answers([2, 'new', null], [3, 'refused', 'repeated_in_file']);
    const answer = await make().serverRows!.check([row(0, 'PP-1', 'A-1', 'payment'), row(1, 'PAY-1', 'A-2', 'payment')]);
    expect(answer[1].effect).toBe('Same record as another row in this file');
  });

  it('saves through the save function and names the count on the button', async () => {
    calls.importSave.mockResolvedValue([{ n: 2, case: 'new', reason: null }]);
    const d = make();
    expect(await d.serverRows!.save([row(0, 'PP-1', 'A-1')])).toEqual([{ index: 0, case: 'new', effect: 'Adds the reference', display: { entity: { text: 'Request' } } }]);
    expect(calls.importPreview).not.toHaveBeenCalled();
    expect([d.serverRows!.confirmLabel(1), d.serverRows!.confirmLabel(2), make('id').serverRows!.confirmLabel(2)]).toEqual(['Save 1 row', 'Save 2 rows', 'Simpan 2 baris']);
  });

  it('has an example that its own columns read', () => {
    const d = make();
    const keys = d.fields.map((f) => f.key);
    const cells = rowToCells(keys.map((key) => d.template!.example[key]), d.fields, Object.fromEntries(keys.map((key, i) => [key, i])));
    expect(d.toInput(cells)).toEqual({ n: 2, request_number: 'PP-0001', accounting_reference: 'ACC-2026-0001', entity: 'request' });
  });
});

it('allows 20,000 accounting reference rows', () => {
  expect(make().maxRows).toBe(20000);
});
