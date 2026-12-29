import { useTranslation } from 'react-i18next';
import type { ConsumablePlan } from '@/src/lib/repositories/usageStandards';

/** Who may approve a consumable plan, in words: a Project Control Manager, or another approver for their own plan. */
export function usePlanApprover(): (authorIsPcm: boolean) => string {
  const { t } = useTranslation('usageStandards');
  return (authorIsPcm) => (authorIsPcm
    ? t('plan.approval.pcmAuthorRoute', 'an Admin or this project’s Project Manager')
    : t('plan.approval.pcmRoute', 'a Project Control Manager'));
}

/** A plan that is made and up to date, and only needs its first approval. An out-of-date plan is a different state. */
export const planAwaitsApproval = (plan: ConsumablePlan): boolean => (plan.lines.length > 0 || plan.generatedAt !== null)
  && !plan.outOfDate && !plan.approval.approved && plan.approval.authorId !== null && !plan.approval.approvedBy;
