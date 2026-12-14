import { createContext, useContext } from 'react';

export const BudgetFirstContentContext = createContext({ ready: true, markReady: () => {} });
export const useBudgetFirstContent = () => useContext(BudgetFirstContentContext);
