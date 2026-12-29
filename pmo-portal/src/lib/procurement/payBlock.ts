import type { BillMatch, BillMatchLineReason, BillMatchReason } from '@/src/lib/db/threeWayMatch';

/**
 * #3864: when the three-way match holds a bill of a purchase that waits for payment, the database refuses every payment on
 * it. This is the same rule read ahead of the tap, so the pay buttons can say why they are off. It adds no rule: the database
 * stays the authority and still refuses a payment if the read is missing, pending or wrong.
 */
export type PayBlockReason = BillMatchReason | BillMatchLineReason;
export interface PayBlock {
  /** `noLines`: the bill has no match lines yet, so filling them is the way forward. `held`: any other reason. */
  kind: 'noLines' | 'held';
  billId: string;
  reasons: PayBlockReason[];
}

export interface PayBlockInput {
  status: string;
  /** The organisation has the three-way match on. */
  matchOn: boolean;
  /** The person may read bill matches. */
  mayRead: boolean;
  bills: readonly { id: string; voided_at?: string | null }[];
  /** One entry per bill, in the same order. A read that is pending has neither `data` nor `isError`. */
  matches: readonly { data?: BillMatch; isError?: boolean }[];
}

export function payBlock({ status, matchOn, mayRead, bills, matches }: PayBlockInput): { block: PayBlock | null; readFailed: boolean } {
  if (status !== 'Vendor Invoiced' || !matchOn || !mayRead) return { block: null, readFailed: false };
  const live = bills.map((bill, index) => ({ bill, read: matches[index] })).filter(({ bill }) => !bill.voided_at);
  const held = live.filter(({ read }) => read?.data?.status === 'held');
  const pick = held.find(({ read }) => read?.data?.reasons?.includes('no_lines')) ?? held[0];
  if (pick?.read?.data) {
    const data = pick.read.data;
    const billReasons = data.reasons ?? [];
    const reasons: PayBlockReason[] = [...new Set<PayBlockReason>([...billReasons, ...(data.lines ?? []).flatMap((line) => line.reasons)])];
    return { block: { kind: billReasons.includes('no_lines') ? 'noLines' : 'held', billId: pick.bill.id, reasons }, readFailed: false };
  }
  return { block: null, readFailed: live.some(({ read }) => read?.isError === true) };
}

/**
 * #3905: whether the bill lines window may start with the quantities of the order: no other live bill has lines. Only a
 * match that says so proves a bill has none: one not read yet, or outside the match, is unknown (#3862).
 */
export function noOtherBillHasLines(billId: string, { bills, matches }: Pick<PayBlockInput, 'bills' | 'matches'>): boolean {
  return bills.every((bill, index) => bill.id === billId || Boolean(bill.voided_at) || matches[index]?.data?.reasons.includes('no_lines') === true);
}
