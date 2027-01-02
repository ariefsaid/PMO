import { formatMoneyInputValue, parseTypedMoneyAtScale } from '@/src/lib/format';
import { toCents } from '@/src/lib/moneyCents';
import type {
  BudgetCategory, PaymentRequestContext, PaymentRequestDetail, PaymentRequestDocKind, PaymentRequestFields, PaymentRequestHandling, PaymentRequestPurchaseFacts, TaxTreatment,
} from '@/src/lib/paymentRequests/contract';

/** The rules of the request form: what it holds, what it still misses, and what it saves. The server checks each rule again at the send. */

/** The choice "Overhead" of the project field. */
export const OVERHEAD = 'overhead';
/** The last choice of the supplier field. It opens the name field. */
export const NEW_SUPPLIER = 'new';

/** What the person typed. An amount is the text in the number format of the reader. */
export interface RequestValues {
  docKind: PaymentRequestDocKind | ''; project: string; supplierId: string; newSupplierName: string; budgetCategory: BudgetCategory | '';
  description: string; noNumber: boolean; invoiceNumber: string; noNumberKind: string; invoiceDate: string;
  amount: string; taxTreatment: TaxTreatment | ''; taxAmount: string; currency: string;
  channelId: string; wantedDate: string; handling: PaymentRequestHandling; handlingReason: string;
}
export type RequestField = keyof RequestValues;
/** The first thing that stops the send: a field, or the name of a required document without a file. */
export type MissingPart = { field: RequestField } | { document: string };
export type RequiredDocument = PaymentRequestContext['required_documents'][number];

export const emptyRequest = (currency: string): RequestValues => ({
  docKind: '', project: '', supplierId: '', newSupplierName: '', budgetCategory: '', description: '', noNumber: false, invoiceNumber: '', noNumberKind: '', invoiceDate: '',
  amount: '', taxTreatment: '', taxAmount: '', currency, channelId: '', wantedDate: '', handling: 'normal', handlingReason: '',
});

export const isNewSupplier = (v: Pick<RequestValues, 'supplierId'>): boolean => v.supplierId === NEW_SUPPLIER;

/** The facts of the purchase, over what the form holds. */
export const valuesOfPurchase = (v: RequestValues, p: PaymentRequestPurchaseFacts): RequestValues => ({
  ...v, project: p.project_id ?? OVERHEAD, supplierId: p.supplier_id ?? v.supplierId, currency: p.currency, channelId: p.payment_channel_id ?? '', budgetCategory: p.budget_category ?? v.budgetCategory,
});

const money = (n: number | null): string => (n === null ? '' : formatMoneyInputValue(n));

/** A saved draft or a returned request as the form holds it. The server keeps a tax amount of 0 for a draft that has none yet. */
export const valuesOfRequest = (r: PaymentRequestDetail['request']): RequestValues => ({
  docKind: r.doc_kind ?? '', project: r.project_id ?? (r.procurement_id || r.status === 'returned' ? OVERHEAD : ''), supplierId: r.supplier_id ?? (r.new_supplier_name ? NEW_SUPPLIER : ''),
  newSupplierName: r.new_supplier_name ?? '', budgetCategory: r.budget_category ?? '', description: r.description ?? '', noNumber: r.no_number_kind !== null,
  invoiceNumber: r.invoice_number ?? '', noNumberKind: r.no_number_kind ?? '', invoiceDate: r.invoice_date ?? '', amount: money(r.amount), taxTreatment: r.tax_treatment ?? '',
  taxAmount: r.tax_treatment === null && r.tax_amount === 0 ? '' : money(r.tax_amount), currency: r.currency ?? '', channelId: r.payment_channel_id ?? '', wantedDate: r.wanted_payment_date ?? '',
  handling: r.handling, handlingReason: r.handling_reason ?? '',
});

const amountOf = (text: string): number | null => parseTypedMoneyAtScale(text);
/** Whether a typed amount is a number with at most two decimals. */
export const isAmount = (text: string): boolean => amountOf(text) !== null;

/** What the supplier's document asks for, tax included. Null while the amount is not readable. */
export function invoiceTotal(v: Pick<RequestValues, 'amount' | 'taxTreatment' | 'taxAmount'>): number | null {
  const amount = amountOf(v.amount);
  if (amount === null) return null;
  return v.taxTreatment === 'exclusive' ? (toCents(amount) + toCents(amountOf(v.taxAmount) ?? 0)) / 100 : amount;
}

/** The documents that this request needs: those of its kind whose minimum amount is reached. */
export function applicableDocuments(all: readonly RequiredDocument[], v: Pick<RequestValues, 'docKind' | 'amount'>): RequiredDocument[] {
  const amount = amountOf(v.amount);
  return all.filter((d) => d.kind === v.docKind && (d.min_amount === null || (amount !== null && d.min_amount <= amount)));
}

/** The first missing part, in the order of the form. Null when the request can be sent. `filled` holds the ids of the documents with a file. */
export function firstMissing(
  v: RequestValues, { purchase, documents, filled }: { purchase: PaymentRequestPurchaseFacts | null; documents: readonly Pick<RequiredDocument, 'id' | 'name'>[]; filled: ReadonlySet<string> },
): MissingPart | null {
  const amount = amountOf(v.amount);
  const tax = amountOf(v.taxAmount);
  const blank = (text: string): boolean => text.trim() === '';
  const checks: [RequestField, boolean][] = [
    ['docKind', v.docKind === ''],
    ['project', !purchase && v.project === ''],
    ['supplierId', !purchase?.supplier_id && v.supplierId === ''],
    ['newSupplierName', isNewSupplier(v) && blank(v.newSupplierName)],
    ['budgetCategory', v.budgetCategory === ''],
    ['description', blank(v.description)],
    ['noNumberKind', v.noNumber && blank(v.noNumberKind)],
    ['invoiceNumber', !v.noNumber && blank(v.invoiceNumber)],
    ['invoiceDate', v.invoiceDate === ''],
    ['amount', amount === null || amount <= 0],
    ['taxTreatment', v.taxTreatment === ''],
    ['taxAmount', tax === null || tax < 0 || (v.taxTreatment === 'inclusive' && amount !== null && tax >= amount)],
  ];
  const field = checks.find(([, missing]) => missing)?.[0];
  if (field) return { field };
  const document = documents.find((d) => !filled.has(d.id));
  if (document) return { document: document.name };
  return v.handling !== 'normal' && blank(v.handlingReason) ? { field: 'handlingReason' } : null;
}

/** What is saved. A blank field is null, so a draft can be saved at any moment. */
export function fieldsOf(v: RequestValues, { purchase }: { purchase: Pick<PaymentRequestPurchaseFacts, 'id'> | null }): PaymentRequestFields {
  const text = (value: string): string | null => value.trim() || null;
  return {
    procurement_id: purchase?.id ?? null, project_id: v.project === OVERHEAD ? null : v.project || null,
    supplier_id: isNewSupplier(v) ? null : v.supplierId || null, new_supplier_name: isNewSupplier(v) ? text(v.newSupplierName) : null,
    doc_kind: v.docKind || null, invoice_number: v.noNumber ? null : text(v.invoiceNumber), no_number_kind: v.noNumber ? text(v.noNumberKind) : null, invoice_date: v.invoiceDate || null,
    amount: amountOf(v.amount), tax_treatment: v.taxTreatment || null, tax_amount: amountOf(v.taxAmount), currency: v.currency || null, budget_category: v.budgetCategory || null,
    payment_channel_id: v.channelId || null, description: text(v.description), wanted_payment_date: v.wantedDate || null,
    handling: v.handling, handling_reason: v.handling === 'normal' ? null : text(v.handlingReason),
  };
}
