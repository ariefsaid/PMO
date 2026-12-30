import React from 'react';
import { useTranslation } from 'react-i18next';
import { ApprovalChainStrip } from '@/src/components/blocks/ApprovalChainStrip';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { usePurchaseTierReads } from '@/src/hooks/usePurchaseTier';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { purchaseChain, purchaseTier, type PurchaseChainRecord } from '@/src/lib/approvals/approvalChain';
import { formatShortMoney } from '@/src/lib/format';

/** #2058: the approval chain of a purchase, derived from its record. The same strip on the record page and in the queue. */
export const PurchaseApprovalChain: React.FC<{
  purchase: (PurchaseChainRecord & { project_id?: string | null }) | undefined;
  /** The record is still being read. When that read failed the page says so itself, with its own Retry. */
  pending?: boolean;
  className?: string;
}> = ({ purchase, pending = false, className }) => {
  const { t } = useTranslation(['approvalInbox', 'procurement', 'waitingList']);
  const { currentUser } = useAuth();
  const waits = purchase?.status === 'Requested';
  // Asked beside the record's own read, not after it.
  const reads = usePurchaseTierReads(pending || waits);
  // A tier is an amount, so a reader who may not see prices sees no tier.
  const maySeePrices = useMaySeePrices();
  const currency = useOrgCurrency(waits && reads.tiersOn && maySeePrices);
  const tier = waits && reads.tiersOn && maySeePrices ? purchaseTier(purchase.approvalRoute, purchase.project_id, reads.approvers) : null;
  const tierLabel = !tier
    ? null
    : tier.to !== null
      ? t('approvalInbox:chain.tierUpTo', 'Approval, up to {{amount}}', { amount: formatShortMoney(tier.to, currency) })
      : tier.from > 0
        ? t('approvalInbox:chain.tierFrom', 'Approval, from {{amount}}', { amount: formatShortMoney(tier.from, currency) })
        : null;
  const broken = waits && reads.error;
  const loading = pending || (waits && reads.pending);
  return (
    <ApprovalChainStrip
      className={className}
      state={broken ? 'error' : loading ? 'loading' : 'ready'}
      onRetry={reads.refetch}
      chain={purchase && !broken && !loading ? purchaseChain(purchase, { t, tierLabel, viewerId: currentUser?.id }) : null}
    />
  );
};
