import React, { createContext, useContext } from 'react';
import type { WorkItem } from '@/src/lib/calendar/workCalendar';

export interface WorkViewContextValue {
  /** The org day: today's mark and lateness follow it, never the device clock. */
  today?: string;
  loading: boolean;
  phone: boolean;
  /** Open one item (the host decides: the detail drawer, or the record). `opener` takes focus back on close. */
  open: (item: WorkItem, opener: HTMLElement | null) => void;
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

