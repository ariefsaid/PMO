import { stageAgeDays } from '@/src/lib/billingStages';

/**
 * #2593 — pure derivations for a work order's close-out checklist (docs/specs/work-order-closeout-checklist.spec.md
 * FR-WCO-013, FR-WCO-020). Dates are ISO `YYYY-MM-DD` calendar days in the organisation's zone; the caller passes today.
 * The close rule itself is the database's (the close guard); these only explain it on screen.
 * #3143: position carries no order. An item waits only for the one item it records a dependency on.
 */
export interface CloseoutItemLike {
  id?: string;
  required: boolean;
  startedOn: string | null;
  doneOn: string | null;
  /** The item this one waits for; null or absent means it waits for nothing. */
  dependsOnId?: string | null;
}

/** Days an item has been current: its started day to its done date, or to today while open. */
export function closeoutItemAgeDays(item: Pick<CloseoutItemLike, 'startedOn' | 'doneOn'>, today: string): number | null {
  return stageAgeDays({ startedOn: item.startedOn, completedOn: item.doneOn }, today);
}

/** How many required items are not done yet: what stands between the work order and closing. */
export function closeoutRemaining(items: ReadonlyArray<Pick<CloseoutItemLike, 'required' | 'doneOn'>>): number {
  return items.filter((i) => i.required && !i.doneOn).length;
}

/** The id of the open item this item waits for, or null when nothing holds it back (#3143). */
export function closeoutItemBlocker(items: ReadonlyArray<CloseoutItemLike>, index: number): string | null {
  const item = items[index];
  if (!item || !item.dependsOnId) return null;
  const dependency = items.find((i) => i.id === item.dependsOnId);
  if (dependency?.doneOn) return null;
  // An item the list cannot show is still a dependency: the database refuses it too.
  return dependency?.id ?? item.dependsOnId;
}

/** Whether an item can be recorded now: not done yet, and the one item it records a dependency on is done or absent. */
export function closeoutItemActionable(items: ReadonlyArray<CloseoutItemLike>, index: number): boolean {
  const item = items[index];
  if (!item || item.doneOn) return false;
  return closeoutItemBlocker(items, index) === null;
}

/** The item that must be done next before the work order can close: the first open required item, or the open item it waits for. Null when no required item is open. */
export function closeoutNextItem<T extends CloseoutItemLike>(items: readonly T[]): T | null {
  let next = items.find((i) => i.required && !i.doneOn) ?? null;
  for (let hops = 0; next && hops < items.length; hops += 1) {
    const blocker = closeoutItemBlocker(items, items.indexOf(next));
    const waitsFor = items.find((i) => i.id === blocker);
    if (!blocker || !waitsFor) break;
    next = waitsFor;
  }
  return next;
}
