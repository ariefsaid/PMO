import React, { createContext, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';

export interface DecisionOutcome { headline: string; detail?: string; id: number; tone?: 'success' | 'warning'; /** The queue item the line names as next. */ next?: { key: string; title: string } }

/** Undefined means the decision is not inside a queue: the outcome then shows as a toast. */
export const DecisionOutcomeCtx = createContext<((outcome: Omit<DecisionOutcome, 'id'>) => void) | undefined>(undefined);

/**
 * One success message per decision. Inside the approvals queue it becomes the in-page banner;
 * anywhere else it stays the toast it always was.
 */
export function useDecisionSuccess(): (headline: string, detail?: string, tone?: 'success' | 'warning') => void {
  const publish = useContext(DecisionOutcomeCtx);
  const { toast } = useToast();
  return React.useCallback((headline, detail, tone = 'success') => {
    if (publish) publish({ headline, detail, tone });
    else toast(headline, detail, tone);
  }, [publish, toast]);
}

/**
 * The reason dialog's words inside the approvals queue: a title that names the item, the reason label and a hint
 * that the requester reads it. Outside the queue it returns undefined and the dialog keeps its own words.
 */
export function useQueueReasonCopy(kind: 'return' | 'reject', name: string): { title: string; label: string; placeholder: string } | undefined {
  const inQueue = useContext(DecisionOutcomeCtx) !== undefined;
  const { t } = useTranslation('approvalInbox');
  if (!inQueue) return undefined;
  return kind === 'reject'
    ? { title: t('reason.rejectTitle', 'Reject {{name}}', { name }), label: t('reason.rejectLabel', 'Reason for rejecting'), placeholder: t('reason.placeholder', 'The requester will read this reason.') }
    : { title: t('reason.returnTitle', 'Return {{name}}', { name }), label: t('reason.returnLabel', 'Reason for returning'), placeholder: t('reason.placeholder', 'The requester will read this reason.') };
}
