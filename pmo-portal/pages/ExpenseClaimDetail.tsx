import { ReturnedBanner } from '@/src/components/blocks/ReturnedBanner';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueueBack } from '@/src/hooks/useRowReturn';
import { useTranslation } from 'react-i18next';
import { FollowUpTaskButton } from '@/src/components/tasks/FollowUpTaskButton';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { metaLine } from '@/src/lib/ui/metaLine';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordStack } from '@/src/components/blocks/RecordSection';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { ActivityPanel } from '@/src/components/blocks/ActivityPanel';
import { ActivityTimeline, ActivityTimelineItem } from '@/src/components/blocks/ActivityTimeline';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { Figure } from '@/src/components/blocks/figures';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useNearOrIdle } from '@/src/hooks/useNearViewport';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission, useBuiltInRoleKey } from '@/src/auth/usePermission';
import {
  useExpenseAdvanceOutstanding, useExpenseClaim, useExpenseClaimLines, useExpenseClaimMutations, useExpenseClaimRoute,
} from '@/src/hooks/useExpenseClaims';
import { availableExpenseActions, settlementPreview } from '@/src/lib/expenses/expenseRules';
import { waitingRoleLabel } from '@/src/lib/approvals/waitingFor';
import { approvalRouteNote, approverName } from '@/src/lib/procurement/approvalRoute';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { formatCurrency, formatDay } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { statusLabel } from '@/src/lib/status/statusMap';
import { ExpenseDecisionBar } from './expenses/ExpenseDecisionBar';
import { ExpenseLinesCard } from './expenses/ExpenseLinesCard';
import { ExpenseReceiptsCard } from './expenses/ExpenseReceiptsCard';
import { ExpenseAttributionCard } from './expenses/ExpenseAttributionCard';
import { canAttributeExpenseClaim } from './expenses/canAttributeExpenseClaim';
import { ExpensePostingNote, ExpensePostingsCard } from './expenses/ExpensePostingsCard';
import { ExpenseClaimFormWithChoices } from './expenses/ExpenseClaimFormWithChoices';
import { expenseKindLabel } from './expenses/expenseLabels';

/** `/expenses/:claimId` (FR-EXP-063..065). Shows only the actions the server would allow; the RPCs decide. */
/** A card under the lines: its reads start when it comes near the visible edge or once the browser is idle (#3021). */
const WhenNear: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ref, near] = useNearOrIdle();
  return near ? <>{children}</> : <div ref={ref} />;
};

const ExpenseClaimDetail: React.FC = () => {
  const { t } = useTranslation(['common', 'expenseClaims', 'waitingList']);
  const { claimId } = useParams<{ claimId: string }>();
  const navigate = useNavigate();
  const userId = useAuth().currentUser?.id ?? null;
  const { realRole } = useEffectiveRole();
  const builtInRoleKey = useBuiltInRoleKey();
  const may = usePermission();
  const query = useExpenseClaim(claimId);
  const claim = query.data ?? null;
  const linesQuery = useExpenseClaimLines(claimId);
  const routeQuery = useExpenseClaimRoute(claimId, claim?.status);
  const outstandingQuery = useExpenseAdvanceOutstanding(claim?.kind === 'advance' ? claim.id : claim?.advance_id ?? null);
  const { update, transition } = useExpenseClaimMutations();
  const { toast } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const backLabel = t('expenses.detail.back', 'Expenses');
  // Followed from the approvals queue: Back returns to that same history entry (filters, scroll, row).
  const goBack = useQueueBack(() => navigate('/expenses'));

  if (query.isPending) {
    return (<><BackBar label={backLabel} phoneOnly onBack={goBack} /><ListState variant="loading" rows={5} /></>);
  }
  if (query.isError) {
    return (
      <>
        <BackBar label={backLabel} phoneOnly onBack={goBack} />
        <ListState variant="error" title={t('expenses.detail.errorTitle', 'This record could not be loaded.')}
          sub={t('expenses.detail.errorSub', 'Something went wrong fetching it. Try again.')} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!claim) {
    return (
      <AccessDenied variant="notFound" title={t('expenses.detail.notFoundTitle', 'Not found')}
        sub={t('expenses.detail.notFoundSub', "It doesn't exist, or it isn't yours and you don't approve spend.")}
        parent={backLabel} onBack={goBack} />
    );
  }

  const route = routeQuery.data ?? null;
  const outstanding = outstandingQuery.isError ? null : outstandingQuery.data ?? null;
  const allActions = availableExpenseActions({
    claim, userId, realRole, route, advanceOutstanding: claim.kind === 'advance' ? outstanding : null,
    // DD-IMP-7: the float's custodian (null when this float is not visible to the viewer: the ordinary rule shows, the RPC decides).
    floatCustodianId: claim.imprest_float_id ? claim.float?.custodian_id ?? null : null,
    builtInRoleKey,
  });
  const actions = allActions;
  const canEdit = may('edit', 'expenseClaim', { currentUserId: userId, record: { claimant_id: claim.claimant_id, status: claim.status } });
  const showRouteNote = claim.status === 'Submitted' && route !== null && route.route !== 'flat'
    && claim.claimant_id !== userId && !actions.includes('approve');
  const amount = Number(claim.amount);
  const paidSplit = settlementPreview(amount, Number(claim.advance_applied));
  const hasReturnDetails = claim.status === 'Rejected' || (claim.status === 'Draft' && !!(claim.rejected_at || claim.rejection_notes || claim.rejected_by));
  const canReopenFromBanner = claim.status === 'Rejected' && actions.includes('reopen');
  const reopenForEditing = async () => {
    try {
      await transition.mutateAsync({ id: claim.id, to: 'Draft' });
      toast(t('expenses.toast.reopened', 'Back to Draft'), claim.title, 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };
  const returnedToastLabel = statusLabel('expense', 'Rejected', t);
  // The record's one finding, under the title: where the claim is and who has it next (from fields and the route the page already reads).
  const lineCount = linesQuery.data?.length ?? 0;
  const approverNames = route && route.route !== 'admin' && route.approvers.length > 0
    ? route.approvers.map((a) => approverName(a, t)).join(t('expenseClaims:detail.statusLine.joiner', ' or ')) : null;
  const submitBlockedReason = claim.kind === 'claim' && linesQuery.isSuccess && lineCount === 0 ? t('expenseClaims:actions.submitNeedsLine', 'Add a line first') : undefined;
  // The held line: the claimant holds a draft or a returned claim, the approvers hold a submitted one. Nobody is named for the other states.
  const claimantName = claim.claimant?.full_name ?? null;
  const paidOn = claim.paid_on ?? claim.paid_at;
  let holderProps: RecordHolderLineProps | null = null;
  if (routeQuery.isError) holderProps = { state: 'failed', onRetry: () => void routeQuery.refetch() };
  else if (claim.status === 'Rejected' || claim.status === 'Draft') {
    holderProps = {
      holder: claimantName,
      next: hasReturnDetails ? t('expenseClaims:holder.nextReturned', 'edit it and send it again.')
        : claim.kind === 'claim' ? t('expenseClaims:holder.nextDraft', { defaultValue: 'send it for approval. {{count}} lines so far.', count: lineCount })
          : t('expenseClaims:holder.nextDraftAdvance', 'send it for approval.'),
    };
    if (!claimantName) holderProps.unavailable = t('expenseClaims:holder.claimantUnavailable', 'The claimant is not available to show.');
  } else if (claim.status === 'Submitted' && claim.submitted_at) {
    const next = t('expenseClaims:holder.nextDecide', { defaultValue: 'decide it. Waiting since {{date}}, lines locked.', date: formatDay(claim.submitted_at) });
    holderProps = approverNames
      ? { holder: approverNames, next, whoCanAct: actions.includes('approve') ? null : approverNames }
      : { unavailable: t('expenseClaims:holder.approverUnavailable', 'The approver is not available to show.'), next };
  } else if (claim.status === 'Approved') {
    // Pay: Finance or Admin, or the float's custodian for a site cash record (transition_expense_claim, expenseRules.ts).
    const payers = claim.imprest_float_id ? t('expenseClaims:holder.floatCustodian', 'the custodian of the site float') : waitingRoleLabel('roleFinanceAdmin', t);
    holderProps = { holder: payers, next: t('expenseClaims:holder.nextPay', 'mark it paid.'), whoCanAct: actions.includes('pay') ? null : payers };
  } else if (claim.status === 'Paid' && paidOn) {
    holderProps = { unavailable: t('expenseClaims:holder.paid', { defaultValue: 'Paid {{date}}. No next step.', date: formatDay(paidOn as string) }) };
  } else if (claim.status === 'Cancelled') holderProps = {};
  const showHolder = holderProps !== null || (actions.includes('submit') && submitBlockedReason);
  const menuItems = [
    ...(canEdit ? [{ key: 'edit', label: t('expenses.detail.editDetails', 'Edit details'), onSelect: () => setEditOpen(true) }] : []),
    ...(actions.includes('cancel') ? [{
      key: 'cancel', danger: true, onSelect: () => setCancelOpen(true),
      label: claim.kind === 'claim' ? t('expenseClaims:actions.cancelClaim', 'Cancel claim') : t('expenses.actions.cancel', 'Cancel'),
    }] : []),
  ];
  const money = (v: number) => formatCurrency(v, claim.currency, { precision: 'minor' });
  // Keep the total visible beside the decision before the reader reaches the lines.
  const projectValue = claim.project_id
    ? <Link to={`/projects/${claim.project_id}`} className="text-primary-text hover:underline" title={claim.project?.name}>{claim.project ? projectDisplayName(claim.project) : '—'}</Link>
    : t('expenses.overhead', 'Overhead');
  const stats: PageStat[] = [
    { label: t('expenses.detail.amount', 'Amount'), value: <span data-testid="expense-amount">{money(amount)}</span>, figure: true },
    { label: t('expenseClaims:detail.project', 'Project'), value: projectValue },
    { label: t('expenseClaims:detail.claimant', 'Claimant'), value: claim.claimant?.full_name ?? '—' },
    ...(claim.kind === 'claim' && claim.status === 'Paid' ? [
      { label: t('expenses.detail.advanceApplied', 'Advance applied'), value: <Figure>{money(paidSplit.applied)}</Figure> },
      { label: t('expenses.detail.cashPaid', 'Cash paid'), value: <Figure>{money(paidSplit.cash)}</Figure> },
    ] : []),
    ...(claim.kind === 'advance' && claim.status === 'Paid' ? [{ label: t('expenses.detail.outstanding', 'Outstanding'), value: outstanding === null ? '—' : <Figure>{money(outstanding)}</Figure> }] : []),
    ...(claim.payment_reference ? [{ label: t('expenses.detail.reference', 'Payment reference'), value: claim.payment_reference }] : []),
  ];
  const activityEvents = [
    { state: 'Paid', at: claim.paid_on ?? claim.paid_at },
    { state: 'Rejected', at: claim.rejected_at },
    { state: 'Approved', at: claim.approved_at },
    { state: 'Submitted', at: claim.submitted_at },
  ].filter((event) => event.at).sort((a, b) => Date.parse(b.at as string) - Date.parse(a.at as string));

  return (
    // Phone: the sticky action bar covers the page's foot, so the page reserves its height (published by the bar).
    <div className="max-sm:pb-[var(--mobile-action-bar-height,0px)]">
      <RecordShell
        headerCard
        sidePanel={<ActivityPanel title={t('expenseClaims:detail.activity', 'Activity')}>
          <ActivityTimeline>
            {activityEvents.map((event) => <ActivityTimelineItem key={event.state} icon={<span />}>
              <StatusPill record="expense" state={event.state} />
              <p className="mt-1 text-sm text-muted-foreground">{formatDay(event.at as string)}</p>
            </ActivityTimelineItem>)}
          </ActivityTimeline>
          {activityEvents.length === 0 && <StatusPill record="expense" state={claim.status} />}
        </ActivityPanel>}
        parentInBreadcrumb
        trail={[{ label: backLabel, href: '/expenses' }, { label: claim.title }]}
        back={{ label: backLabel, onBack: goBack, className: 'hidden max-[920px]:block', phoneOnly: false }}
        items={[{ value: 'overview', label: t('expenseClaims:detail.overview', 'Overview') }]}
        value="overview"
        onChange={() => {}}
        ariaLabel={t('expenseClaims:detail.sections', 'Expense sections')}
        idBase="expense-claim"
        header={<ExpenseDecisionBar claim={claim} actions={actions} advanceOutstanding={outstanding}
          submitBlockedReason={submitBlockedReason} hideReopen={canReopenFromBanner} returnedToastLabel={returnedToastLabel}
          cancelOpen={cancelOpen} onCancelOpenChange={setCancelOpen}
          renderHeader={(primary, secondary) => <FollowUpTaskButton type="expense_claim" recordId={claim.id} projectId={claim.project_id} defaultName={claim.claim_number ?? claim.title} finished={claim.status === 'Paid' || claim.status === 'Cancelled'}
          renderAction={(followUp) => <RecordHeader
        panelInset
        showAllStats
        dockPrimaryOnMobile
        leading={hasReturnDetails ? <ReturnedBanner record="expense" reason={claim.rejection_notes} person={claim.rejecter?.full_name} at={claim.rejected_at}
          action={canReopenFromBanner ? { label: t('expenses.actions.reopen', 'Edit and resubmit'), onClick: reopenForEditing, disabled: transition.isPending } : undefined} /> : undefined}
        holder={showHolder ? <>{holderProps && <RecordHolderLine testId="expense-status-line" {...holderProps} />}{actions.includes('submit') && submitBlockedReason && <span id={`${claim.id}-submit-reason`} className="text-sm text-muted-foreground">{submitBlockedReason}</span>}</> : undefined}
        primaryAction={primary}
        actionsOnTitleRow
        clampNameOnMobile
        name={claim.title}
        status={
          <span data-testid="expense-status" data-status={claim.status}>
            <StatusPill record="expense" state={claim.status} />
          </span>
        }
        meta={metaLine([
          claim.claim_number && <span className="record-id">{claim.claim_number}</span>,
          <span>{expenseKindLabel(claim.kind, t)}</span>,
          claim.budget_category && <span>{budgetCategoryLabel(claim.budget_category, t)}</span>,
        ])}
        stats={stats}
        menuItems={[...menuItems.filter((item) => !item.danger), ...secondary, ...(followUp ? [{ key: 'follow-up', ...followUp }] : []), ...menuItems.filter((item) => item.danger)]}
      >
        {claim.advance_id && (
          <p>
            <Link to={`/expenses/${claim.advance_id}`} className="text-primary-text hover:underline">
              {t('expenses.detail.linkedAdvance', 'Settles a cash advance')}
            </Link>
          </p>
        )}
        {claim.purpose && <p className="text-foreground">{claim.purpose}</p>}
        {showRouteNote && route && (
          <p data-testid="approval-route-note">{approvalRouteNote(route, claim.budget_category, t)}</p>
        )}
        {((claim.is_plan_exception && claim.status !== 'Draft') || route?.isException) && (
          <p data-testid="imprest-exception-note" role="note">
            <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill>{' '}
            {route === null ? t('imprest:exception.noRoute', 'This is outside the approved site cash plan, so a senior approver decides it.')
              : route.route === 'admin' ? t('imprest:exception.admin', 'This is outside the approved site cash plan. No senior approver can act on it, so an Admin decides it.')
              : t('imprest:exception.deciders', 'This is outside the approved site cash plan. Decided by: {{names}}.', { names: route.approvers.map((a) => a.fullName).join(t('imprest:exception.joiner', ', ')) })}
          </p>
        )}
        <ExpensePostingNote claimId={claim.id} />
      </RecordHeader>} />} />}
      >
      <div role="tabpanel" id={tabPanelId('expense-claim', 'overview')} aria-labelledby={tabId('expense-claim', 'overview')}><RecordStack>
        {claim.kind === 'claim' && (
          <ExpenseLinesCard claimId={claim.id} lines={linesQuery.data ?? []} isPending={linesQuery.isPending}
            isError={linesQuery.isError} onRetry={() => void linesQuery.refetch()} currency={claim.currency} editable={canEdit} />
        )}
        <WhenNear><ExpenseAttributionCard claim={claim} canEdit={canAttributeExpenseClaim(realRole, userId, claim)} /></WhenNear>
        <WhenNear><ExpenseReceiptsCard claimId={claim.id} canWrite={canEdit} /></WhenNear>
        <ExpensePostingsCard claimId={claim.id} noteInHeader />
      </RecordStack></div>
      </RecordShell>

      {editOpen && (
        <ExpenseClaimFormWithChoices
          kind={claim.kind}
          initial={{
            title: claim.title, projectId: claim.project_id, budgetCategory: claim.budget_category,
            purpose: claim.purpose, amount, advanceId: claim.advance_id, imprestFloatId: claim.imprest_float_id,
          }}
          onClose={() => setEditOpen(false)}
          onSubmit={async (input) => {
            await update.mutateAsync({
              id: claim.id, kind: claim.kind,
              patch: {
                title: input.title, purpose: input.purpose, projectId: input.projectId, budgetCategory: input.budgetCategory,
                amount: input.amount, advanceId: input.advanceId ?? null, imprestFloatId: input.imprestFloatId ?? null,
              },
            });
            setEditOpen(false);
          }}
        />
      )}
    </div>
  );
};

export default ExpenseClaimDetail;
