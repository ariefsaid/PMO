import type { TFunction } from 'i18next';
import type { PaymentHistoryImportOutcome, PaymentHistoryImportRow, PaymentRequestRepository } from '@/src/lib/paymentRequests/contract';
import { isValidCalendarDate } from '@/src/lib/export/cellType';
import { formatDay, parseNeutralMoneyInputAtScale } from '@/src/lib/format';
import type { ImportDescriptor, RowOutcome, ServerRow } from './types';
import { keyText, labelOf, makeField } from './importShared';
import { PAYMENT_IMPORT_MAX_ROWS } from './paymentReferenceDescriptor';

// second-upload: the database answers "unchanged" for a source row that is already loaded, and the wizard does not send that row to load it.
type Cells = Record<string, string>;

/** Small enough that an interrupted save keeps most of its progress. The database takes at most 500 rows in one call. */
const ROWS_PER_CALL = 200;

const CLOSED_WORDS = ['paid', 'lunas', 'rejected', 'ditolak', 'cancelled', 'dibatalkan'];
const OPEN_WORDS = ['open', 'menunggu'];
/** What a row becomes: a closed request is a read-only record and an open one is a draft. */
export const historyStateOf = (status: string | null): 'closed' | 'open' | null =>
  CLOSED_WORDS.includes(keyText(status)) ? 'closed' : OPEN_WORDS.includes(keyText(status)) ? 'open' : null;

const orNull = (raw: string | undefined) => (raw ?? '').trim() || null;
const listOf = (raw: string | undefined) => (raw ?? '').split('|').map((part) => part.trim()).filter(Boolean);
/** Plain decimal text. A cell that cannot be read with certainty goes as it is written, and the database refuses it. */
const amountText = (raw: string | undefined) => {
  const value = parseNeutralMoneyInputAtScale(raw ?? '', 2);
  return value === null ? orNull(raw) : String(value);
};

const toRow = ({ index, cells }: ServerRow): PaymentHistoryImportRow => ({
  n: index + 2, // the header is row 1
  source_row_id: orNull(cells.sourceRowId), request_number: orNull(cells.requestNumber), status: orNull(cells.status),
  requested_on: orNull(cells.requestedOn), decided_on: orNull(cells.decidedOn), paid_on: orNull(cells.paidOn),
  requester_name: orNull(cells.requesterName), approver_names: listOf(cells.approverNames),
  project_code: orNull(cells.projectCode), supplier_name: orNull(cells.supplierName),
  invoice_number: orNull(cells.invoiceNumber), invoice_date: orNull(cells.invoiceDate),
  amount: amountText(cells.amount), currency: orNull(cells.currency), tax_amount: amountText(cells.taxAmount),
  description: orNull(cells.description), document_links: listOf(cells.documentLinks),
});

/**
 * One import of one file. It outlives a change of language, so the batch id and what the preview said stay.
 * `rows` is every data row of the file as it is sent, also the rows that the preview refused.
 */
export interface HistoryImportSession {
  readonly batchId: string;
  readonly allowedHosts: readonly string[];
  rows: PaymentHistoryImportRow[];
  /** Row number to the row as the preview saw it, for each row that the person agreed to load. */
  toLoad: Map<number, string>;
  sent: Set<number>;
}
export const newHistoryImportSession = (allowedHosts: readonly string[], batchId: string = crypto.randomUUID()): HistoryImportSession =>
  ({ batchId, allowedHosts, rows: [], toLoad: new Map(), sent: new Set() });

/** The person agreed to load this row: the preview answered "new" and the row has not changed since. */
export const willLoad = (session: HistoryImportSession, row: PaymentHistoryImportRow) => session.toLoad.get(row.n) === JSON.stringify(row);

/** Longest text of each field. The database refuses a longer one. */
const LONGEST: Partial<Record<keyof PaymentHistoryImportRow, number>> = {
  source_row_id: 200, request_number: 60, requester_name: 200, supplier_name: 200, invoice_number: 100, description: 200, approver_names: 200, document_links: 2000,
};
const REQUIRED = ['source_row_id', 'request_number', 'status', 'requested_on', 'requester_name', 'supplier_name', 'amount', 'currency', 'description'] as const;
const DATES = ['requested_on', 'decided_on', 'paid_on', 'invoice_date'] as const;
const PLAIN_AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;

/** The words of the preview and of the result: the columns, why a row is not loaded and what a loaded row becomes. */
export function paymentHistoryWords(t?: TFunction, nextNumber?: string) {
  const L = labelOf(t);
  const fill = (key: string, english: string, values: Record<string, string | number>) => (t ? String(t(key, english, values)) : english);
  const label: Record<Exclude<keyof PaymentHistoryImportRow, 'n'>, string> = {
    source_row_id: L('paymentRequestsImport:history.field.sourceRowId', 'Source key'),
    request_number: L('paymentRequestsImport:history.field.requestNumber', 'Old number'),
    status: L('paymentRequestsImport:history.field.status', 'Status'),
    requested_on: L('paymentRequestsImport:history.field.requestedOn', 'Date requested'),
    decided_on: L('paymentRequestsImport:history.field.decidedOn', 'Date decided'),
    paid_on: L('paymentRequestsImport:history.field.paidOn', 'Date paid'),
    requester_name: L('paymentRequestsImport:history.field.requesterName', 'Requester'),
    approver_names: L('paymentRequestsImport:history.field.approverNames', 'Approvers'),
    project_code: L('paymentRequestsImport:history.field.projectCode', 'Project'),
    supplier_name: L('paymentRequestsImport:history.field.supplierName', 'Supplier'),
    invoice_number: L('paymentRequestsImport:history.field.invoiceNumber', 'Invoice number'),
    invoice_date: L('paymentRequestsImport:history.field.invoiceDate', 'Invoice date'),
    amount: L('paymentRequestsImport:history.field.amount', 'Amount'),
    currency: L('paymentRequestsImport:history.field.currency', 'Currency'),
    tax_amount: L('paymentRequestsImport:history.field.taxAmount', 'Tax'),
    description: L('paymentRequestsImport:history.field.description', 'Description'),
    document_links: L('paymentRequestsImport:history.field.documentLinks', 'Document links'),
  };

  const refusal = (reason: string | null, row: PaymentHistoryImportRow): string => {
    switch (reason) {
      case 'duplicate_in_file': return fill('paymentRequestsImport:history.refused.duplicate', 'Key {{key}} is in the file twice', { key: row.source_row_id ?? '' });
      case 'number_taken': return fill('paymentRequestsImport:history.refused.numberTaken', 'Number {{number}} is already used', { number: row.request_number ?? '' });
      case 'status_unknown': return L('paymentRequestsImport:history.refused.status', 'Status is not known. Use Paid, Rejected, Cancelled or Open');
      case 'date_unreadable': {
        const names = DATES.filter((key) => row[key] && !isValidCalendarDate(row[key]!)).map((key) => label[key]).join(', ');
        return fill('paymentRequestsImport:history.refused.date', 'Date cannot be read: {{fields}}. Write year-month-day, for example 2026-03-02', { fields: names });
      }
      case 'project_unknown': return fill('paymentRequestsImport:history.refused.project', 'Project code {{code}} does not exist', { code: row.project_code ?? '' });
      case 'amount_invalid': {
        const amount = row.amount ?? '';
        if (PLAIN_AMOUNT.test(amount) && Number(amount) > 0) return L('paymentRequestsImport:history.refused.tax', 'Tax is not a valid amount');
        return Number(amount) <= 0 ? L('paymentRequestsImport:history.refused.amountZero', 'Amount must be above 0') : L('paymentRequestsImport:history.refused.amount', 'Amount is not valid');
      }
      case 'currency_invalid': return L('paymentRequestsImport:history.refused.currency', 'Currency must be three letters, for example IDR');
      case 'required_blank': return fill('paymentRequestsImport:history.refused.blank', 'Required, but empty: {{fields}}', { fields: REQUIRED.filter((key) => !row[key]).map((key) => label[key]).join(', ') });
      case 'text_too_long': {
        const long = (Object.keys(LONGEST) as (keyof typeof label)[]).find((key) => [row[key] ?? ''].flat().some((text) => text.length > LONGEST[key]!));
        return fill('paymentRequestsImport:history.refused.long', 'Text is too long: {{field}}. Use up to {{max}} characters', { field: long ? label[long] : '', max: long ? LONGEST[long]! : 0 });
      }
      case 'already_entered': return fill('paymentRequestsImport:history.leftOut', 'Left out: invoice {{invoice}} of this supplier is already entered by hand', { invoice: row.invoice_number ?? '' });
      default: return L('paymentRequestsImport:refusedOther', 'This row cannot be saved');
    }
  };
  const effect = (outcome: PaymentHistoryImportOutcome['case'] | 'loaded', reason: string | null, row: PaymentHistoryImportRow, warning?: PaymentHistoryImportOutcome['warning']): string => {
    if (outcome === 'refused' || outcome === 'left_out') return refusal(reason, row);
    if (outcome === 'unchanged') return L('paymentRequestsImport:history.effect.unchanged', 'Already loaded');
    const becomes = historyStateOf(row.status) === 'open'
      ? L('paymentRequestsImport:history.effect.draft', 'Draft. A member must send it')
      : L('paymentRequestsImport:history.effect.record', 'History record. No cost, invoice or payment');
    if (warning !== 'number_ahead_of_counter') return becomes;
    return `${becomes}. ${nextNumber
      ? fill('paymentRequestsImport:history.effect.aheadOf', 'Number is above the next number ({{next}}). The automatic number does not move', { next: nextNumber })
      : L('paymentRequestsImport:history.effect.ahead', 'Number is above the next number. The automatic number does not move')}`;
  };
  return { label, effect, overhead: L('paymentRequestsImport:history.overhead', 'Overhead') };
}

/**
 * Import of earlier requests from another system. The database decides each row, at the preview and at the save. The rows that are not loaded
 * are sent too, after the last good row, because the stored result of the batch lists every row of the file and adds up the whole file.
 */
export function makePaymentHistoryImportDescriptor(
  session: HistoryImportSession, calls: Pick<PaymentRequestRepository, 'importPreview' | 'importSave'>, t?: TFunction, nextNumber?: string,
): ImportDescriptor<PaymentHistoryImportRow> {
  const L = labelOf(t);
  const { label, effect, overhead } = paymentHistoryWords(t, nextNumber);
  const answerTo = (rows: readonly PaymentHistoryImportRow[], answers: readonly PaymentHistoryImportOutcome[]): RowOutcome[] => {
    const byNumber = new Map(rows.map((row) => [row.n, row]));
    return answers.flatMap((answer) => {
      const row = byNumber.get(answer.n);
      // A row that is left out is not saved, so the wizard counts it with the refused rows. Its text says that it is left out.
      return row ? [{
        index: answer.n - 2, case: answer.case === 'left_out' ? 'refused' as const : answer.case, effect: effect(answer.case, answer.reason, row, answer.warning),
        ...(row.project_code ? {} : { display: { projectCode: { text: overhead } } }),
      }] : [];
    });
  };
  const agreed = (row: PaymentHistoryImportRow) => willLoad(session, row);

  const F = (key: string, name: keyof typeof label, aliases: string[], required: boolean, extra = {}) =>
    makeField<PaymentHistoryImportRow>(key, label[name], required, () => null, { aliases: [name, ...aliases], ...extra });
  const hidden = { hideInPreview: true };
  const day = { format: (raw: string) => (isValidCalendarDate(raw.trim()) ? formatDay(raw.trim()) : null) };
  return {
    entity: 'Payment request history',
    entityDisplay: L('paymentRequestsImport:history.entity', 'request history'),
    entityDisplayOne: L('paymentRequestsImport:history.entity', 'request history'),
    maxRows: PAYMENT_IMPORT_MAX_ROWS,
    allowCsv: true,
    template: {
      version: 1,
      example: {
        sourceRowId: 'H-0001', requestNumber: 'OLD-0001', status: 'Paid', requestedOn: '2026-03-02', decidedOn: '2026-03-04', paidOn: '2026-03-09', requesterName: 'Person One',
        approverNames: 'Person Two|Person Three', projectCode: '', supplierName: 'Supplier Alpha', invoiceNumber: 'INV-100', invoiceDate: '2026-02-27', amount: '12500000', currency: 'IDR',
        taxAmount: '1250000', description: 'Rental of lifting equipment', documentLinks: 'https://files.example.com/invoice.pdf|https://files.example.com/handover.pdf',
      },
    },
    fields: [
      F('sourceRowId', 'source_row_id', ['Source key', 'Kunci sumber'], true, { ...hidden, hint: L('paymentRequestsImport:history.hint.sourceRowId', 'The key of the row in the old system. It keeps a second import from adding the row again.') }),
      F('requestNumber', 'request_number', ['Old number', 'Nomor lama', 'Request number', 'Nomor permintaan'], true, { previewSize: 140 }),
      F('status', 'status', ['Status'], true, { previewSize: 120, hint: L('paymentRequestsImport:history.hint.status', 'Paid, Rejected, Cancelled or Open') }),
      F('requestedOn', 'requested_on', ['Date requested', 'Tanggal diajukan'], true, { previewSize: 120, ...day, hint: L('paymentRequestsImport:history.hint.date', 'Year-month-day, for example 2026-03-02') }),
      F('decidedOn', 'decided_on', ['Date decided', 'Tanggal diputuskan'], false, hidden),
      F('paidOn', 'paid_on', ['Date paid', 'Tanggal dibayar'], false, hidden),
      F('requesterName', 'requester_name', ['Requester', 'Pemohon'], true, hidden),
      F('approverNames', 'approver_names', ['Approvers', 'Penyetuju'], false, { ...hidden, hint: L('paymentRequestsImport:history.hint.list', 'Put | between two values') }),
      F('projectCode', 'project_code', ['Project', 'Proyek', 'Project code', 'Kode proyek'], false, { previewSize: 120, hint: L('paymentRequestsImport:history.hint.project', 'The project code. Blank means overhead.') }),
      F('supplierName', 'supplier_name', ['Supplier', 'Pemasok'], true, hidden),
      F('invoiceNumber', 'invoice_number', ['Invoice number', 'Nomor invoice'], false, hidden),
      F('invoiceDate', 'invoice_date', ['Invoice date', 'Tanggal invoice'], false, hidden),
      F('amount', 'amount', ['Amount', 'Jumlah'], true, { ...hidden, numeric: true }),
      F('currency', 'currency', ['Currency', 'Mata uang'], true, { ...hidden, hint: L('paymentRequestsImport:history.hint.currency', 'Three letters, for example IDR') }),
      F('taxAmount', 'tax_amount', ['Tax', 'Pajak'], false, { ...hidden, numeric: true }),
      F('description', 'description', ['Description', 'Keterangan'], true, hidden),
      F('documentLinks', 'document_links', ['Document links', 'Tautan dokumen'], false, { ...hidden, hint: L('paymentRequestsImport:history.hint.list', 'Put | between two values') }),
    ],
    serverRows: {
      finishWithoutChanges: true,
      batchSize: ROWS_PER_CALL,
      groupOf: (cells) => (cells.sourceRowId ?? '').trim(),
      check: async (sent) => {
        const rows = sent.map(toRow);
        const answers = await calls.importPreview(rows);
        const isNew = new Set(answers.filter((answer) => answer.case === 'new').map((answer) => answer.n));
        for (const row of rows) {
          if (isNew.has(row.n)) session.toLoad.set(row.n, JSON.stringify(row));
          else session.toLoad.delete(row.n);
        }
        return answerTo(rows, answers);
      },
      save: async (sent) => {
        const { batchId, allowedHosts } = session;
        const rows = sent.map(toRow);
        const saved = rows.length > 0 ? await calls.importSave({ rows, batchId, allowedHosts }) : { rows: [] };
        rows.forEach((row) => session.sent.add(row.n));
        // A repeated key is refused only when the good row with that key is stored first, so the other rows wait for the last call.
        if (session.rows.every((row) => !agreed(row) || session.sent.has(row.n))) {
          const others = session.rows.filter((row) => !agreed(row));
          for (let from = 0; from < others.length; from += ROWS_PER_CALL) {
            await calls.importSave({ rows: others.slice(from, from + ROWS_PER_CALL), batchId, allowedHosts });
          }
        }
        return answerTo(rows, saved.rows);
      },
      confirmLabel: (count) => (t ? t('paymentRequestsImport:history.save', { count, defaultValue_one: 'Load {{count}} row', defaultValue_other: 'Load {{count}} rows' }) : `Load ${count} rows`),
      resultLabels: {
        new: L('paymentRequestsImport:history.result.loaded', 'Loaded'),
        changed: L('paymentRequestsImport:history.result.changed', 'Changed'),
        unchanged: L('paymentRequestsImport:unchanged', 'Unchanged'),
        refused: L('paymentRequestsImport:history.result.refused', 'Refused or left out'),
      },
    },
    // The wizard gives every row of the file here, also a row whose amount it refuses itself.
    validateSheet: (rows: Cells[]) => {
      session.rows = rows.map((cells, index) => toRow({ index, cells }));
      return [];
    },
    // `serverRows` decides and saves, so the wizard calls neither of these.
    toInput: (cells) => toRow({ index: 0, cells }),
    create: async () => { throw new Error('Requests are loaded by the server rows.'); },
  };
}
