import type { TFunction } from 'i18next';
import { TEXT_LIMITS, type AccountingReferenceImportOutcome, type AccountingReferenceImportRow, type AccountingReferenceRepository } from '@/src/lib/paymentRequests/contract';
import type { ImportDescriptor, RowOutcome, ServerRow } from './types';
import { keyText, labelOf, makeField } from './importShared';

// second-upload: the database answers "unchanged" for a reference that is already stored, and the wizard does not send that row.
export const PAYMENT_IMPORT_MAX_ROWS = 5000;
/** Small enough that an interrupted save keeps most of its progress. The database takes at most 500 rows in one call. */
const ROWS_PER_CALL = 200;
/** The words of the file for the record that takes the reference. They are the same in both languages. */
const KINDS = ['request', 'bill', 'payment'] as const;
type Kind = (typeof KINDS)[number];

const orNull = (raw: string | undefined) => (raw ?? '').trim() || null;
/** A blank kind is a request. Null is a word that the file may not use. */
const kindOf = (raw: string | null | undefined): Kind | null => KINDS.find((kind) => kind === (keyText(raw) || 'request')) ?? null;
const groupOf = (number: string | null | undefined, entity: string | null | undefined) => `${keyText(number)}|${keyText(entity) || 'request'}`;

const toRow = ({ index, cells }: ServerRow): AccountingReferenceImportRow => ({
  n: index + 2, // the header is row 1
  request_number: orNull(cells.requestNumber), accounting_reference: orNull(cells.reference), entity: orNull(cells.entity),
});

/** Import of accounting references by request number, or by payment number for a part payment. The database decides each row, at the preview and at the save. */
export function makePaymentReferenceImportDescriptor(
  calls: Pick<AccountingReferenceRepository, 'importPreview' | 'importSave'>, t?: TFunction,
): ImportDescriptor<AccountingReferenceImportRow> {
  const L = labelOf(t);
  const fill = (key: string, english: string, values: Record<string, string | number>) => (t ? String(t(key, english, values)) : english);
  const kindWord = (kind: Kind) => ({
    request: L('paymentRequestsImport:kind.request', 'Request'),
    bill: L('paymentRequestsImport:kind.bill', 'Invoice'),
    payment: L('paymentRequestsImport:kind.payment', 'Payment'),
  })[kind];

  const refusal = (reason: string | null, row: AccountingReferenceImportRow, sent: readonly AccountingReferenceImportRow[]): string => {
    switch (reason) {
      case 'number_unknown': return L('paymentRequestsImport:reference.refused.number', 'Request number does not exist');
      case 'reference_blank': return L('paymentRequestsImport:reference.refused.blank', 'Reference is empty');
      case 'reference_too_long': return fill('paymentRequestsImport:reference.tooLong', 'The reference is too long. Use up to {{max}} characters.', { max: TEXT_LIMITS.reference });
      case 'entity_unknown': return kindOf(row.entity)
        // A bill or a payment is found through its request, so a request with none or with several has no single record.
        ? L('paymentRequestsImport:reference.refused.noRecord', 'This request has no single invoice or payment of this kind')
        : L('paymentRequestsImport:reference.refused.kind', 'Kind is not known. Enter request, bill or payment');
      case 'repeated_in_file': {
        const first = sent.find((other) => groupOf(other.request_number, other.entity) === groupOf(row.request_number, row.entity));
        // A payment can stand in the file by its request and by its own number, so the two rows need not have one number.
        return first && first.n !== row.n ? fill('paymentRequestsImport:reference.refused.repeated', 'Same number and kind as row {{row}}', { row: first.n })
          : L('paymentRequestsImport:reference.refused.repeatedRecord', 'Same record as another row in this file');
      }
      default: return L('paymentRequestsImport:refusedOther', 'This row cannot be saved');
    }
  };
  const effect = (answer: AccountingReferenceImportOutcome, row: AccountingReferenceImportRow, sent: readonly AccountingReferenceImportRow[]): string => {
    if (answer.case === 'refused') return refusal(answer.reason, row, sent);
    if (answer.case === 'unchanged') return L('paymentRequestsImport:reference.effect.unchanged', 'Same as the stored reference');
    if (answer.case === 'changed') return L('paymentRequestsImport:reference.effect.changed', 'Replaces the stored reference');
    return L('paymentRequestsImport:reference.effect.new', 'Adds the reference');
  };
  const decide = (call: (rows: readonly AccountingReferenceImportRow[]) => Promise<AccountingReferenceImportOutcome[]>) => async (rows: ServerRow[]): Promise<RowOutcome[]> => {
    const sent = rows.map(toRow);
    const byNumber = new Map(sent.map((row) => [row.n, row]));
    return (await call(sent)).flatMap((answer) => {
      const row = byNumber.get(answer.n);
      if (!row) return [];
      const kind = kindOf(row.entity);
      return [{
        index: answer.n - 2, case: answer.case, effect: effect(answer, row, sent),
        display: {
          ...(row.accounting_reference ? {} : { reference: { text: L('paymentRequestsImport:empty', 'empty') } }),
          ...(kind ? { entity: { text: kindWord(kind) } } : {}),
        },
      }];
    });
  };

  const F = (key: string, label: string, aliases: string[], required: boolean, extra = {}) =>
    makeField<AccountingReferenceImportRow>(key, label, required, () => null, { aliases, ...extra });
  return {
    entity: 'Accounting references',
    entityDisplay: L('paymentRequestsImport:reference.entity', 'accounting references'),
    entityDisplayOne: L('paymentRequestsImport:reference.entityOne', 'accounting reference'),
    maxRows: PAYMENT_IMPORT_MAX_ROWS,
    template: { version: 1, example: { requestNumber: 'PP-0001', reference: 'ACC-2026-0001', entity: 'request' }, lists: { entity: [...KINDS] } },
    fields: [
      F('requestNumber', L('paymentRequestsImport:reference.field.number', 'Request number'), ['request_number', 'Request number', 'Nomor permintaan', 'No. permintaan'], true,
        { previewSize: 170, hint: L('paymentRequestsImport:reference.hint.number', 'A payment of a request with several payments: enter the payment number.') }),
      F('reference', L('paymentRequestsImport:reference.field.reference', 'Accounting reference'), ['accounting_reference', 'Accounting reference', 'Referensi akuntansi', 'Reference', 'Referensi'], true, { previewSize: 190 }),
      F('entity', L('paymentRequestsImport:reference.field.kind', 'Kind'), ['entity', 'Kind', 'Jenis', 'For', 'Untuk'], false,
        { previewSize: 120, hint: L('paymentRequestsImport:reference.hint.kind', 'request, bill or payment. Blank means request.') }),
    ],
    serverRows: {
      batchSize: ROWS_PER_CALL,
      groupOf: (cells) => groupOf(cells.requestNumber, cells.entity),
      check: decide(calls.importPreview),
      save: decide(calls.importSave),
      confirmLabel: (count) => (t ? t('paymentRequestsImport:reference.save', { count, defaultValue_one: 'Save {{count}} row', defaultValue_other: 'Save {{count}} rows' }) : `Save ${count} rows`),
      resultLabels: {
        new: L('paymentRequestsImport:reference.result.new', 'References added'),
        changed: L('paymentRequestsImport:reference.result.changed', 'References replaced'),
        unchanged: L('paymentRequestsImport:unchanged', 'Unchanged'),
        refused: L('paymentRequestsImport:refused', 'Refused'),
      },
    },
    // `serverRows` decides and saves, so the wizard calls neither of these.
    toInput: (cells) => toRow({ index: 0, cells }),
    create: async () => { throw new Error('References are saved by the server rows.'); },
  };
}
