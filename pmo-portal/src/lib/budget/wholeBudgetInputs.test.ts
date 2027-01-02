/**
 * AC-RB-017 — wholeBudgetInputs: which readings feed "Left after this purchase" (OD-APPROVAL-LEFT).
 * Spending is the project header's reading; open orders come from the same row on PMO and from the
 * per-order position on ERP. `null` = open orders not known; `spent: null` = spending not known.
 */
import { describe, it, expect } from 'vitest';
import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';
import { claimsOnOpenOrders, ordersBesideSpending } from './idrPosition';
import { readingInCents, wholeBudgetInputs } from './wholeBudgetInputs';

const reading = (over: Partial<CanonicalBudgetReading> = {}): CanonicalBudgetReading => ({
  projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '1000.00',
  spent: '500.00', openCommitment: '400.00', consumption: null, complete: true, usedRatio: null, usedPercent: null,
  consumptionVariance: null, riskEligible: true, atRisk: false, ...over,
});
const committed = (over: { data?: number; otherCurrencies?: ReadonlyArray<unknown>; commitmentSource?: 'pmo' | 'not-tracked' | 'unavailable' } = {}) =>
  ({ data: 900, otherCurrencies: [], commitmentSource: 'pmo' as const, ...over });

describe('wholeBudgetInputs', () => {
  it('PMO reads open orders from the reading, never from the committed position (reading 400, committed 900 → 400)', () => {
    expect(wholeBudgetInputs(reading(), committed(), 'USD')).toEqual({ spent: 500, openOrders: 400 });
  });

  it('ERP reads open orders from the committed position', () => {
    expect(wholeBudgetInputs(reading({ ledgerBasis: 'erp', openCommitment: null }), committed({ data: 250 }), 'USD'))
      .toEqual({ spent: 500, openOrders: 250 });
  });

  it('open orders in another currency → not known (null), on either basis', () => {
    const other = [{ currency: 'EUR', amount: 5 }];
    expect(wholeBudgetInputs(reading({ ledgerBasis: 'erp' }), committed({ otherCurrencies: other }), 'USD')).toBeNull();
    expect(wholeBudgetInputs(reading(), committed({ otherCurrencies: other }), 'USD')).toBeNull();
  });

  it('PMO reading with no open commitment (an order without a total) → null', () => {
    expect(wholeBudgetInputs(reading({ openCommitment: null }), committed(), 'USD')).toBeNull();
  });

  it('purchasing kept outside PMO or ownership not read → null', () => {
    expect(wholeBudgetInputs(reading(), committed({ commitmentSource: 'not-tracked' }), 'USD')).toBeNull();
    expect(wholeBudgetInputs(reading(), committed({ commitmentSource: 'unavailable' }), 'USD')).toBeNull();
  });

  it('ERP with no committed position yet → null', () => {
    expect(wholeBudgetInputs(reading({ ledgerBasis: 'erp' }), committed({ data: undefined }), 'USD')).toBeNull();
  });

  it('spending not known keeps the open orders: spent null, never a zero', () => {
    expect(wholeBudgetInputs(reading({ spent: null }), committed(), 'USD')).toEqual({ spent: null, openOrders: 400 });
  });

  it('no reading (failed or absent) → spending not known; open orders from the committed position', () => {
    expect(wholeBudgetInputs(undefined, committed({ data: 900 }), 'USD')).toEqual({ spent: null, openOrders: 900 });
  });

  it('reading in another currency than the project → spending not known', () => {
    expect(wholeBudgetInputs(reading({ ledgerBasis: 'erp', currency: 'EUR' }), committed({ data: 250 }), 'USD'))
      .toEqual({ spent: null, openOrders: 250 });
  });

  it('a stub that omits commitmentSource is not treated as outside PMO', () => {
    expect(wholeBudgetInputs(reading(), { data: 900, otherCurrencies: [] }, 'USD')).toEqual({ spent: 500, openOrders: 400 });
  });
});

describe('a paid claim of an open order counts once (OD-DP-2)', () => {
  const counted = (over: Partial<CanonicalBudgetReading>) => reading({ spent: '1000.00', openCommitment: '1000.00', consumption: '1000.00', ...over });

  it('the open order of 1,000 adds nothing beside its paid claim of 1,000', () => {
    expect(claimsOnOpenOrders(counted({}))).toBe(1000);
    expect(wholeBudgetInputs(counted({}), committed(), 'USD')).toEqual({ spent: 1000, openOrders: 0 });
  });

  it('a claim higher than its order: spending and open orders still make the amount of the order', () => {
    expect(wholeBudgetInputs(counted({ spent: '1200.00' }), committed(), 'USD')).toEqual({ spent: 1200, openOrders: -200 });
  });

  it('without a linked claim the open orders stay the same to the cent', () => {
    expect(wholeBudgetInputs(counted({ spent: '0.10', openCommitment: '0.20', consumption: '0.30' }), committed(), 'USD')).toEqual({ spent: 0.1, openOrders: 0.2 });
    expect(wholeBudgetInputs(readingInCents(counted({ spent: '500.005', openCommitment: '400.005', consumption: '900.010' })), committed(), 'USD')).toEqual({ spent: 500.01, openOrders: 400.01 });
  });

  it('the rounded reading keeps the claim out of the open orders', () => {
    expect(wholeBudgetInputs(readingInCents(counted({ spent: '1000.004', consumption: '1000.000' })), committed(), 'USD')).toEqual({ spent: 1000, openOrders: 0 });
  });

  it('a ledger or an unknown figure takes nothing off', () => {
    expect(claimsOnOpenOrders(counted({ ledgerBasis: 'erp' }))).toBe(0);
    expect(claimsOnOpenOrders(counted({ consumption: null }))).toBe(0);
    expect(claimsOnOpenOrders(counted({ spent: null }))).toBe(0);
    expect(claimsOnOpenOrders(undefined)).toBe(0);
  });

  it('unknown open orders stay unknown, and no claim leaves the amount untouched', () => {
    expect(ordersBesideSpending(null, 1000)).toBeNull();
    expect(ordersBesideSpending(1000, '1000.00')).toBe(0);
    expect(ordersBesideSpending(0.1 + 0.2, 0)).toBe(0.1 + 0.2);
    expect(ordersBesideSpending(1000, undefined)).toBe(1000);
  });
});
