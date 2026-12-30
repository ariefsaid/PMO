import { formatExactCents, parseExactCents, sumDecimal } from '@/src/lib/exactDecimal';
import type { OdooStatementSide } from '@/src/lib/db/odooLedger';

export interface OutstandingBalance { kind: 'receipts' | 'payments'; account: string; amount: string }

/**
 * #2291: balances a statement shows on Odoo's Outstanding Receipts and Outstanding Payments accounts. Odoo gives them no type of
 * their own, so they are found by name among the current asset and liability accounts. Receipts count as debit, payments as credit.
 */
export function outstandingBalances(side: OdooStatementSide): OutstandingBalance[] {
  const cents = (v: unknown) => (typeof v === 'string' ? parseExactCents(sumDecimal([v], 2)) : null);
  return side.rows.flatMap((row): OutstandingBalance[] => {
    const name = typeof row.account_name === 'string' ? row.account_name : '';
    const kind = /\boutstanding (receipt|payment)s?\b/i.exec(name)?.[1].toLowerCase();
    if (!kind || (row.account_type !== 'asset_current' && row.account_type !== 'liability_current')) return [];
    // A trial balance row has two closing columns; a balance sheet row has one, signed by its section.
    const debit = cents(row.closing_debit), credit = cents(row.closing_credit), balance = cents(row.balance);
    const net = debit !== null && credit !== null ? debit - credit : balance === null ? null : row.account_type === 'asset_current' ? balance : -balance;
    if (!net) return [];
    const waiting = kind === 'receipt' ? net : -net;
    // The other sign is no money that waits for the bank. The statement row itself shows it.
    if (waiting < 0) return [];
    const account = [row.account, name].filter((x) => typeof x === 'string' && x !== '').join(' ');
    return [{ kind: kind === 'receipt' ? 'receipts' : 'payments', account, amount: formatExactCents(waiting) }];
  });
}
