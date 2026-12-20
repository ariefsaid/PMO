import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

// Undefined means this is a standalone consumer; null means the queue target has not mounted yet.
const DecisionBarTarget = createContext<HTMLElement | null | undefined>(undefined);

export const DecisionBarProvider: React.FC<{ target: HTMLElement | null; children: React.ReactNode }> = ({ target, children }) => (
  <DecisionBarTarget.Provider value={target}>{children}</DecisionBarTarget.Provider>
);

export const useDecisionBarTarget = () => useContext(DecisionBarTarget);

/** Keep each decision handler with its evidence while placing its controls in the queue's shared bar. */
export const DecisionBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const target = useDecisionBarTarget();
  if (target === undefined) return <>{children}</>;
  return target ? createPortal(children, target) : null;
};
