import { StatusPill } from '@/src/components/blocks/StatusPill';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useBuiltInRoleKey } from '@/src/auth/usePermission';
import { useExpenseClaimLines, type ExpenseClaimAwaiting } from '@/src/hooks/useExpenseClaims';
import { useExpenseReceipts } from '@/src/hooks/useExpenseReceipts';
import { availableExpenseActions } from '@/src/lib/expenses/expenseRules';
import { formatCurrency } from '@/src/lib/format';
import { ExpenseDecisionBar } from '../expenses/ExpenseDecisionBar';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { ListState } from '@/src/components/blocks/ListState';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { Icon } from '@/src/components/blocks/Icon';
import { EvidenceFrame } from '@/src/components/blocks/InlinePreviewPanel';
import { ExpenseClaimEvidencePreview } from './ExpenseClaimApprovalSection';

export const ExpenseQueuePreview: React.FC<{ row: ExpenseClaimAwaiting; onDecided?: () => string | void }> = ({ row, onDecided }) => {
  const { t } = useTranslation(['procurement', 'expenseClaims', 'imprest']);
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
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-control text-muted-foreground">
          {claim.claim_number && <span className="record-id">{claim.claim_number}</span>}
          {route?.isException && <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill>}
        </div>
        <h2 className="text-lg font-semibold tracking-[-0.01em]">{claim.title}</h2>
      </div>
      <Link data-return-open="record" to={`/expenses/${claim.id}`} className={buttonClasses('ghost', 'sm', 'text-primary-text')}>{t('expenseClaims:approvals.openClaim', 'Open claim')} ›</Link>
    </div>
    {own && <GateNotice variant="blocked"><Icon name="lock" aria-hidden />{t('approvalRow.ownRequest', 'You submitted this request. Another user must approve it.')}</GateNotice>}
    <ExpenseClaimEvidencePreview claim={claim} />
    {lines.data && lines.data.length > 0 && <ul aria-label={t('procurement:approvalRow.lineItems', 'Line items')} className="space-y-1.5">{lines.data.map((line) => <EvidenceFrame as="li" key={line.id} className="flex items-baseline justify-between gap-3 text-control"><span className="min-w-0">{line.description}</span><span className="shrink-0 tabular-nums">{formatCurrency(Number(line.amount), claim.currency, { precision: 'minor' })}</span></EvidenceFrame>)}</ul>}
    {unavailable && !lines.isPending && !list.isPending && <>
      <ListState variant="error" title={t('approvalInbox:evidenceFailureTitle', "Couldn't load decision evidence")}
        onRetry={() => { void lines.refetch(); void list.refetch(); }} />
      <DecisionBar><span role="status" className="text-control text-muted-foreground">{t('approvalRow.evidenceNotLoaded', 'Evidence has not loaded.')}</span></DecisionBar>
    </>}
    {own && realRole && ['Admin', 'Executive', 'Finance', 'Project Manager'].includes(realRole) && builtInRoleKey !== 'billing_officer' ? (
      <DecisionBar><div className="flex w-full justify-end gap-2"><Button variant="primary" disabled>{t('common:expenses.actions.approve', 'Approve')}</Button></div></DecisionBar>
    ) : <ExpenseDecisionBar claim={claim} actions={actions} advanceOutstanding={null} decisionDisabled={unavailable} onDecided={onDecided} />}
  </div>;
};
