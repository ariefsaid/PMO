import { createContext } from 'react';

/** The host list can accept a summary rendered by a child that owns its data. */
export const ListSummaryTargetContext = createContext<HTMLElement | null>(null);
