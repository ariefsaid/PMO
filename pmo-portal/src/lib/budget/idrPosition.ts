import { convertUsdToIdr } from '@/src/lib/fxEquivalent';

/**
 * Display-only rupiah position for a budget whose figures sit in different currencies.
 * Every USD figure is converted at one rate; IDR figures stay as they are. The results are approximate and are
 * only ever shown; nothing stored, exported, approved or thresholded may read them.
 */
export interface PositionFigure {
  amount: number | null;
  currency: string;
}

export interface IdrPosition {
  budget: number | null;
  spent: number | null;
  /** Open orders, without the paid claims that `spent` holds already (`ordersBesideSpending`). */
  committed: number | null;
  /** Whole percent, spent / budget. Null when either is unknown or the budget is not positive. */
  usedPercent: number | null;
  /** True when the percentage needed a conversion (budget and spending in different currencies). */
  usedApproximate: boolean;
  /** Budget minus spent minus open orders, whole rupiah. Null when any input is unknown. */
  left: number | null;
}

export function toIdr(figure: PositionFigure, rate: number | null): number | null {
  if (figure.amount === null || !Number.isFinite(figure.amount)) return null;
  if (figure.currency === 'IDR') return figure.amount;
  return figure.currency === 'USD' ? convertUsdToIdr(figure.amount, rate) : null;
}

export function idrPosition(
  figures: { budget: PositionFigure; spent: PositionFigure; committed: PositionFigure },
  rate: number | null,
): IdrPosition {
  const budget = toIdr(figures.budget, rate);
  const spent = toIdr(figures.spent, rate);
  const committed = toIdr(figures.committed, rate);
  // Same currency on both sides: the ratio is exact and needs no rate.
  const sameCurrency = figures.budget.currency === figures.spent.currency;
  const [b, sp] = sameCurrency ? [figures.budget.amount, figures.spent.amount] : [budget, spent];
  const usedApproximate = !sameCurrency;
  const usedPercent = b !== null && sp !== null && Number.isFinite(b) && Number.isFinite(sp) && b > 0 ? Math.round((sp / b) * 100) : null;
  return {
    budget,
    spent,
    committed,
    usedPercent,
    usedApproximate,
    left: budget !== null && spent !== null && committed !== null ? Math.round(budget - spent - committed) : null,
  };
}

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
