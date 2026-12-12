import { createContext } from 'react';

/** Lets a list frame and its table share one footer without hiding paging controls. */
export const ListFooterContext = createContext<{
  frameHasPager: boolean;
  registerTableFooter: () => () => void;
} | null>(null);
