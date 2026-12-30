/* Bulk approval confirmation for procurement rows in the unified approvals inbox. */
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import { formatCurrency } from '@/src/lib/format';

export function ProcurementBulkConfirm({
  controller,
  procurements,
}: {
  controller: ProcurementBulkController;
  procurements: ProcurementWithRefs[];
}) {
  const { t } = useTranslation();
  if (!controller.confirmOpen || controller.effectiveSelected.size === 0) return null;
  const selectedRows = procurements.filter((row) => controller.effectiveSelected.has(row.id));
  const count = selectedRows.length;
  const evidenceLimit = 8;
  const title = count === 1
    ? t('procurement:procurementBulk.confirmTitleOne', 'Approve 1 purchase request?')
    : t('procurement:procurementBulk.confirmTitleMany', 'Approve {{count}} purchase requests?', { count });

  return (
    <ConfirmDialog
      open
      tone="default"
      title={title}
      description={(
        <span className="block">
          {t('procurement:procurementBulk.confirmDescription', 'Each purchase is approved separately. If one cannot be approved, the others can still be completed.')}
          <span className="mt-2 block space-y-0.5">
            {selectedRows.slice(0, evidenceLimit).map((row) => (
              <span key={row.id} className="block text-control">
                {row.title} · <span className="tabular">{formatCurrency(row.total_value, row.currency)}</span>
              </span>
            ))}
            {count > evidenceLimit && (
              <span className="block text-control text-muted-foreground">
                {t('procurement:procurementBulk.confirmMore', '{{count}} more selected', { count: count - evidenceLimit })}
              </span>
            )}
          </span>
        </span>
      )}
      confirmLabel={t('procurement:procurementBulk.approveN', 'Approve {{count}}', { count })}
      loading={controller.running}
      onCancel={() => controller.setConfirmOpen(false)}
      onConfirm={controller.commit}
    />
  );
}
