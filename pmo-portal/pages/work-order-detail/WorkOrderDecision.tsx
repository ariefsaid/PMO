import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkOrderChecks } from '@/src/hooks/useWorkOrderChecks';
import { useWorkOrderMutations } from '@/src/hooks/useWorkOrders';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { isOverCommitmentRefusal, type WorkOrderRow } from '@/src/lib/db/workOrders';
import { OpenChecksWarning } from './OpenChecksWarning';

/**
 * The work order's decision on its own page (#2898, #3024): Issue a Draft (the header's one filled action), Cancel it
 * with a reason, or (Admin only, #3024) Reopen a Closed work order that has no confirmed final acceptance. Open checks
 * never block Issue. `can('transition', 'workOrder')` and `can('reopen', 'workOrder', …)` are UX gates;
 * transition_work_order, cancel_work_order and reopen_work_order decide.
 */
export function useWorkOrderDecision(
  row: (Pick<WorkOrderRow, 'id' | 'project_id' | 'status' | 'title' | 'issue_eligibility'> & {
    closing_acceptance_id?: string | null;
  }) | null,
) {
  const { t } = useTranslation(['workOrders', 'project']);
  const may = usePermission();
  const { toast } = useToast();
  const projectId = row?.project_id ?? '';
  const canTransition = Boolean(row) && may('transition', 'workOrder');
  const canReopen = Boolean(row)
    && may('reopen', 'workOrder', { record: { status: row?.status, closing_acceptance_id: row?.closing_acceptance_id } });
  const isDraft = row?.status === 'Draft';
  const { transition, cancel, reopen } = useWorkOrderMutations(projectId);
  const [issueOpen, setIssueOpen] = useState(false);
  const [overCommit, setOverCommit] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [error, setError] = useState<string>();

  // #3847: read only while the Issue confirm is open; the confirm waits for it, whatever it then says.
  const checksLoading = useWorkOrderChecks(projectId, issueOpen && row ? row.id : '').isPending;

  const eligible = row?.issue_eligibility === 'allowed';
  const message = (err: unknown) => { const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true }); return detail ? `${headline} ${detail}` : headline; };
  const close = () => { setIssueOpen(false); setOverCommit(null); setCancelOpen(false); setReopenOpen(false); setError(undefined); };

  const issue = (ack: boolean) => {
    if (!row) return;
    setError(undefined);
    transition.mutate({ id: row.id, to: 'Issued', ...(ack ? { overCommitAck: true } : {}) }, {
      onSuccess: () => { toast(t('project:projectDetail.workOrders.toast.transitioned', 'Work order updated'), row.title, 'success'); close(); },
      onError: (err) => { if (!ack && isOverCommitmentRefusal(err)) setOverCommit(err instanceof Error ? err.message : ''); else setError(message(err)); },
    });
  };

  const primaryAction = canTransition && isDraft && eligible
    ? <Button variant="primary" onClick={() => setIssueOpen(true)}><Icon name="arrow-up" />{t('decision.issue', 'Issue work order')}</Button>
    : undefined;
  const menuItems: RecordMenuItem[] = [
    ...(canTransition && (isDraft || row?.status === 'Issued')
      ? [{ key: 'cancel', label: t('decision.cancel', 'Cancel work order'), danger: true, onSelect: () => setCancelOpen(true) }]
      : []),
    ...(canReopen
      ? [{ key: 'reopen', label: t('decision.reopen', 'Reopen work order'), onSelect: () => setReopenOpen(true) }]
      : []),
  ];

  const dialogs = row && (
    <>
      {issueOpen && (
        <ConfirmDialog open
          title={overCommit !== null ? t('project:projectDetail.workOrders.confirm.overCommit.title', 'This would go past the contract ceiling') : t('project:projectDetail.workOrders.confirm.issue.title', 'Issue this work order?')}
          description={overCommit !== null
            ? <div className="flex flex-col gap-2"><p>{overCommit}</p><p>{t('project:projectDetail.workOrders.confirm.overCommit.body', 'You may still issue it. If you do, your name and the time are recorded on this work order as the person who chose to over-commit.')}</p></div>
            : <div className="flex flex-col gap-2">
                <p>{t('project:projectDetail.workOrders.confirm.issue.body', 'It gets our WO number, starts drawing down the project’s contract, and its content is frozen from then on. Amending an issued work order means cancelling it and raising a replacement.')}</p>
                <OpenChecksWarning projectId={projectId} workOrderId={row.id} />
              </div>}
          confirmLabel={overCommit !== null ? t('project:projectDetail.workOrders.confirm.overCommit.confirm', 'Acknowledge and issue') : t('project:projectDetail.workOrders.confirm.issue.confirm', 'Issue work order')}
          tone={overCommit !== null ? 'destructive' : 'default'}
          confirmDisabled={overCommit === null && checksLoading}
          loading={transition.isPending} error={error}
          onConfirm={() => issue(overCommit !== null)} onCancel={close} />
      )}
      <ReasonDialog open={cancelOpen} kind="reject" maxLength={500}
        title={t('project:projectDetail.workOrders.confirm.cancel.title', 'Cancel this work order?')}
        label={t('decision.cancelReason', 'Reason for cancelling')}
        helper={t('decision.cancelHelper', 'Cancelling is final. The reason stays on the work order.')}
        confirmLabel={t('project:projectDetail.workOrders.confirm.cancel.confirm', 'Cancel work order')}
        loading={cancel.isPending} error={error}
        onConfirm={(reason) => { setError(undefined); cancel.mutate({ id: row.id, reason }, { onSuccess: () => { toast(t('project:projectDetail.workOrders.toast.transitioned', 'Work order updated'), row.title, 'success'); close(); }, onError: (err) => setError(message(err)) }); }}
        onCancel={close} />
      <ReasonDialog open={reopenOpen} kind="return" maxLength={500}
        title={t('decision.reopenTitle', 'Reopen this work order?')}
        label={t('decision.reopenReason', 'Reason for reopening')}
        helper={t('decision.reopenHelper', 'Returns this work order to Issued. The reason is recorded in the audit trail.')}
        confirmLabel={t('decision.reopenConfirm', 'Reopen work order')}
        loading={reopen.isPending} error={error}
        onConfirm={(reason) => { setError(undefined); reopen.mutate({ id: row.id, reason }, { onSuccess: () => { toast(t('decision.reopenedToast', 'Work order reopened'), row.title, 'success'); close(); }, onError: (err) => setError(message(err)) }); }}
        onCancel={close} />
    </>
  );
  return { primaryAction, menuItems, dialogs };
}
