import { toCents } from '@/src/lib/moneyCents';
import type { PaymentListDecision, PaymentListDetail, PaymentListEventRow, PaymentListLine, PaymentListStatus } from '@/src/lib/paymentRequests/contract';
import type { Tone } from '@/src/components/blocks/tone';

/** What the supplier receives for a line in total: what is still open and what this list paid. */
export const lineAmount = (line: Pick<PaymentListLine, 'open_amount' | 'paid_amount'>): number => (toCents(line.open_amount) + toCents(line.paid_amount)) / 100;

/**
 * How a Pay line stands. `paid`: fully paid from this list, with the day. `open`: it takes a payment. `ended`: it takes no more payment from this
 * list and has no day, because its rest went on another list or nothing is left on the bill.
 */
export const lineStanding = (line: Pick<PaymentListLine, 'active' | 'open_amount' | 'paid_at'>): 'paid' | 'open' | 'ended' =>
  line.paid_at !== null && line.open_amount <= 0 ? 'paid' : line.active ? 'open' : 'ended';

/** The list that took the rest of a line, from the history of this list, or null. */
export function movedToList(lineId: string, events: readonly PaymentListEventRow[]): string | null {
  const moves = events.filter((event) => event.line_id === lineId && event.kind === 'line_removed' && typeof event.data?.moved_to === 'string');
  return (moves.sort((a, b) => b.at.localeCompare(a.at))[0]?.data.moved_to as string | undefined) ?? null;
}

export interface MoneySum { currency: string; amount: number; count: number }

/** One sum for each currency, never one sum over two. The currency with the most lines comes first. */
export function sumLines(lines: readonly PaymentListLine[], amountOf: (line: PaymentListLine) => number = lineAmount): MoneySum[] {
  const sums = new Map<string, { cents: number; count: number }>();
  for (const line of lines) {
    const sum = sums.get(line.currency) ?? { cents: 0, count: 0 };
    sum.cents += toCents(amountOf(line)); sum.count += 1;
    sums.set(line.currency, sum);
  }
  return [...sums].map(([currency, { cents, count }]) => ({ currency, amount: cents / 100, count })).sort((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
}

export interface GroupSum { key: string; name: string | null; currency: string; amount: number; /** Width of the bar, 0 to 100, against the largest group of the same currency over `all`. */ share: number }

/** Sums for each project or channel. A group of `all` without a line in `counted` stays, at zero, so the rows keep their place while the person decides. */
export function groupLines(all: readonly PaymentListLine[], by: 'project' | 'channel', counted: readonly PaymentListLine[] = all): GroupSum[] {
  const idOf = (line: PaymentListLine) => (by === 'project' ? line.project_id : line.payment_channel_id) ?? '';
  const nameOf = (line: PaymentListLine) => (by === 'project' ? line.project_name : line.payment_channel_name);
  const inCount = new Set(counted);
  const groups = new Map<string, { name: string | null; currency: string; full: number; cents: number }>();
  for (const line of all) {
    const key = `${idOf(line)}|${line.currency}`;
    const group = groups.get(key) ?? { name: nameOf(line), currency: line.currency, full: 0, cents: 0 };
    group.full += toCents(lineAmount(line));
    if (inCount.has(line)) group.cents += toCents(lineAmount(line));
    groups.set(key, group);
  }
  const largest = new Map<string, number>();
  for (const g of groups.values()) largest.set(g.currency, Math.max(largest.get(g.currency) ?? 0, g.full));
  return [...groups].sort(([, a], [, b]) => a.currency.localeCompare(b.currency) || b.full - a.full)
    .map(([key, g]) => ({ key, name: g.name, currency: g.currency, amount: g.cents / 100, share: largest.get(g.currency) ? (g.cents / largest.get(g.currency)!) * 100 : 0 }));
}

export const LIST_TONE: Record<PaymentListStatus, Tone> = { draft: 'neutral', recalled: 'neutral', sent: 'warning', decided: 'warning', ready: 'warning', done: 'positive', cancelled: 'neutral' };
/** Finance can still change these. */
export const isDraft = (status: PaymentListStatus): boolean => status === 'draft' || status === 'recalled';

/** The held bill of the same purchase, when it stands on this list too. */
export const heldSibling = (line: PaymentListLine, lines: readonly PaymentListLine[]): PaymentListLine | undefined =>
  line.procurement_id ? lines.find((other) => other.procurement_id === line.procurement_id && other.hold === 'held') : undefined;

/** A choice that is not sent yet. A missing part keeps what the database holds. */
export interface Choice { decision?: PaymentListDecision; comment?: string }
export type Choices = Record<string, Choice>;
export interface Decided { decision: PaymentListDecision | null; comment: string }

export const choiceOf = (line: PaymentListLine, choices: Choices): Decided => ({
  decision: choices[line.id]?.decision ?? line.decision, comment: choices[line.id]?.comment ?? line.comment ?? '',
});

/**
 * The calls that store the choices over `lines`, the lines as the database holds them now. A line that it already holds the same way is left
 * out. The list closes with its last undecided line, so the changes of decided lines go first. Every new "Pay" without a comment goes in one
 * last call.
 */
export function decisionCalls(lines: readonly PaymentListLine[], choices: Choices): { single: { lineId: string; decision: PaymentListDecision; comment: string | null }[]; rest: boolean } {
  const changed: { lineId: string; decision: PaymentListDecision; comment: string | null }[] = [];
  const first: typeof changed = [];
  let rest = false;
  for (const line of lines) {
    const { decision, comment } = choiceOf(line, choices);
    if (!decision || (decision === line.decision && comment === (line.comment ?? ''))) continue;
    if (decision === 'pay' && line.decision === null && !comment) rest = true;
    else (line.decision === null ? first : changed).push({ lineId: line.id, decision, comment: comment || null });
  }
  return { single: [...changed, ...first], rest };
}

/** The position a dropped row takes: above or below the row under the pointer. */
export function dropPosition(order: readonly string[], movedId: string, anchorId: string, edge: 'before' | 'after'): number {
  const rest = order.filter((id) => id !== movedId);
  return rest.indexOf(anchorId) + (edge === 'after' ? 2 : 1);
}

/** The organisation uses payment channels when the read answers with them. */
export const showsChannels = (detail: PaymentListDetail): boolean => detail.totals.channels !== null;
/** Whether what this device kept is a set of choices. */
export const isChoices = (value: unknown): value is Choices => typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.values(value).every((choice: unknown) => typeof choice === 'object' && choice !== null);
