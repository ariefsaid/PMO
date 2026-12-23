import { expenseKindLabel } from '../expenses/expenseLabels';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useExpenseClaimsAwaitingDecision, type ExpenseClaimAwaiting } from '@/src/hooks/useExpenseClaims';
import { claimsAwaitingViewer } from '@/src/lib/expenses/expenseRules';
import { formatCurrency } from '@/src/lib/format';
import { ReceiptPreviewButton } from '@/src/components/documents/targets/ReceiptPreviewButton';
import { useExpenseReceipts } from '@/src/hooks/useExpenseReceipts';
import type { ExpenseReceiptRow } from '@/src/lib/db/expenseReceipts';
import { useRowReturn, useRowReturnState } from '@/src/hooks/useRowReturn';
import { useApprovalSearch } from './ApprovalSearchContext';
import { matchesApprovalSearch } from './approvalSearch';

const receiptName = (path: string) => path.split('/').pop() || path;

export const ExpenseClaimEvidencePreview: React.FC<{ claim: ExpenseClaimAwaiting['claim'] }> = ({ claim }) => {
  const { t } = useTranslation(['common', 'expenseClaims']);
  const { list, download } = useExpenseReceipts(claim.id);
  const files: ExpenseReceiptRow[] = list.data ?? [];

  const downloadOriginal = async (path: string) => {
    const url = await download(path, { download: true });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  if (list.isPending) return <p className="px-4 py-2 text-control text-muted-foreground">{t('expenses.approvals.receiptsLoading', 'Loading receipts…')}</p>;
  if (list.isError) return <p role="alert" className="px-4 py-2 text-control text-destructive-text">{t('expenses.approvals.receiptsError', 'Receipts could not be loaded.')}</p>;
  if (files.length === 0) return <p className="px-4 py-2 text-control text-muted-foreground">{t('expenses.approvals.noReceipts', 'No receipts attached.')}</p>;

  return (
    <div className="border-t border-border px-4 py-3">
      <DecisionContextSummary
        identity={claim.claim_number ?? claim.title}
        amount={formatCurrency(Number(claim.amount), claim.float?.currency ?? claim.currency)}
      />
      <ul className="mt-3 space-y-2">
      {files.map((file) => {
        const name = receiptName(file.file_path);
        return <li key={file.id} className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-control" title={name}>{name}</span>
          <ReceiptPreviewButton id={file.id} fileName={name} filePath={file.file_path} getSignedUrl={download} onDownload={() => downloadOriginal(file.file_path)} />
        </li>;
      })}
      </ul>
    </div>
  );
};

/** "Expense claims awaiting you" on /approvals (FR-EXP-066). Decisions happen on the record page. Hidden when none;
 *  a failed read shows an error rather than a false "nothing waiting" (the AwaitingApprovalTile lesson). */
export const ExpenseClaimApprovalSection: React.FC<{ selectedClaimId?: string }> = ({ selectedClaimId }) => {
  const { t } = useTranslation(['common', 'expenseClaims']);
  const userId = useAuth().currentUser?.id;
  const { realRole } = useEffectiveRole();
  const { data, isPending, isError, refetch } = useExpenseClaimsAwaitingDecision();
  const search = useApprovalSearch();
  const rows = useMemo(() => claimsAwaitingViewer(data ?? [], userId, realRole).filter(({ claim }) => (
    selectedClaimId ? claim.id === selectedClaimId : matchesApprovalSearch(
      search, claim.claim_number, claim.title, claim.claimant?.full_name, claim.project?.name,
    )
  )), [data, userId, realRole, search, selectedClaimId]);
  const [evidenceClaimId, setEvidenceClaimId] = useState<string | null>(null);
  const rowIds = useMemo(() => rows.map(({ claim }) => claim.id), [rows]);
  const returnState = useRowReturnState();
  const { panelRef, remember } = useRowReturn({
    scope: 'expense-claims',
    rowIds,
    ready: !isPending && !isError,
    // Back brings the evidence preview that was open before the claim was followed.
    onRestore: (detail) => { if (detail?.startsWith('preview:')) setEvidenceClaimId(detail.slice(8)); },
  });
  if (isPending) return <div className="mb-4"><ListState variant="loading" rows={3} /></div>;
  if (isError) {
    return (
      <div className="mb-4">
        <ListState variant="error" title={t('expenses.approvals.errorTitle', 'Expense claims awaiting you could not be loaded.')}
          sub={t('expenses.approvals.errorSub', 'Procurement and timesheets below are unaffected.')} onRetry={() => void refetch()} />
      </div>
    );
  }
  if (rows.length === 0) return null;
  return (
    <section ref={panelRef} aria-label={t('expenses.approvals.label', 'Expense claims awaiting you')} className="mb-4">
      <Card seam>
        <CardHead className="rounded-t-lg">{t('expenses.approvals.heading', 'Expense claims awaiting you ({{count}})', { count: rows.length })}</CardHead>
        <ul className="divide-y divide-border rounded-b-lg border-t border-border">
          {rows.map(({ claim, route }) => (
            <li key={claim.id} data-return-row={claim.id} className="px-4 py-2.5 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <Link to={`/expenses/${claim.id}`} state={returnState} data-return-open="record" onClick={(e) => remember(e, claim.id, 'record', evidenceClaimId === claim.id ? `preview:${claim.id}` : undefined)} className="font-medium text-primary-text hover:underline">{claim.claim_number ?? claim.title}</Link>
                <span className="order-first w-full break-words font-medium sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{claim.title}</span>
                {claim.kind === 'advance' && <span className="text-muted-foreground">{expenseKindLabel(claim.kind, t)}</span>}
                {route?.isException && <StatusPill variant="warn">{t('imprest:plan.exception', 'Out of plan')}</StatusPill>}
                <span className="text-muted-foreground">{claim.claimant?.full_name ?? '—'}</span>
                <span className="tabular-nums">{formatCurrency(Number(claim.amount), claim.float?.currency ?? claim.currency)}</span>
                <Link to={`/expenses/${claim.id}`} state={returnState} data-return-open="decision" onClick={(e) => remember(e, claim.id, 'decision', evidenceClaimId === claim.id ? `preview:${claim.id}` : undefined)} className={buttonClasses('outline', 'sm')}>{t('expenseClaims:approvals.reviewDecision', 'Review and decide')}</Link>
                <Button variant="outline" size="sm" data-return-open="preview" aria-expanded={evidenceClaimId === claim.id} onClick={() => setEvidenceClaimId((current) => current === claim.id ? null : claim.id)}>
                  {t('expenses.approvals.previewEvidence', 'Preview claim evidence')}
                </Button>
              </div>
              {evidenceClaimId === claim.id && <ExpenseClaimEvidencePreview claim={claim} />}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
};
