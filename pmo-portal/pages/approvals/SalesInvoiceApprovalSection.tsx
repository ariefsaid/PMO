import { useDecisionSuccess } from '@/src/components/blocks/decisionOutcomeContext';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionBar } from '@/src/components/blocks/DecisionBar';
import { useDecisionEvidenceBlocked } from '@/src/components/blocks/decisionBarContext';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';
import { useAuth } from '@/src/auth/useAuth';
import { useRevenueMutations } from '@/src/hooks/useRevenue';
import { useInvoicesAwaitingViewer } from '@/src/hooks/useInvoicesAwaitingViewer';
import { useCommandIntentMap } from '@/src/hooks/useCommandIntent';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { nativeRevenueHeadlines } from '@/src/lib/revenue/nativeRevenueErrors';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { SalesInvoiceApprovalRow, SalesInvoiceApprovalPreview } from './SalesInvoiceApprovalRow';
import { Button } from '@/src/components/blocks/ActionButton';
import { useProfileNames } from '@/src/hooks/useProfileNames';
import { useInvoiceProjectOptions } from '@/src/hooks/useFkOptions';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

/**
 * "Customer invoices awaiting you" on /approvals (#784 FR-NAR-006, DD-NAR-12): PMO drafts the viewer may approve — never
 * their own, by the same can() predicate as the Sales Invoices menu (the RPC is the authority). Each row opens the whole
 * invoice before Approve (I-1); Approve stays behind a confirm. Hidden when none, when the viewer cannot approve, or once
 * an ERP owns revenue; a failed read says so rather than showing a false "nothing".
 */
export const SalesInvoiceApprovalSection: React.FC<{ selectedInvoiceId?: string; onDecided?: () => string | void }> = ({ selectedInvoiceId, onDecided }) => {
  const { t } = useTranslation();
  const sourceBlocked = useDecisionEvidenceBlocked();
  const userId = useAuth().currentUser?.id;
  const { toast } = useToast();
  const decided = useDecisionSuccess();
  const { rows, isPending, isError, refetch } = useInvoicesAwaitingViewer();
  const search = useApprovalSearch();
  const projectOptions = useInvoiceProjectOptions();
  const selectedInvoice = selectedInvoiceId ? rows.find((row) => row.id === selectedInvoiceId) : undefined;
  const profiles = useProfileNames(Boolean(selectedInvoice?.pmo_native));
  const profileNeeded = selectedInvoice?.pmo_native === true;
  const ownInvoice = Boolean(userId && (selectedInvoice?.author_user_id === userId || selectedInvoice?.author_user_ids?.includes(userId)));
  const nativeEvidenceMissing = Boolean(profileNeeded && (!Array.isArray(selectedInvoice?.native_lines) || !Array.isArray(selectedInvoice?.author_user_ids)));
  const evidenceLoading = Boolean(projectOptions.isPending || (profileNeeded && profiles.isPending));
  const evidenceFailed = Boolean(nativeEvidenceMissing || projectOptions.isError || (!projectOptions.isPending && !projectOptions.data) || (selectedInvoice?.project_id && projectOptions.data && !projectOptions.data.some((p) => p.value === selectedInvoice.project_id)) || (profileNeeded && (profiles.isError || (!profiles.isPending && (!selectedInvoice?.author_user_id || !profiles.data?.some((p) => p.id === selectedInvoice.author_user_id))))));
  const evidenceUnavailable = sourceBlocked || evidenceLoading || evidenceFailed;
  const projectNames = useMemo(() => new Map((projectOptions.data ?? []).map((project) => [project.value, project.contractualName])), [projectOptions.data]);
  const visibleRows = useMemo(() => rows.filter((row) => (
    selectedInvoiceId ? row.id === selectedInvoiceId : matchesApprovalSearch(
      search, row.si_number, row.customer_name, row.reference_number, projectNames.get(row.project_id ?? ''),
    )
  )), [rows, search, projectNames, selectedInvoiceId]);
  const { submitInvoice } = useRevenueMutations();
  const intents = useCommandIntentMap();
  const [target, setTarget] = useState<SalesInvoiceRow | null>(null);

  if (isPending) return <div className="mb-4"><ListState variant="loading" rows={3} />
    {selectedInvoiceId && <DecisionBar><Button variant="primary" disabled>{t('financeCopy.approve', 'Approve')}</Button></DecisionBar>}
  </div>;
  if (isError) {
    return (
      <div className="mb-4">
        <ListState variant="error" title={t('approvals.salesInvoices.errorTitle', 'Invoices awaiting you could not be loaded.')}
          sub={t('approvals.salesInvoices.errorSub', 'Procurement and timesheets below are unaffected.')} onRetry={() => void refetch()} />
        {selectedInvoiceId && <DecisionBar><div className="flex flex-wrap items-center gap-2">{!sourceBlocked && <span role="status">{t('procurement:approvalRow.evidenceNotLoaded', 'Evidence has not loaded.')}</span>}<Button variant="primary" disabled>{t('financeCopy.approve', 'Approve')}</Button></div></DecisionBar>}
      </div>
    );
  }
  if (visibleRows.length === 0) return null;

  const onConfirm = async () => {
    if (!target || (selectedInvoiceId && (evidenceUnavailable || ownInvoice))) return;
    const key = `approve:${target.id}`;
    try {
      await submitInvoice.mutateAsync({ siId: target.id, intent: intents.intentFor(key) });
      intents.release(key);
      if (target.pmo_native) safeTrack(() => trackJobDone('AR-2'));
      const nextTitle = onDecided?.();
      const name = target.customer_name ?? target.id;
      decided(t('financeCopy.invoiceApproved', 'Invoice approved'), nextTitle ? `${name}. ${t('approvalInbox:nextItem', 'Next: {{title}}', { title: nextTitle })}` : name);
      setTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err, nativeRevenueHeadlines(t));
      setTarget(null);
      toast(headline, detail, 'warning');
    }
  };

  return (
    <section aria-label={t('approvals.salesInvoices.label', 'Customer invoices awaiting you')} className="mb-4">
      {/* M-8: the same overline heading as the other sections above the queue. */}
      <h2 className="mb-2 text-control font-semibold text-muted-foreground">
        {t('approvals.salesInvoices.heading', 'Customer invoices awaiting you ({{count}})', { count: visibleRows.length })}
      </h2>
      <Card>
        <ul className="divide-y divide-border">
          {visibleRows.map((inv) => (
            <li key={inv.id}>
              {selectedInvoiceId ? <div className="space-y-3 p-4">
                {evidenceFailed && <ListState variant="error" title={t('approvalInbox:evidenceFailureTitle', 'Decision evidence could not be loaded.')}
                  onRetry={() => { void projectOptions.refetch(); if (profileNeeded) void profiles.refetch(); }} />}
                {ownInvoice && <p role="status" className="text-control text-muted-foreground">{t('approvalInbox:ownInvoice', 'You helped prepare this invoice. Another user must approve it.')}</p>}
                <SalesInvoiceApprovalPreview inv={inv} />
                <DecisionBar><div className="flex w-full flex-wrap items-center justify-end gap-2">
                  {evidenceFailed && <p role="status" className="text-control text-muted-foreground">{t('procurement:approvalRow.evidenceNotLoaded', 'Evidence has not loaded.')}</p>}
                  <Button variant="primary" disabled={evidenceUnavailable || ownInvoice} onClick={() => setTarget(inv)}>{t('financeCopy.approve', 'Approve')}</Button>
                </div></DecisionBar>
              </div> : <SalesInvoiceApprovalRow inv={inv} onApprove={setTarget} />}
            </li>
          ))}
        </ul>
      </Card>
      <ConfirmDialog
        open={!!target}
        title={t('financeCopy.approveInvoiceNamed', 'Approve the invoice for {{customer}}?', { customer: target?.customer_name ?? '' })}
        description={t('financeCopy.approveInvoiceBody', 'Approving issues the invoice: it gets its number, becomes Unpaid and can receive payments. Its author cannot approve it.')}
        confirmLabel={t('financeCopy.approveInvoice', 'Approve invoice')}
        loading={submitInvoice.isPending}
        confirmDisabled={Boolean(selectedInvoiceId && (evidenceUnavailable || ownInvoice))}
        onConfirm={onConfirm}
        onCancel={() => setTarget(null)}
      />
    </section>
  );
};
