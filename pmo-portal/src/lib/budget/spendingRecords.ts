import type { ExpenseClaimListRow } from '@/src/lib/db/expenseClaims';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { moneyText, moneyUnits } from '@/src/lib/projectFinances';
import { isLabourSource, type CostAmountLine } from '@/src/lib/workOrderPlanVsActual';
import { UNCATEGORIZED } from './budgetModel';

export type SpendingRecordKind = 'claim' | 'invoice' | 'purchase' | 'stock' | 'time';

/** One record behind a budget category's spending: what it is, where it opens, and its amount in its own currency. */
export interface SpendingRecord {
  key: string;
  kind: SpendingRecordKind;
  /** The record's own name or number; null when it has none (the screen then names its kind). */
  name: string | null;
  /** Who claimed it or who supplied it. */
  party: string | null;
  date: string | null;
  amount: number;
  currency: string;
  href: string;
}

interface SpendingRecordSources {
  category: string;
  /** `pmo`: Spent is built from these records. Otherwise Spent comes from an accounting ledger. */
  pmoBasis: boolean;
  claims: readonly ExpenseClaimListRow[];
  /** The project's purchases as this person may read them. */
  purchases: readonly ProcurementWithRefs[];
  /** The project's cost records; used only when Spent is built from PMO's own records. */
  costLines: readonly CostAmountLine[];
  /** Per claim, the part that a counted purchase carries and Spent leaves out (migration 3310). Used only when Spent is built from PMO's own records. */
  carriedClaims?: readonly { claim_id: string; amount: string }[];
}

const path = (root: string, id: string) => `/${root}/${encodeURIComponent(id)}`;

const sorted = (records: SpendingRecord[]) =>
  records.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.key.localeCompare(b.key));

/**
 * The records of one category that this person can read and open. A supplier invoice or a purchase appears only when the
 * purchase itself is in the person's own purchase list, so nothing here goes past what they can already open.
 */
export function spendingRecords({ category, pmoBasis, claims, purchases, costLines, carriedClaims = [] }: SpendingRecordSources): SpendingRecord[] {
  const inCategory = (value: string | null) => (value || UNCATEGORIZED) === category;
  // Spent counts a claim without the lines that a counted purchase carries: the list shows the same part, in exact money.
  const carried = new Map(pmoBasis ? carriedClaims.map((row) => [row.claim_id, moneyUnits(row.amount) ?? 0n]) : []);
  const records: SpendingRecord[] = claims
    // An accounting ledger holds a claim from its approval; PMO's own figure counts it once it is paid.
    .filter((claim) => claim.kind === 'claim' && inCategory(claim.budget_category)
      && (claim.status === 'Paid' || (!pmoBasis && claim.status === 'Approved')))
    .flatMap((claim): SpendingRecord[] => {
      const taken = carried.get(claim.id);
      // A claim of which nothing counts is not in Spent, so it is not in the list.
      const counted = taken === undefined ? null : (moneyUnits(Number(claim.amount).toFixed(2)) ?? 0n) - taken;
      if (counted === 0n) return [];
      return [{
        key: `claim:${claim.id}`, kind: 'claim', name: claim.title || claim.claim_number, party: claim.claimant?.full_name ?? null,
        date: null, amount: counted === null ? Number(claim.amount) : Number(moneyText(counted)), currency: claim.currency, href: path('expenses', claim.id),
      }];
    });

  const readable = purchases.filter((purchase) => inCategory(purchase.budget_category));
  if (!pmoBasis) {
    for (const purchase of readable) {
      for (const invoice of purchase.procurement_invoices ?? []) {
        if (!invoice.id || invoice.voided_at || invoice.amount === null) continue;
        records.push({
          key: `invoice:${invoice.id}`, kind: 'invoice', name: invoice.external_ref || purchase.title, party: purchase.vendor?.name ?? null,
          date: invoice.invoice_date, amount: Number(invoice.amount), currency: invoice.currency ?? purchase.currency,
          href: `${path('procurement', purchase.id)}/timeline#cost-${encodeURIComponent(invoice.id)}`,
        });
      }
    }
    return sorted(records);
  }

  const purchaseById = new Map(readable.map((purchase) => [purchase.id, purchase]));
  const purchaseByInvoice = new Map(readable.flatMap((purchase) => (purchase.procurement_invoices ?? [])
    .flatMap((invoice) => (invoice.id ? [[invoice.id, purchase] as const] : []))));
  for (const line of costLines) {
    if (!line.recordId || line.amount === null || !line.currency) continue;
    const base = { date: line.occurredOn, amount: Number(line.amount), currency: line.currency };
    if (line.source === 'vendor_bill') {
      const purchase = purchaseByInvoice.get(line.recordId);
      if (purchase) {
        records.push({
          ...base, key: `invoice:${line.recordId}`, kind: 'invoice', name: line.reference || purchase.title, party: purchase.vendor?.name ?? null,
          href: `${path('procurement', purchase.id)}/timeline#cost-${encodeURIComponent(line.recordId)}`,
        });
      }
    } else if (line.source === 'purchase_balance') {
      const purchase = purchaseById.get(line.recordId);
      if (purchase) {
        records.push({
          ...base, key: `purchase:${purchase.id}`, kind: 'purchase', name: purchase.title || line.reference, party: purchase.vendor?.name ?? null,
          href: path('procurement', purchase.id),
        });
      }
    } else if (line.source === 'stock_document' && category === 'Materials') {
      records.push({ ...base, key: `stock:${line.recordId}`, kind: 'stock', name: line.reference, party: null, href: path('stock/documents', line.recordId) });
    }
  }
  return sorted(records);
}

/**
 * Time cost per work order, whose page lists the time behind it. Only lines that name their own record count: the
 * grouped lines a project manager reads carry none, so that person gets nothing here.
 */
export function timeCostRecords(costLines: readonly CostAmountLine[], workOrders: readonly { id: string; wo_number: string | null; title: string }[]): SpendingRecord[] {
  const orders = new Map(workOrders.map((order) => [order.id, order]));
  const totals = new Map<string, SpendingRecord>();
  for (const line of costLines) {
    if (line.source !== 'timesheet_entry' && line.source !== 'attendance_day') continue;
    if (!line.recordId || line.amount === null || !line.currency || !line.workOrderId) continue;
    const order = orders.get(line.workOrderId);
    if (!order) continue;
    const key = `time:${order.id}:${line.currency}`;
    const row = totals.get(key) ?? {
      key, kind: 'time' as const, name: [order.wo_number, order.title].filter(Boolean).join(' · '), party: null, date: null,
      amount: 0, currency: line.currency, href: path('work-orders', order.id),
    };
    row.amount = Math.round((row.amount + Number(line.amount)) * 100) / 100;
    totals.set(key, row);
  }
  return sorted([...totals.values()]);
}

/** The labour part of Spent for one work order; `id` null = hours with no work order, `href` null = a work order this person cannot open. */
export interface LabourSpendingRow { id: string | null; name: string | null; href: string | null; amount: number }
export interface LabourSpending { amount: number; currency: string | null; orders: LabourSpendingRow[] }

/**
 * Labour in project cost, by work order, largest first, then the hours with no work order. It names no person, no class and no
 * rate. Every counted row is in one of the parts, so the parts add up to the labour in Spent for every reader.
 */
export function labourSpending(costLines: readonly CostAmountLine[], workOrders: readonly { id: string; wo_number: string | null; title: string }[]): LabourSpending {
  const names = new Map(workOrders.map((order) => [order.id, [order.wo_number, order.title].filter(Boolean).join(' · ')]));
  const counted = costLines.filter((line) => isLabourSource(line.source) && line.reason === 'counted' && !line.beforeStart);
  const cents = new Map<string | null, bigint>();
  for (const line of counted) cents.set(line.workOrderId, (cents.get(line.workOrderId) ?? 0n) + (moneyUnits(line.amount) ?? 0n));
  const amountOf = (units: bigint) => Number(moneyText(units));
  const orders = [...cents].map(([id, units]): LabourSpendingRow => {
    const name = id === null ? null : names.get(id) ?? null;
    return { id, name, href: id !== null && name !== null ? path('work-orders', id) : null, amount: amountOf(units) };
  }).sort((a, b) => Number(a.id === null) - Number(b.id === null) || b.amount - a.amount || (a.id ?? '').localeCompare(b.id ?? ''));
  return { amount: amountOf([...cents.values()].reduce((sum, units) => sum + units, 0n)), currency: counted[0]?.currency ?? null, orders };
}

/**
 * What part of Spent the listed records do not explain. `null` when that cannot be stated in one currency;
 * 0 when they explain all of it.
 */
export function unexplainedSpending(spent: number | null, currency: string, records: readonly Pick<SpendingRecord, 'amount' | 'currency'>[]): number | null {
  if (spent === null || records.some((record) => record.currency !== currency)) return null;
  const rest = Math.round((spent - records.reduce((sum, record) => sum + record.amount, 0)) * 100) / 100;
  return rest === 0 ? 0 : rest;
}
