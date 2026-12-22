import { useDecisionSuccess, useQueueReasonCopy } from '@/src/components/blocks/decisionOutcomeContext';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
/**
 * AC-IFW-PROC-01 / AC-IFW-PROC-02
 *
 * Expand-in-place procurement approval row — mirrors the ApprovalsQueue (timesheet)
 * expand pattern. A disclosure button reveals:
 *   • DecisionSupportPanel (budget impact)
 *   • Line items from the procurement detail
 *   • Adjacent Approve / Reject actions (staged through ConfirmDialog)
 *
 * No navigation away from the inbox. `transition_procurement` RPC is the SoD
 * authority; `can('transition','procurement')` is the UX-only gate (ADR-0016).
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useRowReturnState } from '@/src/hooks/useRowReturn';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { ConfirmDialog, ReasonDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import {
  useProcurementDetail,
  useProcurementMutations,
} from '@/src/hooks/useProcurementDetail';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { formatDay, formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { DecisionSupportPanel } from '@/src/components/procurement/DecisionSupportPanel';
import { useAuth } from '@/src/auth/useAuth';
import { ProcurementFilesSubsection, type EmbeddedProcurementFile } from '@/pages/procurement/ProcurementFilesSubsection';
import type { ProcPhase } from '@/src/lib/db/procurementFiles';

type PendingAction = 'Approved' | 'Rejected';

export interface ProcurementApprovalPreviewProps {
  row: ProcurementWithRefs;
  surface?: 'panel' | 'inline';
  /** Called on a plain click of "Open procurement", so the queue can restore its selection on return. */
  onOpenRecord?: (event: React.MouseEvent) => void;
  onDecided?: () => string | void;
  /** The queue already shows requester and amount in its facts line, so the header keeps only the status. */
  factsShown?: boolean;
}

export const ProcurementApprovalPreview: React.FC<ProcurementApprovalPreviewProps> = ({
  row,
  surface = 'panel',
  onOpenRecord,
  onDecided,
  factsShown = false,
}) => {
  const returnState = useRowReturnState();
  const { t } = useTranslation('procurement');
  const { currentUser } = useAuth();
  const may = usePermission();
  const { toast } = useToast();
  const decided = useDecisionSuccess();
  const reasonCopy = useQueueReasonCopy('return', row.title);
  const queryClient = useQueryClient();
  const detail = useProcurementDetail(row.id, { lean: true });
  const { transition } = useProcurementMutations(row.id);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [budgetEvidence, setBudgetEvidence] = useState<'ready' | 'loading' | 'error'>('loading');

  const canTransition = may('transition', 'procurement');
  const isInline = surface === 'inline';
  const ownRequest = Boolean(currentUser?.id && row.requested_by_id === currentUser.id);
  const sourceBlocked = useDecisionEvidenceBlocked();
  const attachmentSets: unknown[] = detail.data ? [detail.data.purchase_requests, detail.data.rfqs, detail.data.quotations,
    detail.data.purchase_orders, detail.data.receipts, detail.data.invoices, detail.data.payments] : [];
  const attachmentDataMissing = attachmentSets.some((records) => !Array.isArray(records)
    || records.some((record: { files?: unknown }) => !Array.isArray(record.files)));
  const detailMissing = !detail.data || !Array.isArray(detail.data.items) || attachmentDataMissing;
  const evidenceUnavailable = sourceBlocked || detail.isPending || detail.isError || detailMissing || budgetEvidence !== 'ready';
  useEffect(() => { if (evidenceUnavailable) { setPending(null); setDecisionError(null); } }, [evidenceUnavailable]);

  const money = (amount: number) => formatTableMoney(amount, row.currency) ?? '—';
  const groups: Array<{ phase: ProcPhase; rows: Array<{ id: string; files?: EmbeddedProcurementFile[] }> }> = [
    { phase: 'purchase_request', rows: detail.data?.purchase_requests ?? [] },
    { phase: 'rfq', rows: detail.data?.rfqs ?? [] },
    { phase: 'quotation', rows: detail.data?.quotations ?? [] },
    { phase: 'purchase_order', rows: detail.data?.purchase_orders ?? [] },
    { phase: 'receipt', rows: detail.data?.receipts ?? [] },
    { phase: 'invoice', rows: detail.data?.invoices ?? [] },
    { phase: 'payment', rows: detail.data?.payments ?? [] },
  ];
  const attachments = groups.flatMap(({ phase, rows }) => rows.flatMap((parent) => {
    const files = (parent.files ?? []).filter((file) => !file.archived_at);
    return files.length ? [{ phase, parentId: parent.id, files }] : [];
  }));

  const handleConfirm = async (reason?: string) => {
    if (!pending || evidenceUnavailable || (pending === 'Approved' && ownRequest)) return;
    const action = pending;
    setDecisionError(null);
    try {
      await transition.mutateAsync(
        { to: action, ...(action === 'Rejected' ? { notes: (reason ?? '').trim() } : {}) },
      );
      setPending(null);
      queryClient.invalidateQueries({ queryKey: ['procurements', currentUser?.org_id] });
      const nextTitle = onDecided?.();
      const decisionDetail = action === 'Approved'
        ? t('approvalRow.approvedDetail', '{{title}} has been approved', { title: row.title })
        : t('approvalRow.returnedDetail', '{{title}} has been returned', { title: row.title });
      decided(
        action === 'Approved'
          ? t('approvalRow.approved', 'Procurement approved')
          : t('approvalRow.returned', 'Procurement returned'),
        nextTitle ? `${decisionDetail}. ${t('approvalRow.nextItem', 'Next: {{title}}', { title: nextTitle })}` : decisionDetail,
      );
    } catch (err) {
      const { headline, detail: errDetail } = classifyMutationError(err);
      setDecisionError(errDetail ? joinSentences(headline, errDetail) : headline);
      toast(headline, errDetail, 'warning');
    }
  };

  const actionCluster = canTransition ? (
    <>
      <Button
        variant="outline"
        className="max-sm:min-h-11"
        onClick={() => { setDecisionError(null); setPending('Rejected'); }}
        loading={transition.isPending}
        disabled={evidenceUnavailable}
      >
        {t('approvalRow.returnShort', 'Return')}
      </Button>
      <Button
        variant="primary"
        className="max-sm:min-h-11"
        onClick={() => { setDecisionError(null); setPending('Approved'); }}
        loading={transition.isPending}
        disabled={evidenceUnavailable || ownRequest}
      >
        <Icon name="check" />
        {t('approvalRow.approve', 'Approve')}
      </Button>
    </>
  ) : null;

  return (
    <>
      <div className={isInline ? 'space-y-3' : 'flex h-full flex-col'}>
                {ownRequest && <p role="status" className="text-control text-muted-foreground">{t('approvalRow.ownRequest', 'You submitted this request. Another user must approve it.')}</p>}
        {!factsShown && (
        <div className={isInline ? 'space-y-3' : 'border-b border-border bg-background pb-4 max-lg:sticky max-lg:top-0 max-lg:z-10 max-lg:pt-2'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-control text-muted-foreground">
                {(row.code ?? row.pr_number) && <><span className="record-id">{row.code ?? row.pr_number}</span><span>·</span></>}
                <ProjectNameLink
                  projectId={row.project_id}
                  name={row.project ? projectDisplayName(row.project) : null}
                  legalName={row.project?.name}
                  className="text-control"
                />
                <span>·</span>
                <span>{formatDay(row.created_at)}</span>
              </div>
              <h2 className="text-lg font-semibold tracking-[-0.01em]">{row.title}</h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-control text-muted-foreground">
                {!factsShown && <>
                  <span>{row.requested_by?.full_name ?? t('approvalRow.unknownRequester', 'Unknown requester')}</span>
                  <span className="tabular font-medium text-foreground">
                    {money(row.total_value)}
                  </span>
                </>}
                <StatusPill record="procurement" state={row.status} />
              </div>
            </div>
            {!isInline && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Link
                  to={`/procurement/${row.id}`}
                  state={returnState}
                  data-return-open="open"
                  onClick={onOpenRecord}
                  aria-label={t('approvalRow.open', 'Open procurement')}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-control font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  {t('approvalRow.open', 'Open procurement')}
                </Link>
              </div>
            )}
          </div>
        </div>
        )}

        <div className={isInline ? 'space-y-3' : factsShown ? 'min-h-0 flex-1 space-y-4' : 'min-h-0 flex-1 space-y-4 overflow-y-auto pt-4'}>
          {detail.isPending ? (
            <ListState variant="loading" rows={3} />
          ) : detail.isError || detailMissing ? (
            <ListState
              variant="error"
              title={t('approvalRow.loadError', 'Procurement details could not be loaded.')}
              sub={t('approvalRow.loadErrorSub', 'Something went wrong fetching the budget impact and line items.')}
              onRetry={() => detail.refetch()}
            />
          ) : detail.data ? (
            <>
              <DecisionSupportPanel
                projectId={detail.data.project_id}
                totalValue={detail.data.total_value}
                projectName={detail.data.project ? projectDisplayName(detail.data.project) : undefined}
                projectLegalName={detail.data.project?.name}
                projectStatus={detail.data.project?.status}
                onEvidenceStateChange={setBudgetEvidence}
                onEvidenceRetry={() => {
                  void queryClient.invalidateQueries({ queryKey: ['external-domain-ownership', currentUser?.org_id] });
                  void queryClient.invalidateQueries({ queryKey: ['org-reads-erp-ledger', currentUser?.org_id] });
                }}
                captionInTooltip
                queueLine={factsShown}
                flush
                status={detail.data.status}
                currency={detail.data.currency}
              />

              {attachments.length === 0 && <section>
                <h3 className="mb-2 text-control font-semibold text-muted-foreground">{t('approvalRow.attachments', 'Attachments')}</h3>
                <p className="text-control text-muted-foreground">{t('approvalRow.noAttachments', 'No attachments')}</p>
              </section>}
              {attachments.length > 0 && <section>
                <h3 className="mb-2 text-control font-semibold text-muted-foreground">{t('approvalRow.attachments', 'Attachments')}</h3>
                {attachments.map(({ phase, parentId, files }) => <ProcurementFilesSubsection key={`${phase}:${parentId}`} phase={phase} parentId={parentId} procurementId={row.id} uploadedById={currentUser?.id ?? null} canWrite={false} files={files} hideHeading />)}
              </section>}

              {detail.data.items.length > 0 && (
                <section>
                  <h3 className="mb-2 text-control font-semibold text-muted-foreground">
                    {t('approvalRow.details', 'Details')}
                  </h3>
                  <ul className="divide-y divide-border" aria-label={t('approvalRow.details', 'Details')}>
                    {detail.data.items.map((item) => {
                      const lineTotal = item.amount ?? item.quantity * item.rate;
                      return (
                        <li
                          key={item.id}
                          className="flex items-baseline justify-between gap-3 py-2 text-control"
                        >
                          <span className="min-w-0 truncate">{item.name}</span>
                          <span className="shrink-0 tabular text-muted-foreground">
                            {/* #2089: the quantity renders in the viewer's locale, grouped. */}
                            {formatNumberExact(item.quantity)} × {money(item.rate)} ={' '}
                            <span className="font-medium text-foreground">
                              {money(lineTotal)}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

            </>
          ) : null}
        </div>

        {(canTransition || isInline) && (
          <DecisionBar><div role="group" aria-label={t('approvalRow.decisionFor', 'Decision for {{title}}', { title: row.title })} className="flex w-full flex-wrap items-center justify-end gap-2">
            {isInline && <Link
              to={`/procurement/${row.id}`}
              state={returnState}
              data-return-open="open"
              onClick={onOpenRecord}
              aria-label={t('approvalRow.open', 'Open procurement')}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-control font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              {t('approvalRow.open', 'Open procurement')}
            </Link>}
            {evidenceUnavailable && !detail.isPending && (detail.isError || detailMissing || budgetEvidence === 'error') && <span role="status" className="text-control text-muted-foreground">{t('approvalRow.evidenceNotLoaded', 'Evidence has not loaded. Reload it before you decide.')}</span>}
            {actionCluster}
          </div></DecisionBar>
        )}
      </div>

      {pending === 'Approved' && (
        <ConfirmDialog
          open
          title={t('approvalRow.approveTitle', 'Approve {{title}}?', { title: row.title })}
          description={t('approvalRow.approveDescription', 'Approve {{title}} ({{amount}})? This will advance the procurement to the ordering stage.', {
            title: row.title,
            amount: money(row.total_value),
          })}
          confirmLabel={t('approvalRow.approve', 'Approve')}
          loading={transition.isPending}
          error={decisionError}
          onCancel={() => { setPending(null); setDecisionError(null); }}
          onConfirm={() => handleConfirm()}
        />
      )}
      {/* The one Return dialog. A refused purchase can be revised and resubmitted, so it reads "Return"; the stored state and the transition payload stay "Rejected". */}
      <ReasonDialog
        open={pending === 'Rejected'}
        kind="return"
        actionsInlineOnMobile
        {...reasonCopy}
        subject={t('approvalRow.rejectSubject', 'purchase request')}
        context={`${row.title} · ${money(row.total_value)}`}
        loading={transition.isPending}
        error={decisionError}
        onConfirm={(reason) => handleConfirm(reason)}
        onCancel={() => { setPending(null); setDecisionError(null); }}
      />
    </>
  );
};

