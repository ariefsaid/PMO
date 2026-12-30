/**
 * #2290: the day Odoo's ledger holds a posted money document on. Odoo accepts a post dated in a closed period and quietly books it on a
 * later day (`account.move.date`), leaving the invoice's or payment's own date as it was sent. So the entry's date is what is compared.
 */
import { AppError } from '../../appError.ts';
import { otherLedgerDate } from '../ledgerJournalReadBack.ts';
import type { OdooCall } from './client.ts';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const dayOf = (v: unknown): string | null => (typeof v === 'string' && DAY.test(v) ? v : null);
const idOf = (v: unknown): number | null => {
  const id = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** Hold the command (never a refusal, never a second post) when the ledger's day is not the one sent. No date sent leaves nothing to compare. */
export function holdOnOtherLedgerDate(sent: string | null, ledger: string | null): void {
  const reason = sent && ledger ? otherLedgerDate(sent, ledger) : null;
  if (reason) throw new AppError(reason, 'command-held');
}

/** A payment keeps its own date when its entry is moved, so the entry is asked; a payment with no entry has only its own. */
export async function paymentLedgerDate(call: OdooCall, payment: { move_id?: unknown; date?: unknown }): Promise<string | null> {
  const moveId = idOf(payment.move_id);
  const [entry] = moveId === null ? [] : await call<Array<{ date?: unknown }>>('account.move', 'read', { ids: [moveId], fields: ['date'] });
  return dayOf(entry?.date) ?? dayOf(payment.date);
}

/** The locks Odoo applies to a purchase post, as the posting user meets them: parent companies and lock exceptions are already in them. */
const BILL_LOCKS = ['user_fiscalyear_lock_date', 'user_purchase_lock_date', 'user_hard_lock_date'];
const TAX_LOCK = 'user_tax_lock_date';

/**
 * A vendor bill's accounting date routinely differs from the bill date with nothing closed: Odoo books it today, or at the end of the bill's
 * month. That is its ordinary rule, not a difference, so a bill is held only when the date sent lies in a closed period. A company that
 * cannot be read counts as closed.
 */
export async function holdOnClosedBillDate(call: OdooCall, sent: string | null, move: { date?: unknown; company_id?: unknown }, taxed: boolean): Promise<void> {
  const ledger = dayOf(move.date);
  if (!sent || !ledger || sent === ledger) return;
  const companyId = idOf(move.company_id);
  const fields = taxed ? [...BILL_LOCKS, TAX_LOCK] : BILL_LOCKS;
  const [company] = companyId === null ? [] : await call<Array<Record<string, unknown>>>('res.company', 'read', { ids: [companyId], fields });
  if (!company || fields.some((field) => (dayOf(company[field]) ?? '') >= sent)) holdOnOtherLedgerDate(sent, ledger);
}
