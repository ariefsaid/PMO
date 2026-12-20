import React, { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

interface DecisionBarContext { target: HTMLElement | null; blocked: boolean }
// Undefined means this is a standalone consumer; a null target means the queue target has not mounted yet.
const DecisionBarTarget = createContext<DecisionBarContext | undefined>(undefined);

export const DecisionBarProvider: React.FC<{ target: HTMLElement | null; blocked?: boolean; children: React.ReactNode }> = ({ target, blocked = false, children }) => (
  <DecisionBarTarget.Provider value={{ target, blocked }}>{children}</DecisionBarTarget.Provider>
);

export const useDecisionBarTarget = () => useContext(DecisionBarTarget)?.target;
export const useDecisionEvidenceBlocked = () => useContext(DecisionBarTarget)?.blocked ?? false;

/** Keep each decision handler with its evidence while placing its controls in the queue's shared bar. */
export const DecisionBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const context = useContext(DecisionBarTarget);
  if (!context) return <>{children}</>;
  return context.target ? createPortal(<fieldset disabled={context.blocked} className="flex min-w-0 flex-1 justify-end">{children}</fieldset>, context.target) : null;
};
