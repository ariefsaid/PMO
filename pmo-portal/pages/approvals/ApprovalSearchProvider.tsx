import React from 'react';
import { ApprovalSearchContext } from './ApprovalSearchContext';

export const ApprovalSearchProvider: React.FC<React.PropsWithChildren<{ value: string }>> = ({ value, children }) => (
  <ApprovalSearchContext.Provider value={value}>{children}</ApprovalSearchContext.Provider>
);
