import { describe, expect, it } from 'vitest';
import { fromCents, pctOf, toCents } from '@/src/lib/reports/managementPack';
import { claimNet, claimableHeadroom, openedAssessmentQuantities, prefillFromAssessment, remainingQuantity, suggestedRecoveryPct, summarizeBilling } from './progressBilling';
import type { ContractLineFacts } from './progressBilling';

const FACTS = {
  currency: 'IDR', contractNet: 1_000_000, workBilled: 200_000, dpBilled: 200_000,
  dpRecovered: 40_000, notSubmitted: 40_000, assessment: null,
  claimedByBoqItem: { b1: 5 }, assessedByBoqItem: {}, earnedValue: 0, contractLines: [] as ContractLineFacts[],
};

const LINE: ContractLineFacts = {
  boqItemId: 'b1', earningBasis: 'unit_rate', lineNo: 1, orderedQuantity: 1000, acceptedQuantity: 0,
  closedFinal: 0, earnedQuantity: 0, contractBalance: 900, allocations: [],
};

describe('progress billing helpers', () => {
  it('AC-PB-016 down payment held and contract not yet billed are exact', () => {
    expect(summarizeBilling(FACTS)).toMatchObject({ dpHeld: 160_000, remaining: 800_000 });
    expect(summarizeBilling({ ...FACTS, contractNet: 0.3, workBilled: 0.1 }).remaining).toBe(0.2);
  });

  it('AC-PB-016 nothing is clamped: billing past the contract and over-recovery read negative', () => {
    expect(summarizeBilling({ ...FACTS, workBilled: 1_100_000, dpRecovered: 250_000 })).toMatchObject({ remaining: -100_000, dpHeld: -50_000 });
  });

  it("AC-PB-016 assessed to date is the management pack's recognised figure and the gap is assessed less billed", () => {
    const summary = summarizeBilling({ ...FACTS, assessment: { month: '2026-10-01', pctComplete: 60 } });
    expect(summary.assessedToDate).toBe(fromCents(pctOf(toCents(1_000_000), 60)));
    expect(summary.assessedToDate).toBe(600_000);
    expect(summary.unbilledWork).toBe(400_000);
  });

  it('AC-PB-016 without an assessment there is no assessed figure and no gap — never 0', () => {
    expect(summarizeBilling(FACTS)).toMatchObject({ assessedToDate: null, unbilledWork: null });
  });

  it('AC-PB-016 billing ahead of the assessment reads a negative gap', () => {
    expect(summarizeBilling({ ...FACTS, assessment: { month: '2026-10-01', pctComplete: 10 } }).unbilledWork).toBe(-100_000);
  });

  it('AC-PB-016 remaining quantity is exact to 3 decimals and negative when over-claimed', () => {
    expect(remainingQuantity(10, 4.125)).toBe(5.875);
    expect(remainingQuantity(10, 12)).toBe(-2);
    expect(remainingQuantity(0.3, 0.1)).toBe(0.2);
  });

  it('AC-PB-016 the proportional percentage is DP / contract x 100 to 3 decimals', () => {
    expect(suggestedRecoveryPct(200_000, 1_000_000)).toBe(20);
    expect(suggestedRecoveryPct(100_000, 300_000)).toBe(33.333);
    expect(suggestedRecoveryPct(200_000, 0)).toBeNull();
    expect(suggestedRecoveryPct(0, 1_000_000)).toBeNull();
    expect(suggestedRecoveryPct(2_000_000, 1_000_000)).toBe(100);
  });

  it('AC-PB-016 a claim net is gross less recovery in cents', () => {
    expect(claimNet(200_000, 40_000)).toBe(160_000);
    expect(claimNet(0.3, 0.1)).toBe(0.2);
  });

  it('AC-PB-016 the assessment pre-fill is assessed less claimed, omitting lines not above zero', () => {
    expect(prefillFromAssessment(['b1', 'b2', 'b3'], { b1: 6, b2: 1, b3: 0.3 }, { b1: 4, b2: 3, b3: 0.1 })).toEqual({ b1: 2, b3: 0.2 });
    expect(prefillFromAssessment(['b1'], {}, { b1: 1 })).toEqual({});
  });

  it('AC-CQ-012 a project with contract lines reads assessed-to-date as the server earned value, not percent x contract', () => {
    const summary = summarizeBilling({ ...FACTS, earnedValue: 450_000, contractLines: [LINE], assessment: { month: '2026-10-01', pctComplete: 60 } });
    expect(summary.assessedToDate).toBe(450_000);
    expect(summary.unbilledWork).toBe(250_000);
  });

  it('AC-CQ-012 a line project with no assessment still shows earned work (0 stays 0, not null) and the gap', () => {
    const summary = summarizeBilling({ ...FACTS, earnedValue: 0, contractLines: [LINE] });
    expect(summary.assessedToDate).toBe(0);
    expect(summary.unbilledWork).toBe(-200_000);
    expect(summarizeBilling({ ...FACTS, earnedValue: 300_000, contractLines: [LINE] }).assessedToDate).toBe(300_000);
  });

  it('AC-CQ-012 a project without lines keeps the percent method and the null no-assessment state', () => {
    expect(summarizeBilling({ ...FACTS, earnedValue: 999 }).assessedToDate).toBeNull();
    expect(summarizeBilling({ ...FACTS, earnedValue: 999, assessment: { month: '2026-10-01', pctComplete: 60 } }).assessedToDate).toBe(600_000);
  });

  it('AC-CQ-012 earned value subtracts billed work in exact cents', () => {
    expect(summarizeBilling({ ...FACTS, workBilled: 0.1, earnedValue: 0.3, contractLines: [LINE] }).unbilledWork).toBe(0.2);
  });
});

describe('claimableHeadroom (AC-SCW-001..004)', () => {
  it('AC-SCW-001 uses accepted minus claimed when a BAST exists', () => {
    expect(claimableHeadroom({ ordered: 10, claimed: 3, accepted: 6 })).toEqual({ ceiling: 6, basis: 'accepted', headroom: 3, signedHeadroom: 3 });
  });
  it('AC-SCW-002 uses ordered minus claimed when nothing is accepted; a BAST of zero is a BAST', () => {
    expect(claimableHeadroom({ ordered: 10, claimed: 4, accepted: null })).toMatchObject({ basis: 'ordered', headroom: 6 });
    expect(claimableHeadroom({ ordered: 10, claimed: 0, accepted: 0 })).toMatchObject({ basis: 'accepted', headroom: 0 });
  });
  it('AC-SCW-003 a line already past its ceiling has zero headroom and a negative signed figure', () => {
    expect(claimableHeadroom({ ordered: 10, claimed: 7, accepted: 5 })).toMatchObject({ headroom: 0, signedHeadroom: -2 });
  });
  it('AC-SCW-004 is exact in milli-units and a surveyed figure takes precedence', () => {
    expect(claimableHeadroom({ ordered: 1, claimed: 0.1, accepted: 0.3 }).headroom).toBe(0.2);
    expect(claimableHeadroom({ ordered: 10, claimed: 1, accepted: 8, surveyed: 4 })).toMatchObject({ basis: 'surveyed', headroom: 3 });
  });
});

// #3797 REQ-01: what the assessment form showed for the month it opened on, so the save can refuse an older copy.
describe('openedAssessmentQuantities', () => {
  const assessed = { b1: 4, b2: 0.5 };
  it('is the latest assessment\'s lines when the form opened on that month', () => {
    expect(openedAssessmentQuantities('2026-09', '2026-09', '2026-09-01', assessed)).toEqual([
      { boqItemId: 'b1', quantityToDate: 4 }, { boqItemId: 'b2', quantityToDate: 0.5 },
    ]);
  });
  it('is an empty list when the month had no assessment when the form opened', () => {
    expect(openedAssessmentQuantities('2026-10', '2026-10', '2026-09-01', assessed)).toEqual([]);
    expect(openedAssessmentQuantities('2026-10', '2026-10', null, {})).toEqual([]);
  });
  it('is unknown (no check) for another month than the one the form opened on, or when the summary was not loaded', () => {
    expect(openedAssessmentQuantities('2026-10', '2026-08', '2026-09-01', assessed)).toBeUndefined();
    expect(openedAssessmentQuantities('2026-10', '2026-10', undefined, assessed)).toBeUndefined();
  });
});
