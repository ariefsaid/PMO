import React, { createContext, useContext } from 'react';
import { useToast } from '@/src/components/blocks/Toast';

export interface DecisionOutcome { headline: string; detail?: string; id: number }

/** Undefined means the decision is not inside a queue: the outcome then shows as a toast. */
export const DecisionOutcomeCtx = createContext<((outcome: Omit<DecisionOutcome, 'id'>) => void) | undefined>(undefined);

/**
 * One success message per decision. Inside the approvals queue it becomes the in-page banner;
 * anywhere else it stays the toast it always was.
 */
export function useDecisionSuccess(): (headline: string, detail?: string) => void {
  const publish = useContext(DecisionOutcomeCtx);
  const { toast } = useToast();
  return React.useCallback((headline, detail) => {
    if (publish) publish({ headline, detail });
    else toast(headline, detail, 'success');
  }, [publish, toast]);
}
