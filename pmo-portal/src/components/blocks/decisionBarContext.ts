import { createContext, useContext } from 'react';

interface DecisionBarContext { target: HTMLElement | null; blocked: boolean }
// Undefined means standalone; a null target means the queue target has not mounted yet.
export const DecisionBarTarget = createContext<DecisionBarContext | undefined>(undefined);

export const useDecisionBarTarget = () => useContext(DecisionBarTarget)?.target;
export const useDecisionEvidenceBlocked = () => useContext(DecisionBarTarget)?.blocked ?? false;
