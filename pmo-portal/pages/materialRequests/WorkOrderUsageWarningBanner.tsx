import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { useContractOrderReads } from '@/src/components/contract/ContractOrderReads';
import { useInstalledUsageWarnings } from '@/src/hooks/useMaterialRequests';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatQuantity } from '@/src/lib/stockFormat';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import type { InstalledUsageWarning } from '@/src/lib/db/materialRequests';

/**
 * Items on a work order whose INSTALLED material has reached the usage warning share of plan (usage-warning spec FR-UW-006).
 * Information only: an unavailable check offers retry without blocking work.
 * Outside the app's providers there is nothing to read, so it renders nothing.
 */
const Inner: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const { t } = useTranslation('materialRequests');
  const shared = useContractOrderReads();
  const individual = useInstalledUsageWarnings(workOrderId, !shared);
  const query = shared ? { ...shared.alerts, data: shared.alerts.data?.warnings[workOrderId] ?? [] } : individual;
  if (query.isError) return <ListState variant="error" quiet title={t('usage.warningLoadError', 'Material usage warnings are unavailable.')} onRetry={() => void query.refetch()} />;
  const rows = query.data ?? [];
  if (rows.length === 0) return null;
  const fmt = (n: number) => formatQuantity(String(n), getNumberLocale());
  const columns: Column<InstalledUsageWarning>[] = [
    {
      key: 'item',
      header: t('usage.cardItem', 'Item'),
      rowHeader: true,
      cell: (r) => r.itemName,
    },
    {
      key: 'installed',
      header: t('usage.cardInstalled', 'Installed'),
      align: 'num',
      cell: (r) => <>{fmt(r.installedQty)} <span className="text-muted-foreground">{r.unit}</span></>,
    },
    {
      key: 'plan',
      header: t('usage.cardPlan', 'Planned'),
      align: 'num',
      cell: (r) => <>{fmt(r.planQty)} <span className="text-muted-foreground">{r.unit}</span></>,
    },
    {
      key: 'threshold',
      header: t('usage.cardThreshold', 'Warning at'),
      align: 'num',
      cell: (r) => `${fmt(r.threshold)}%`,
    },
  ];
  return (
    <div role="status" className="mb-2 text-control text-warning-foreground" data-testid="wo-usage-warning">
      <p className="font-semibold">{t('usage.cardTitle', 'Installed material past the usage warning')}</p>
      <div className="mt-1 max-w-xl">
        <DataTable<InstalledUsageWarning>
          embedded
          sortable={false}
          compactRows
          rows={rows}
          columns={columns}
          rowKey={(r) => r.itemId}
          tableId="wo-usage-warning"
          accessibleName={t('usage.cardTitle', 'Installed material past the usage warning')}
        />
      </div>
    </div>
  );
};

export const WorkOrderUsageWarningBanner: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const auth = useContext(AuthContext);
  return auth ? <Inner workOrderId={workOrderId} /> : null;
};
