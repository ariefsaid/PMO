import { createContext, useContext } from 'react';

export const ApprovalSearchContext = createContext('');

export const useApprovalSearch = (): string => useContext(ApprovalSearchContext);
