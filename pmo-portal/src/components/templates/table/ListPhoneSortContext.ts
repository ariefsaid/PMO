import { createContext } from 'react';

/** The slot in a list's phone toolbar row where its table draws the sort control (the table owns the sort). */
export const ListPhoneSortContext = createContext<HTMLElement | null>(null);
