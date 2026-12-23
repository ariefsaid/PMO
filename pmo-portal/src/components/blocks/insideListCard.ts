import { createContext } from 'react';

/** True under a list page's card. That card has no side padding of its own, so plain content must bring it. */
export const InsideListCard = createContext(false);
