import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';
import type { CommitmentSource } from '@/src/hooks/useProcurements';
import { formatExactCents, mulRound } from '@/src/lib/exactDecimal';

/** One recorded amount to the nearest cent. Text that is not an amount stays unreadable (never zero). */
const toCents = (amount: string | null): string | null => {
  if (amount === null) return null;
  const cents = mulRound(amount, '1', 2);
  return cents === null ? 'NaN' : formatExactCents(cents);
};

const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/**
 * The part of the spending that an open order holds already, because a paid claim names that order (OD-DP-2).
 * The database decides it (3306): its budget used holds each purchase once. A ledger has no such part.
 */
export function claimsOnOpenOrders(reading: { ledgerBasis: 'erp' | 'pmo' | null; spent: number | string | null; openCommitment: string | null; consumption: string | null } | undefined): number {
  if (reading?.ledgerBasis !== 'pmo' || reading.spent === null || reading.openCommitment === null || reading.consumption === null) return 0;
  const held = roundCents(Number(reading.spent) + Number(reading.openCommitment) - Number(reading.consumption));
  return Number.isFinite(held) ? held : 0;
}

/** Open orders as a figure beside spending takes them off: without the claims that the spending holds. Unchanged when there are none. */
export function ordersBesideSpending(openOrders: number | null, claims: number | string | null | undefined): number | null {
  const held = Number(claims ?? 0);
  return openOrders === null || held === 0 ? openOrders : roundCents(openOrders - held);
}

/** The reading with spending and open orders rounded to the cent, for display (#2457). Budget used follows them. */
export function readingInCents(reading: CanonicalBudgetReading | undefined): CanonicalBudgetReading | undefined {
  if (!reading) return undefined;
  const spent = toCents(reading.spent);
  const openCommitment = toCents(reading.openCommitment);
  const used = reading.ledgerBasis !== 'pmo' || reading.consumption === null ? null : Number(spent) + Number(openCommitment) - claimsOnOpenOrders(reading);
  return { ...reading, spent, openCommitment, consumption: used === null || !Number.isFinite(used) ? reading.consumption : used.toFixed(2) };
}

export interface WholeBudgetInputs {
  /** Order totals less what `spent` already holds: the payments of the order and the paid claims that name it. */
  openOrders: number;
  /** Recorded spending, or null when it is not known (never read as zero). */
  spent: number | null;
}

/**
 * The readings behind "Left after this purchase", each amount counted once (OD-APPROVAL-LEFT).
 * Returns null when open orders are not known (another currency, purchasing kept outside PMO, no position yet).
 * `spent: null` means only spending is unknown, so a caller can still offer the figure without it, labelled as such.
 */
export function wholeBudgetInputs(
  reading: CanonicalBudgetReading | undefined,
  committed: { data?: number; otherCurrencies: ReadonlyArray<unknown>; commitmentSource?: CommitmentSource },
  projectCurrency: string,
): WholeBudgetInputs | null {
  if (committed.commitmentSource === 'not-tracked' || committed.commitmentSource === 'unavailable') return null;
  if ((committed.otherCurrencies ?? []).length > 0) return null;
  const usable = reading !== undefined && reading.currency === projectCurrency;
  // PMO: the same row as `spent`, so a payment cannot fall between two reads. ERP (and no reading): the per-order position.
  const openOrders = usable && reading.ledgerBasis === 'pmo'
    ? reading.openCommitment
    : committed.data === undefined ? null : String(committed.data);
  if (openOrders === null) return null;
  return { openOrders: ordersBesideSpending(Number(openOrders), usable ? claimsOnOpenOrders(reading) : 0)!, spent: usable && reading.spent !== null ? Number(reading.spent) : null };
}
