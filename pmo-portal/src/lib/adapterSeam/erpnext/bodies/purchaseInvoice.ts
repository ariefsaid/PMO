/**
 * Purchase Invoice `toBody`/`fromDoc` — R9 §1 frozen. `toBody` sends exactly `{company, supplier, items:
 * [{item_code, qty, rate, purchase_order?, po_detail?, description?, project?}] (a payment request without an order: one line with an
 * `expense_account` and an `item_name` in place of the `item_code`), project?, bill_no?, bill_date?, taxes_and_charges?, taxes?}` (#520). `company` is the
 * binding's configured company, stated on the body so ERPNext cannot file the bill under the integration user's default company
 * (MR already sends it; the sweep's purchase mirror feed scopes to the same company). ERPNext server-defaults
 * `credit_to`, `posting_date`/`due_date`, and all totals (docs/spikes/2026-07-11-erpnext-pe-mandatory-fields.md §1). `fromDoc` mirrors the header
 * `grand_total`/`outstanding_amount` as the money ORACLE (ADR-0048) — never a Σ of the lines.
 */
import { AdapterError, type PmoRecord } from '../../contract.ts';
import { isPaymentRequestBill, oneBillLine, parsePaymentRequestBill } from '../../paymentRequestBill.ts';
import type { ErpCtx } from '../doctypeRegistry.ts';
import { mirrorMoney } from '../moneyShape.ts';
import { requireCompany, requireItems, type PmoLineItem } from './shared.ts';

/** #876: adds two `mirrorMoney` decimal strings (`-?\d+\.\d{2}`) exactly, in integer cents — never a float. */
function addMoney(a: string, b: string): string {
  const sum = BigInt(a.replace('.', '')) + BigInt(b.replace('.', ''));
  const abs = sum < 0n ? -sum : sum;
  return `${sum < 0n ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/**
 * #520/#876 — the exact condition under which `piToBody` sends tax fields: a chosen template sent with
 * its server-resolved rows, or the entered-amounts marker sent with its fixed `Actual` rows (empty
 * template). Its COMPLEMENT is the condition under which ERPNext applies the company's default
 * Purchase Taxes and Charges Template to the POST — so the #915 replay/amend gates read THIS predicate
 * and cannot drift from the body they guard.
 */
export function piBodyCarriesTaxes(rec: Record<string, unknown>): boolean {
  return (Array.isArray(rec.taxes) && rec.taxes.length > 0 && typeof rec.taxTemplate === 'string')
    || (rec.taxesFromAmounts === true && Array.isArray(rec.taxes) && typeof rec.taxTemplate !== 'string');
}

/** A line that names no ERP item: its text, and the account that takes the cost. */
interface AccountLine { item_name: string; description: string; qty: number; rate: number; expense_account: string }
const ITEM_NAME_LENGTH = 140; // the size of an ERPNext `Data` field; the description keeps the whole text

/** The bill of a payment request: one line for the net amount of the request, and its taxes stated, so ERPNext adds no default of its own. */
function paymentRequestLines(rec: PmoRecord): Array<PmoLineItem | AccountLine> {
  const request = parsePaymentRequestBill(rec);
  if (!piBodyCarriesTaxes(rec)) throw new AdapterError('commit-rejected', 'payment request bill: its taxes were not resolved');
  if (request.expenseAccount) {
    const description = request.description!; // parsed: an account line always has a text
    return [{ item_name: description.slice(0, ITEM_NAME_LENGTH), description, qty: 1, rate: request.amount, expense_account: request.expenseAccount }];
  }
  const line = oneBillLine(requireItems(rec, 'Purchase Invoice'), request.amount, 'qty', ['po_item_child_name']);
  return [request.description ? { ...line, description: request.description } : line];
}

export function piToBody(rec: PmoRecord, ctx: ErpCtx): unknown {
  const company = requireCompany(ctx.config, 'Purchase Invoice');
  const items = isPaymentRequestBill(rec) ? paymentRequestLines(rec) : requireItems(rec, 'Purchase Invoice');
  const reference = rec.referenceNumber ?? rec.reference_number;
  const date = rec.invoiceDate ?? rec.invoice_date;
  return {
    company,
    supplier: ctx.refs.supplier,
    ...(ctx.refs.project ? { project: ctx.refs.project } : {}),
    items: items.map((i) => ('expense_account' in i ? { ...i, ...(ctx.refs.project ? { project: ctx.refs.project } : {}) } : {
      item_code: i.item_code, qty: i.qty, rate: i.rate,
      // ERPNext marks the order (and its receipts) billed only from po_detail; purchase_order alone links nothing.
      ...(ctx.refs.po && i.po_item_child_name ? { purchase_order: ctx.refs.po, po_detail: i.po_item_child_name } : {}),
      ...(ctx.refs.project ? { project: ctx.refs.project } : {}),
      ...(i.description ? { description: i.description } : {}),
    })),
    ...(typeof reference === 'string' && reference.trim() ? { bill_no: reference.trim() } : {}),
    ...(typeof date === 'string' && date.trim() ? { bill_date: date.trim() } : {}),
    // The two sends are exactly `piBodyCarriesTaxes` (#520 chosen template with its rows; #876 slice 2
    // (DD-VWH-13) entered-amounts `Actual` rows with the explicit empty template — bench-proven (spike
    // addendum 2) to make ERPNext apply no template and no default; an empty table is a deliberate "no tax").
    ...(piBodyCarriesTaxes(rec) && typeof rec.taxTemplate === 'string'
      ? { taxes_and_charges: rec.taxTemplate, taxes: rec.taxes } : {}),
    ...(piBodyCarriesTaxes(rec) && typeof rec.taxTemplate !== 'string'
      ? { taxes_and_charges: '', taxes: rec.taxes } : {}),
  };
}

export function piFromDoc(doc: unknown): PmoRecord {
  const d = doc as Record<string, unknown>;
  const grandTotal = mirrorMoney(d.grand_total);
  const totalTaxes = mirrorMoney(d.total_taxes_and_charges);
  // #876 (DD-VWH-2, ADR-0082): with a withholding (Deduct) row ERPNext's grand_total is the NET payable and
  // total_taxes_and_charges is VAT − withheld. PMO keeps the GROSS bill in `amount` and VAT alone in `tax_amount`, adding
  // the header's own `taxes_and_charges_deducted` back — two figures ERPNext states, summed in cents (ADR-0048 holds:
  // nothing is computed from lines). Deducted 0 ⇒ byte-identical to the pre-#876 mirror. A payload that does not carry
  // the field leaves withholding UNKNOWN: today's figures and no `withheld_amount` key, so no writer can record a guess.
  const deducted = mirrorMoney(d.taxes_and_charges_deducted);
  const headerComplete = deducted !== null && grandTotal !== null && totalTaxes !== null;
  return {
    id: String(d.name),
    vi_number: String(d.name),
    // The vendor invoice date is distinct from the ERP ledger's posting date. Legacy docs may
    // carry only posting_date; preserve that fallback while preferring the actual bill_date.
    invoice_date: typeof d.bill_date === 'string' && d.bill_date.trim()
      ? d.bill_date
      : (d.posting_date as string | null) ?? null,
    reference_number: (d.bill_no as string | null) ?? null,
    amount: headerComplete ? addMoney(grandTotal, deducted) : grandTotal,
    erp_outstanding_amount: mirrorMoney(d.outstanding_amount),
    // #876: the doc's own currency (as siFromDoc, OD-CR-5) — the mirror states it, never the org default.
    currency: (d.currency as string | null) ?? null,
    // #505 / DD-XING-4: the header tax facts. `tax_rate` is deliberately NOT derived (the per-rate breakdown lives on
    // the `taxes` CHILD table the list endpoint cannot return).
    tax_amount: headerComplete ? addMoney(totalTaxes, deducted) : totalTaxes,
    ...(headerComplete ? { withheld_amount: deducted } : {}),
    // DD-VWH-21: an ERPNext bill with no template (an entered-amount bill) mirrors null, never ''.
    tax_template: typeof d.taxes_and_charges === 'string' && d.taxes_and_charges.trim() ? d.taxes_and_charges : null,
    erp_docstatus: (d.docstatus as number | null) ?? null,
    erp_modified: (d.modified as string | null) ?? null,
    erp_amended_from: (d.amended_from as string | null) ?? null,
  };
}

/**
 * The list-endpoint fields `piFromDoc` actually READS (Luna BLOCK 6). The modified-poll sweep builds its
 * `fields=[…]` request from this, so an adopted/updated mirror row is never written with NULLs for
 * data the ERP doc carries. Co-located with the mapper so the two cannot drift apart.
 */
export const PI_FROM_DOC_FIELDS = ['name', 'modified', 'docstatus', 'amended_from', 'posting_date', 'bill_no', 'bill_date', 'grand_total', 'outstanding_amount', 'currency', 'total_taxes_and_charges', 'taxes_and_charges_deducted', 'taxes_and_charges'] as const;
