import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { formatCurrency, formatDay } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useLinkedErpDocuments, useUnlinkErpDocument } from '@/src/hooks/useErpPurchaseLinks';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import { erpDoctypeLabel } from './erpLinkReasons';

import { DataTable, type Column } from '@/src/components/templates/table';
/**
 * FR-PFE-032 — the ERPNext documents linked to this purchase: number, type, date, amount, ERP status, marked "From
 * ERPNext". Read-only except Unlink (FR-PFE-031, Admin/Finance; the RPC is the authority). Renders nothing until a
 * document is linked, so a purchase without ERP documents keeps today's screen; the read is RLS-scoped, so an Engineer
 * (who reads no ERP purchase documents, 0350) sees nothing here.
 */
export const LinkedErpDocuments: React.FC<{ procurementId: string }> = ({ procurementId }) => {
  const { t } = useTranslation('finance');
  const headingId = useId();
  const query = useLinkedErpDocuments(procurementId);
  const unlink = useUnlinkErpDocument();
  const canUnlink = usePermission()('delete', 'erpPurchaseLink');
  const [confirming, setConfirming] = useState<ErpPurchaseRow | null>(null);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  const rows = query.data ?? [];
  if (!query.isError && rows.length === 0) return null;

  const close = () => { setConfirming(null); setUnlinkError(null); };
  const confirmUnlink = async () => {
    if (!confirming?.linkId) return;
    setUnlinkError(null);
    try {
      await unlink.mutateAsync(confirming.linkId);
      close();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setUnlinkError(detail ? `${headline} ${detail}` : headline);
    }
  };

  const columns: Column<ErpPurchaseRow>[] = [
    {
      key: 'document', header: t('erpPurchases.column.document', 'Document'), kind: 'primary',
      primaryTitle: (d) => d.name,
      cell: (d) => <span className="record-id font-semibold text-foreground">{d.name}</span>,
      secondaryCell: (d) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {erpDoctypeLabel(t, d.doctype)}
          <StatusPill variant="neutral">{t('erpLinks.fromErp', 'From ERPNext')}</StatusPill>
        </span>
      ),
    },
    { key: 'date', header: t('erpPurchases.column.date', 'Date'), kind: 'date', cell: (d) => formatDay(d.docDate) },
    {
      key: 'amount', header: t('erpPurchases.column.amount', 'Amount'), kind: 'money', align: 'num',
      cell: (d) => (d.grandTotal === null || !d.currency ? '—' : formatCurrency(d.grandTotal, d.currency)),
    },
    { key: 'status', header: t('erpPurchases.column.erpStatus', 'ERPNext status'), cell: (d) => d.erpStatus ?? '—' },
    ...(canUnlink ? [{
      key: 'actions', header: <span className="sr-only">{t('erpLinks.actions', 'Actions')}</span>, kind: 'actions' as const, size: 120,
      cell: (d: ErpPurchaseRow) => d.linkId ? (
        <Button size="sm" variant="outline" aria-label={t('erpLinks.unlinkOne', 'Unlink {{name}}', { name: d.name })}
          onClick={() => { setUnlinkError(null); setConfirming(d); }}>
          {t('erpLinks.unlink', 'Unlink')}
        </Button>
      ) : null,
    }] : []),
  ];

  return (
    // A panel of the record's Files tab: heading on the panel inset, table flush with its first column on the same inset.
    <RecordSection headingId={headingId} title={t('erpLinks.linkedTitle', 'Documents from ERPNext')} flush={!query.isError}>
      {query.isError ? (
        <ListState variant="error" title={t('erpLinks.linkedError', 'The documents from ERPNext could not be loaded.')} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable<ErpPurchaseRow>
          embedded
          rows={rows}
          columns={columns}
          rowKey={(d) => d.id}
          tableId="procurement-linked-erp-documents"
          accessibleName={t('erpLinks.linkedTitle', 'Documents from ERPNext')}
        />
      )}
      <ConfirmDialog
        open={confirming !== null}
        tone="destructive"
        title={t('erpLinks.unlinkTitle', 'Unlink {{name}}?', { name: confirming?.name ?? '' })}
        description={(
          <span className="block space-y-2">
            <span className="block">
              {t('erpLinks.unlinkBody', '{{name}} goes back to the ERPNext documents not in a purchase. The purchase keeps its status, and files on this document move to the purchase. Nothing changes in ERPNext.', { name: confirming?.name ?? '' })}
            </span>
            {unlinkError && <span role="alert" className="block text-destructive-text">{unlinkError}</span>}
          </span>
        )}
        confirmLabel={t('erpLinks.unlink', 'Unlink')}
        cancelLabel={t('erpLinks.cancel', 'Cancel')}
        loading={unlink.isPending}
        onConfirm={() => void confirmUnlink()}
        onCancel={close}
      />
    </RecordSection>
  );
};
