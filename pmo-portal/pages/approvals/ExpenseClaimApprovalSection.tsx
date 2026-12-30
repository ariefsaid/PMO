import React from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import type { ExpenseClaimAwaiting } from '@/src/hooks/useExpenseClaims';
import { ReceiptPreviewButton } from '@/src/components/documents/targets/ReceiptPreviewButton';
import { useExpenseReceipts } from '@/src/hooks/useExpenseReceipts';
import type { ExpenseReceiptRow } from '@/src/lib/db/expenseReceipts';
import { claimAmountLabel } from './decisionQueueItems';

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
        amount={claimAmountLabel(claim) ?? '—'}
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
