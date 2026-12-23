import React, { useContext } from 'react';
import { DecisionBarTarget } from './decisionBarContext';
import { createPortal } from 'react-dom';

export const DecisionBarProvider: React.FC<{ target: HTMLElement | null; blocked?: boolean; children: React.ReactNode }> = ({ target, blocked = false, children }) => (
  <DecisionBarTarget.Provider value={{ target, blocked }}>{children}</DecisionBarTarget.Provider>
);

/** Keep each decision handler with its evidence while placing its controls in the queue's shared bar. */
export const DecisionBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const context = useContext(DecisionBarTarget);
  if (!context) return <>{children}</>;
  return context.target ? createPortal(<fieldset disabled={context.blocked} className="flex min-w-0 flex-1 justify-end max-sm:[&_a]:flex-1 max-sm:[&_button]:flex-1">{children}</fieldset>, context.target) : null;
};
