import React, { createContext, useContext } from 'react';
import type { WorkItem } from '@/src/lib/calendar/workCalendar';

export interface WorkViewContextValue {
  /** The org day: today's mark and lateness follow it, never the device clock. */
  today?: string;
  loading: boolean;
  phone: boolean;
  /** Open one item (the host decides: the detail drawer, or the record). `opener` takes focus back on close. */
  open: (item: WorkItem, opener: HTMLElement | null) => void;
  /** How many items each day holds, while the month still draws only the first of them. Null once it holds them all. */
  totals: Map<string, number> | null;
  /** The day chosen on a phone ('YYYY-MM-DD'), and how to choose one. */
  day?: string;
  pickDay?: (iso: string) => void;
  /** The item the viewer opened and came back from: it must be drawn, so it can take the focus. */
  returnTo?: string;
  /** What an agenda says when its period holds nothing. */
  empty: React.ReactNode;
}

const WorkViewContext = createContext<WorkViewContextValue | null>(null);
export const WorkViewProvider = WorkViewContext.Provider;
export function useWork(): WorkViewContextValue {
  const ctx = useContext(WorkViewContext);
  if (!ctx) throw new Error('WorkViewContext is missing');
  return ctx;
}

