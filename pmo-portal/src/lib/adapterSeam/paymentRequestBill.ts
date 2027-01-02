/**
 * The bill of an approved payment request, as a command to the ERP that owns supplier bills.
 *
 * A direct bill is built from the lines of its purchase. A request can be for a part of the purchase, so its bill has one line for the net
 * amount of the request. A request without an order names no ERP item, so that line names an expense account instead. The request id is the record id and the idempotency key of the command: a retry continues the same command and never
 * makes a second bill. The screen and the dispatch build the command with the same function; the dispatch builds it from the database.
 *
 * Pure, no I/O: the browser and the edge functions both import it.
 */
import { AdapterError, type PmoRecord } from './contract.ts';

type WithheldType = 'pph23' | 'pph4_2';

/** The answer of payment_request_erp_bill_facts (migration 3268). */
export interface PaymentRequestBillFacts {
  request_id: string;
  procurement_id: string | null;
  /** The column allows null for a draft. A bill without an amount is refused. */
  amount: number | null;
  tax_treatment: 'inclusive' | 'exclusive';
  tax_amount: number;
  withheld_type: WithheldType | null;
  withheld_amount: number;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string;
  description: string | null;
  /** The account of a request without an order. Only the database states it: the dispatch reads the facts again. */
  expense_account?: string | null;
}

export interface PaymentRequestBillTaxes {
  vatAmount: number;
  withheldAmount: number;
  pphType: WithheldType | null;
  /** The taxes of the Odoo directory that give these amounts. ERPNext does not read them. */
  taxIds?: string[];
}

/** The amount-bearing form of a `purchase-invoice` create. */
export interface PaymentRequestBillCommand {
  erp_doc_kind: 'purchase-invoice';
  paymentRequestId: string;
  procurementId: string;
  /** The net amount of the request: without VAT, before the withheld tax. */
  amount: number;
  currency: string;
  taxAmounts: PaymentRequestBillTaxes;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  description: string | null;
  /** The one line names this account and no item. */
  expenseAccount?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function refuse(what: string): never {
  throw new AdapterError('commit-rejected', `payment request bill: ${what}`);
}

/** A money figure of at most two decimals, in whole cents. */
function cents(value: unknown, what: string): number {
  if (typeof value !== 'number' || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) refuse(`${what} is not an amount`);
  return Math.round(value * 100);
}
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** True as soon as a record names a request. A damaged name is then refused; it never falls back to a direct bill. */
export const isPaymentRequestBill = (record: Record<string, unknown>): boolean => record.paymentRequestId !== undefined && record.paymentRequestId !== null;

/** Check a request bill and return exactly its own fields. */
export function parsePaymentRequestBill(record: Record<string, unknown>): PaymentRequestBillCommand {
  const { paymentRequestId, procurementId, currency } = record;
  if (record.erp_doc_kind !== 'purchase-invoice') refuse('it is not a supplier bill');
  if (typeof paymentRequestId !== 'string' || !UUID.test(paymentRequestId)) refuse('the request id is not valid');
  if (typeof procurementId !== 'string' || !UUID.test(procurementId)) refuse('the request has no purchase');
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) refuse('the currency is not valid');
  const net = cents(record.amount, 'the amount');
  const taxes = (record.taxAmounts ?? {}) as Record<string, unknown>;
  cents(taxes.vatAmount, 'the VAT');
  const withheld = cents(taxes.withheldAmount, 'the withheld tax');
  const pphType = taxes.pphType;
  if (net <= 0) refuse('the amount without tax must be above zero');
  if (withheld > net) refuse('the withheld tax is above the amount without tax');
  if (pphType !== null && pphType !== 'pph23' && pphType !== 'pph4_2') refuse('the withheld tax type is not valid');
  if (withheld > 0 && pphType === null) refuse('the withheld tax has no type');
  const taxIds = taxes.taxIds;
  if (taxIds !== undefined && !(Array.isArray(taxIds) && taxIds.every((id) => typeof id === 'string' && /^\d+$/.test(id)))) refuse('a chosen tax is not valid');
  const description = text(record.description);
  const expenseAccount = text(record.expenseAccount);
  if (record.expenseAccount !== undefined && !(expenseAccount && description)) refuse('a line without an item needs an account and a text');
  return {
    erp_doc_kind: 'purchase-invoice', paymentRequestId, procurementId, amount: net / 100, currency,
    taxAmounts: {
      vatAmount: taxes.vatAmount as number, withheldAmount: taxes.withheldAmount as number, pphType: withheld > 0 ? pphType as WithheldType : null,
      ...(taxIds === undefined ? {} : { taxIds: taxIds as string[] }),
    },
    invoiceNumber: text(record.invoiceNumber), invoiceDate: text(record.invoiceDate), description, ...(expenseAccount ? { expenseAccount } : {}),
  };
}

/** The command for the facts of a request. The amount of the request includes the VAT or not; the command always carries the net amount. */
export function paymentRequestBillCommand(facts: PaymentRequestBillFacts, taxIds?: string[]): PaymentRequestBillCommand {
  if (facts.tax_treatment !== 'inclusive' && facts.tax_treatment !== 'exclusive') refuse('the tax treatment is not valid');
  const amount = cents(facts.amount, 'the amount');
  const vat = cents(facts.tax_amount, 'the VAT');
  if (facts.tax_treatment === 'inclusive' && vat >= amount) refuse('the amount without tax must be above zero');
  return parsePaymentRequestBill({
    erp_doc_kind: 'purchase-invoice', paymentRequestId: facts.request_id, procurementId: facts.procurement_id,
    amount: (facts.tax_treatment === 'inclusive' ? amount - vat : amount) / 100, currency: facts.currency,
    taxAmounts: { vatAmount: facts.tax_amount, withheldAmount: facts.withheld_amount, pphType: facts.withheld_type, ...(taxIds ? { taxIds } : {}) },
    invoiceNumber: facts.invoice_number, invoiceDate: facts.invoice_date, description: facts.description,
    ...(facts.expense_account == null ? {} : { expenseAccount: facts.expense_account }),
  });
}

/** How each ERP takes the tax of a request bill: the amounts themselves, or the ids of taxes in its own directory. */
const BILL_TAXES: Readonly<Record<string, 'amounts' | 'directory-ids'>> = { erpnext: 'amounts', odoo: 'directory-ids' };
export const billTaxesAreDirectoryIds = (tier: string): boolean => BILL_TAXES[tier] === 'directory-ids';

/**
 * The same command with the field names that the resolvers of one ERP read. ERPNext takes the amounts; Odoo takes tax ids, and refuses a bill
 * that carries an amount field. An Odoo bill without a tax says so, or the default taxes of the organisation would be added.
 */
export function paymentRequestBillForTier(command: PaymentRequestBillCommand, tier: string): PaymentRequestBillCommand & Omit<PmoRecord, 'id'> {
  const { vatAmount, withheldAmount, pphType, taxIds } = command.taxAmounts;
  const noTax = vatAmount === 0 && withheldAmount === 0;
  return {
    ...command,
    ...(command.invoiceNumber ? { referenceNumber: command.invoiceNumber } : {}),
    ...(billTaxesAreDirectoryIds(tier) ? { ...(taxIds || noTax ? { taxIds: taxIds ?? [] } : {}) } : { vatAmount, withheldAmount, pphType }),
  };
}

/** The net amount, and the total the ERP document must have: net plus VAT minus the withheld tax. */
export function requestBillTotals(command: PaymentRequestBillCommand): { net: string; total: string } {
  const net = Math.round(command.amount * 100);
  const total = net + Math.round(command.taxAmounts.vatAmount * 100) - Math.round(command.taxAmounts.withheldAmount * 100);
  return { net: (net / 100).toFixed(2), total: (total / 100).toFixed(2) };
}

/**
 * The one line of a request bill, in place of the lines of the purchase. The only line of a purchase keeps its quantity, rate and order link when
 * it is worth exactly the net amount. Otherwise the line is one piece at the net amount without an order link, because a linked line with
 * another rate or quantity would state a delivery that did not happen.
 */
export function oneBillLine<T extends { rate?: unknown }>(lines: readonly T[], net: number, quantityField: keyof T & string, linkFields: readonly (keyof T & string)[]): T {
  const [first] = lines;
  if (!first) refuse('the purchase has no line');
  if (lines.length === 1 && Math.round(Number(first[quantityField]) * Number(first.rate) * 100) === Math.round(net * 100)) return first;
  const line = { ...first, [quantityField]: 1, rate: net };
  for (const field of linkFields) delete line[field];
  return line;
}
