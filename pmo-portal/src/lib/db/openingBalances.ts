import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { wireValidator } from '@/src/lib/wireDoc';

/**
 * Opening balances (FR-OBS-001, migration 2161): what the CLI loaders put in at go-live, read-only. One security-definer read
 * (stock value is cost, which clients do not read); the database gates it to the roles that read work-order money (a Project Manager only on their own projects) and scopes it to the caller's
 * organisation, so no org id is sent. Every number is validated: a missing figure is an error, never a plausible 0.
 */
export interface OpeningStockLine { itemCode: string; itemName: string; quantity: number; value: number }
export interface OpeningWorkOrderLine { itemCode: string; description: string; certifiedQuantity: number; claimedQuantity: number; claimedAmount: number }

interface OpeningBase {
  id: string;
  /** The go-live date every opening carries. */
  asOf: string;
  loadedAt: string;
  loadedBy: string | null;
  /** Stock location code, or the work order's number (its title while a number is not yet minted). */
  label: string;
  /** Stock location name, or the project's name. */
  subLabel: string | null;
  currency: string;
  lineCount: number;
  note: string | null;
}
export interface OpeningStock extends OpeningBase { kind: 'stock'; quantity: number; value: number; lines: OpeningStockLine[] }
export interface OpeningWorkOrder extends OpeningBase { kind: 'work_order'; certifiedValue: number; claimedValue: number; lines: OpeningWorkOrderLine[] }
/** A finished work order loaded from the client's files as a past record (FR-OPB-014): its sales against its cost. */
export interface PastWorkOrder {
  kind: 'past_work_order'; id: string; workOrderId: string;
  /** The work order's number, the client's order number, or its title. */
  label: string;
  /** The project's name. */
  subLabel: string | null;
  closedOn: string; currency: string; sales: number; cost: number; margin: number; note: string | null; loadedAt: string; loadedBy: string | null;
}
export type OpeningBalance = OpeningStock | OpeningWorkOrder | PastWorkOrder;

const v = wireValidator('Opening balances', 'invalid');
const { num, text: str } = v;

async function listPastWorkOrders(): Promise<PastWorkOrder[]> {
  const data = await fetchAllPages((from, to) => supabase.rpc('work_order_history_report').order('closed_on').order('label').order('id').range(from, to));
  return data.map((r): PastWorkOrder => ({
    kind: 'past_work_order', id: r.id, workOrderId: r.work_order_id, label: str(r.label, 'label'), subLabel: r.project_name ?? null,
    closedOn: str(r.closed_on, 'finish date'), currency: str(r.currency, 'currency'), sales: num(r.sales_amount, 'sales'), cost: num(r.cost_amount, 'cost'),
    margin: num(r.margin, 'margin'), note: r.note ?? null, loadedAt: r.loaded_at, loadedBy: r.loaded_by_name ?? null,
  }));
}

export async function listOpeningBalances(): Promise<OpeningBalance[]> {
  const [loaded, past] = await Promise.all([
    fetchAllPages((from, to) => supabase.rpc('opening_balances_overview').order('kind').order('as_of').order('label').order('id').range(from, to)),
    listPastWorkOrders(),
  ]);
  return [...loaded.map((r): OpeningBalance => {
    const base: OpeningBase = {
      id: r.id, asOf: r.as_of, loadedAt: r.loaded_at, loadedBy: r.loaded_by_name ?? null, label: str(r.label, 'label'), subLabel: r.sub_label ?? null,
      currency: str(r.currency, 'currency'), lineCount: num(r.line_count, 'line count'), note: r.note ?? null,
    };
    const lines = Array.isArray(r.lines) ? (r.lines as Record<string, unknown>[]) : [];
    if (r.kind === 'stock') {
      return {
        ...base, kind: 'stock', quantity: num(r.stock_quantity, 'stock quantity'), value: num(r.stock_value, 'stock value'),
        lines: lines.map((l) => ({ itemCode: str(l.item_code, 'item code'), itemName: str(l.item_name, 'item name'), quantity: num(l.quantity, 'quantity'), value: num(l.value, 'value') })),
      };
    }
    return {
      ...base, kind: 'work_order', certifiedValue: num(r.certified_value, 'certified value'), claimedValue: num(r.claimed_value, 'claimed value'),
      lines: lines.map((l) => ({
        itemCode: str(l.item_code, 'item code'), description: str(l.description, 'description'), certifiedQuantity: num(l.certified_quantity, 'certified quantity'),
        claimedQuantity: num(l.claimed_quantity, 'claimed quantity'), claimedAmount: num(l.claimed_amount, 'claimed amount'),
      })),
    };
  }), ...past];
}
