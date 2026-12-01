import type { Role } from '@/src/auth/AuthContext';

/** #1515 — the FE projection of the imprest RPCs (0422-0424). UX ONLY (ADR-0016): the RPCs decide. Money in cents. */
export type ImprestAction =
  | 'requestReplenishment' | 'requestFunding' | 'recordCount'
  | 'approveReplenishment' | 'rejectReplenishment' | 'payReplenishment' | 'cancelReplenishment'
  | 'submitPlan' | 'reopenPlan' | 'cancelPlan' | 'approvePlan' | 'rejectPlan'
  | 'approveFloatChange' | 'rejectFloatChange';

const APPROVAL_RANK: readonly Role[] = ['Admin', 'Executive', 'Finance', 'Project Manager'];
const FINANCE_OR_ADMIN: readonly Role[] = ['Admin', 'Finance'];

/** Whether this role can ever decide a site-cash plan or top-up. A role outside it has no row to be shown on "Site cash awaiting you",
 *  so the screens do not read the list for them (the database still decides everything; this only skips a read with no possible row). */
export const canDecideImprest = (realRole: Role | null | undefined): boolean => Boolean(realRole) && APPROVAL_RANK.includes(realRole as Role);

/** A money string from an RPC (`'1234.50'`) or number to integer cents; never float arithmetic on money. */
export function toCents(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const [whole, frac = ''] = String(v).split('.');
  const sign = whole.startsWith('-') ? -1 : 1;
  return sign * (Math.abs(Number(whole)) * 100 + Number((frac + '00').slice(0, 2)));
}
export const sumCents = (vs: Array<string | number | null | undefined>): number => vs.reduce<number>((a, v) => a + toCents(v), 0);
export function gapCents(p: { float_amount: string | number; cash_book: string | number; advances_out: string | number;
                              receipts_waiting: string | number }): number {
  return toCents(p.float_amount) - sumCents([p.cash_book, p.advances_out, p.receipts_waiting]);
}
/** DD-IMP-2 against what head office has actually put in: the books balance when funded cash equals cash + advances out + receipts
 *  waiting. `gap` (float amount minus holdings) is what funding would top up, so it is NOT a defect before the first funding or
 *  after a float is enlarged. Only a break in the funded identity is `broken`. `short` is cents the books are missing (negative = extra). */
export type BooksState =
  | { kind: 'balanced' }
  | { kind: 'unfunded'; due: number }
  | { kind: 'topUp'; due: number }
  | { kind: 'broken'; short: number };
export function booksState(p: { float_amount: string | number; funded_total: string | number; cash_book: string | number;
                                advances_out: string | number; receipts_waiting: string | number }): BooksState {
  const short = toCents(p.funded_total) - sumCents([p.cash_book, p.advances_out, p.receipts_waiting]);
  if (short !== 0) return { kind: 'broken', short: short / 100 };
  const due = gapCents(p);
  if (toCents(p.funded_total) === 0) return due > 0 ? { kind: 'unfunded', due: due / 100 } : { kind: 'balanced' };
  return due > 0 ? { kind: 'topUp', due: due / 100 } : { kind: 'balanced' };
}
/** FR-IMP-024 hint: no approved plan line (remaining null) means everything is out of plan. */
export function isPlanException(amount: number | string, remaining: number | string | null | undefined): boolean {
  return remaining == null || toCents(amount) > toCents(remaining);
}

export interface FloatCtx {
  userId: string | null | undefined;
  realRole: Role | null | undefined;
  custodianId: string;
  receiptsWaiting: string | number;
  gap: string | number;
  openFunding: boolean;
}
export function availableFloatActions(c: FloatCtx): ImprestAction[] {
  if (!c.userId || !c.realRole) return [];
  const out: ImprestAction[] = [];
  const custodian = c.userId === c.custodianId;
  if (custodian && toCents(c.receiptsWaiting) > 0) out.push('requestReplenishment');
  if (custodian && toCents(c.gap) > 0 && !c.openFunding) out.push('requestFunding');
  if (custodian || FINANCE_OR_ADMIN.includes(c.realRole)) out.push('recordCount');
  return out;
}

export interface ReplenishmentCtx {
  userId: string | null | undefined;
  realRole: Role | null | undefined;
  custodianId: string;
  rep: { status: string; requested_by: string; approved_by: string | null };
  /** 2895: the Billing Officer job role never approves, returns or pays site cash. */
  builtInRoleKey?: string | null;
}
export function availableReplenishmentActions(c: ReplenishmentCtx): ImprestAction[] {
  if (!c.userId || !c.realRole) return [];
  const fin = FINANCE_OR_ADMIN.includes(c.realRole);
  const party = c.userId === c.custodianId || c.userId === c.rep.requested_by;
  const out: ImprestAction[] = [];
  const decides = c.builtInRoleKey !== 'billing_officer';
  if (c.rep.status === 'Requested' && fin && !party && decides) out.push('approveReplenishment', 'rejectReplenishment');
  if (c.rep.status === 'Approved' && fin && !party && decides && c.userId !== c.rep.approved_by) out.push('payReplenishment');
  if ((c.rep.status === 'Requested' && (fin || c.userId === c.rep.requested_by)) || (c.rep.status === 'Approved' && fin)) {
    out.push('cancelReplenishment');
  }
  return out;
}

export interface PlanCtx {
  userId: string | null | undefined;
  realRole: Role | null | undefined;
  custodianId: string;
  plan: { status: string; author_id: string };
  /** 2895: the Billing Officer job role never decides a plan. */
  builtInRoleKey?: string | null;
}
export function availablePlanActions(c: PlanCtx): ImprestAction[] {
  if (!c.userId || !c.realRole) return [];
  const author = c.userId === c.plan.author_id;
  const out: ImprestAction[] = [];
  if (c.plan.status === 'Draft' && author) out.push('submitPlan');
  if (c.plan.status === 'Rejected' && author) out.push('reopenPlan');
  if (['Draft', 'Submitted', 'Rejected'].includes(c.plan.status) && (author || FINANCE_OR_ADMIN.includes(c.realRole))) out.push('cancelPlan');
  if (c.plan.status === 'Submitted' && !author && c.userId !== c.custodianId && APPROVAL_RANK.includes(c.realRole) && c.builtInRoleKey !== 'billing_officer') {
    out.push('approvePlan', 'rejectPlan');
  }
  return out;
}

export interface FloatChangeCtx {
  userId: string | null | undefined;
  realRole: Role | null | undefined;
  custodianId: string;
  change: { status: string; proposed_by: string };
  /** 2895: the Billing Officer job role never decides a float change. */
  builtInRoleKey?: string | null;
}
/** decide_imprest_float_change: the proposer and the custodian never decide; the senior set (not readable by the client) and
 *  Admin break-glass decide, so approval rank is the UX gate and the RPC refuses the rest. */
export function availableFloatChangeActions(c: FloatChangeCtx): ImprestAction[] {
  if (!c.userId || !c.realRole) return [];
  if (c.change.status !== 'Proposed' || c.userId === c.change.proposed_by || c.userId === c.custodianId) return [];
  return APPROVAL_RANK.includes(c.realRole) && c.builtInRoleKey !== 'billing_officer' ? ['approveFloatChange', 'rejectFloatChange'] : [];
}
