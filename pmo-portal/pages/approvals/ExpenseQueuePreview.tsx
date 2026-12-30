import { StatusPill } from '@/src/components/blocks/StatusPill';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useBuiltInRoleKey } from '@/src/auth/usePermission';
import { APPROVER_ROLES } from '@/src/auth/policy';
import { useExpenseClaimLines, type ExpenseClaimAwaiting } from '@/src/hooks/useExpenseClaims';
import { useExpenseReceipts } from '@/src/hooks/useExpenseReceipts';
import { availableExpenseActions } from '@/src/lib/expenses/expenseRules';
import { formatCurrency } from '@/src/lib/format';
import { ExpenseDecisionBar } from '../expenses/ExpenseDecisionBar';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Icon } from '@/src/components/blocks/Icon';
import { ExpenseClaimEvidencePreview } from './ExpenseClaimApprovalSection';

export const ExpenseQueuePreview: React.FC<{ row: ExpenseClaimAwaiting; onDecided?: () => string | void }> = ({ row, onDecided }) => {
  const { t } = useTranslation(['procurement', 'expenseClaims', 'imprest', 'approvalInbox']);
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  const builtInRoleKey = useBuiltInRoleKey();
  const { claim, route } = row;
  const lines = useExpenseClaimLines(claim.id);
  const { list } = useExpenseReceipts(claim.id);
  const unavailable = lines.isPending || lines.isError || !lines.data || list.isPending || list.isError || !list.data;
  const own = Boolean(currentUser?.id && claim.claimant_id === currentUser.id);
  const actions = availableExpenseActions({ claim, userId: currentUser?.id, realRole, route, floatCustodianId: claim.imprest_float_id ? claim.float?.custodian_id ?? null : null, builtInRoleKey }).filter((action) => action === 'approve' || action === 'reject');
  return <div className="space-y-4">
    {route?.isException && <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill>}
    {own && <StatusNotice tone="neutral" layout="row" role="note" className="items-center"><Icon name="lock" aria-hidden className="shrink-0" />{t('approvalInbox:ownExpense', 'You submitted this claim. Another user must approve it.')}</StatusNotice>}
    <ExpenseClaimEvidencePreview claim={claim} />
    {lines.data && lines.data.length > 0 && <section>
      <h3 className="mb-2 text-control font-semibold text-muted-foreground">{t('procurement:approvalRow.details', 'Details')}</h3>
      <ul aria-label={t('procurement:approvalRow.details', 'Details')} className="divide-y divide-border">{lines.data.map((line) => <li key={line.id} className="flex items-baseline justify-between gap-3 py-2 text-control"><span className="min-w-0">{line.description}</span><span className="shrink-0 tabular-nums">{formatCurrency(Number(line.amount), claim.currency, { precision: 'minor' })}</span></li>)}</ul>
    </section>}
    {unavailable && !lines.isPending && !list.isPending && <>
      <ListState variant="error" title={t('approvalInbox:evidenceFailureTitle', 'Decision evidence could not be loaded.')}
        onRetry={() => { void lines.refetch(); void list.refetch(); }} />
      <DecisionBar><span role="status" className="text-control text-muted-foreground">{t('approvalRow.evidenceNotLoaded', 'Evidence has not loaded. Reload it before you decide.')}</span></DecisionBar>
    </>}
    {own && realRole && APPROVER_ROLES.includes(realRole) && builtInRoleKey !== 'billing_officer' ? (
      <DecisionBar><div className="flex w-full flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <span className="text-control text-muted-foreground">{t('approvalInbox:ownRequestRule', 'Approving your own request is not allowed.')}</span>
        <div className="flex gap-2"><Button variant="outline" disabled>{t('common:expenses.actions.reject', 'Reject')}</Button><Button variant="primary" disabled>{t('common:expenses.actions.approve', 'Approve')}</Button></div>
      </div></DecisionBar>
    ) : <ExpenseDecisionBar claim={claim} actions={actions} advanceOutstanding={null} decisionDisabled={unavailable} onDecided={onDecided} />}
  </div>;
};
