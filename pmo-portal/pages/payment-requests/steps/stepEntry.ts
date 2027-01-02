import { createContext, createElement, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { DecideStepInput } from '@/src/lib/paymentRequests/contract';

/**
 * What a check panel adds to the decision of the same step. The panel and the actions stand in different places of the page, and the
 * page gives both the same request, so they meet here by the id of the step.
 */
export interface StepEntry {
  /** Why the decision cannot be taken yet, in words; null when it can. */
  reason: string | null;
  /** What the panel sends with an approval. */
  input?: () => Pick<DecideStepInput, 'comment' | 'taxType' | 'taxAmount'>;
  /** What is saved before the approval, such as the lines of the invoice. It returns the `seen` of the step when the save changed it. */
  before?: () => Promise<Pick<DecideStepInput, 'seen'> | void>;
}
type Listener = () => void;

function createStore() {
  const entries = new Map<string, Map<string, StepEntry>>();
  const refusals = new Map<string, { stepId: string; error: unknown }>();
  const shared = new Map<string, string | number>();
  const listeners = new Set<Listener>();
  const tell = () => { for (const listener of listeners) listener(); };
  const subscribe = (listener: Listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  /** Saves what the panels hold, then returns what they send with the approval. */
  const collectStepEntries = async (stepId: string): Promise<Partial<Pick<DecideStepInput, 'seen' | 'comment' | 'taxType' | 'taxAmount'>>> => {
    const held = [...(entries.get(stepId)?.values() ?? [])];
    const saved: Partial<Pick<DecideStepInput, 'seen'>> = {};
    for (const entry of held) Object.assign(saved, await entry.before?.());
    return Object.assign(saved, ...held.map((entry) => entry.input?.() ?? {}));
  };
  /** The last refusal of a decision on this request. It stays when the page loads again, so the person can read why. */
  const setStepRefusal = (requestId: string, refusal: { stepId: string; error: unknown } | null) => {
    if (refusal) refusals.set(requestId, refusal);
    else if (!refusals.delete(requestId)) return;
    tell();
  };
  return { entries, refusals, shared, tell, subscribe, collectStepEntries, setStepRefusal };
}
/** One store for each page. Mount the provider above every part that closes or loads again. */
const StepEntryContext = createContext<ReturnType<typeof createStore> | null>(null);
export function StepEntryProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createStore);
  return createElement(StepEntryContext.Provider, { value: store }, children);
}
export function useStepStore() {
  const store = useContext(StepEntryContext);
  if (!store) throw new Error('Payment step components require StepEntryProvider');
  return store;
}

/** Registers a panel for the step. `null` takes it out. */
export function useStepEntry(stepId: string | null, panel: string, entry: StepEntry | null): void {
  const { entries, tell } = useStepStore();
  const latest = useRef(entry);
  latest.current = entry;
  const active = stepId !== null && entry !== null;
  const reason = entry?.reason ?? null;
  useLayoutEffect(() => {
    if (!stepId || !active) return undefined;
    const held = entries.get(stepId) ?? new Map<string, StepEntry>();
    entries.set(stepId, held);
    held.set(panel, { reason, input: () => latest.current?.input?.() ?? {}, before: async () => latest.current?.before?.() });
    tell();
    return () => {
      held.delete(panel);
      if (held.size === 0) entries.delete(stepId);
      tell();
    };
  }, [entries, tell, stepId, panel, active, reason]);
}

/** The first reason that still holds the decision, or null. */
export function useStepReason(stepId: string | null): string | null {
  const { entries, subscribe } = useStepStore();
  return useSyncExternalStore(subscribe, () => (stepId ? [...(entries.get(stepId)?.values() ?? [])].find((entry) => entry.reason !== null)?.reason ?? null : null));
}

export function useStepRefusal(requestId: string) {
  const { subscribe, refusals } = useStepStore();
  return useSyncExternalStore(subscribe, () => refusals.get(requestId) ?? null);
}

/**
 * The payment of a purchase takes the tax of its bills in the same way: one panel for each bill, under the key of the action that pays.
 * The payment form pays the bill that it names. The Paid step pays what `TaxChooser` computes. Each waits for its own bills only.
 */
export const paymentTaxKey = (procurementId: string) => `payment:${procurementId}`;
export const paidStepTaxKey = (procurementId: string) => `paid:${procurementId}`;

/** One value that the payment form and the tax above it both show. It is gone with the part that gave it. */
function useShare(key: string | null, value: string | number | null): void {
  const { shared, tell } = useStepStore();
  useLayoutEffect(() => {
    if (key === null || value === null) return undefined;
    shared.set(key, value);
    tell();
    return () => { shared.delete(key); tell(); };
  }, [shared, tell, key, value]);
}
function useShared(key: string | null) {
  const { subscribe, shared } = useStepStore();
  return useSyncExternalStore(subscribe, () => (key === null ? undefined : shared.get(key)));
}

/** The bill that the open payment form names: '' while it names none, `undefined` without a form. */
export const useSharePaymentBill = (procurementId: string | null, billId: string) => useShare(procurementId && `bill:${procurementId}`, billId);
export const usePaymentBill = (procurementId: string) => useShared(`bill:${procurementId}`) as string | undefined;
/** The tax chosen for a bill and not saved yet, for the payment form. */
export const useShareChosenTax = (billId: string | null, amount: number | null) => useShare(billId && `tax:${billId}`, amount);
export const useChosenTax = (billId: string | null) => useShared(billId && `tax:${billId}`) as number | undefined;
/** The taxes chosen in the Paid step, for its own text. Only a bill with a chosen tax is in the map. The payment form does not see them. */
export const paidStepTax = (billId: string) => `paid:${billId}`;
export function usePaidStepTaxes(billIds: readonly string[]): ReadonlyMap<string, number> {
  const { subscribe, shared } = useStepStore();
  const taxes = useSyncExternalStore(subscribe, () => billIds.map((id) => shared.get(`tax:${paidStepTax(id)}`) ?? '').join(' ')).split(' ');
  return new Map(billIds.flatMap((id, index) => (taxes[index] ? [[id, Number(taxes[index])] as const] : [])));
}
