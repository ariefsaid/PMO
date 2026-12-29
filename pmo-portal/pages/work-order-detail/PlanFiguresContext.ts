import { createContext, useContext, useLayoutEffect, useRef } from 'react';

export type FigureKey = 'revenueToDate' | 'revenueTotal' | 'scheduled' | 'targetToDate' | 'targetMonth';
type FigureState = 'value' | 'loading' | 'error';
export interface PlanFigureEntry { key: FigureKey; label: string; value: string | null; exactValue?: string; caption: string; reason?: string; state: FigureState }
export type Group = { entries: PlanFigureEntry[]; retry: () => void };
type ContextValue = { groups: Record<string, Group>; setGroup: (owner: string, group: Group | null) => void;
  /** #3873: where the strip shows today's daily target; null while the strip is not drawn. */
  todaySlot: HTMLElement | null; setTodaySlot: (slot: HTMLElement | null) => void };
export const PlanFiguresContext = createContext<ContextValue | null>(null);

/** Returns true only on the work-order page that owns the shared strip. */
export function usePlanFigureReport(owner: string, entries: PlanFigureEntry[], retry: () => void): boolean {
  const context = useContext(PlanFiguresContext);
  const setGroup = context?.setGroup;
  const entryKey = JSON.stringify(entries);
  const retryRef = useRef(retry);
  retryRef.current = retry;
  useLayoutEffect(() => {
    if (!setGroup) return undefined;
    const figures = JSON.parse(entryKey) as PlanFigureEntry[];
    if (figures.length) setGroup(owner, { entries: figures, retry: () => retryRef.current() });
    else setGroup(owner, null);
    return () => setGroup(owner, null);
  }, [setGroup, owner, entryKey]);
  return Boolean(context);
}


export function usePlanFigures() { return useContext(PlanFiguresContext); }
