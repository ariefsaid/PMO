import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import type { MaterialProgress, MaterialProgressItem } from '@/src/lib/db/workOrderMaterialProgress';
import { useWorkOrderMaterialProgress } from '@/src/hooks/useWorkOrderMaterialProgress';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatQuantity } from '@/src/lib/stockFormat';
import { DataTable, type Column } from '@/src/components/templates/table';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';

/**
 * Warning above a work order's stock (#2674, FR-MIP-020): items issued further ahead of the work order's progress than the
 * organisation's threshold. Information only: it blocks nothing, and renders nothing when the threshold is unset, nothing warns,
 * or the data is absent. It reads nothing itself: the page passes the comparison it already holds (#3344).
 */
export const MaterialProgressBanner: React.FC<{ progress: MaterialProgress | undefined | null }> = ({ progress }) => {
  const { t } = useTranslation('stock');
  const warned = (progress?.items ?? []).filter((i) => i.warn);
  if (!progress || progress.thresholdPct === null || progress.progressPct === null || warned.length === 0) return null;
  const fmt = (n: number) => formatQuantity(String(n), getNumberLocale());
  const columns: Column<MaterialProgressItem>[] = [
    {
      key: 'item',
      header: t('siteWork.materialProgress.banner.item'),
      rowHeader: true,
      cell: (i) => i.itemName,
    },
    {
      key: 'issued',
      header: t('siteWork.materialProgress.banner.issued'),
      align: 'num',
      cell: (i) => `${fmt(i.issuedPct ?? 0)}%`,
    },
    {
      key: 'ahead',
      header: t('siteWork.materialProgress.banner.ahead'),
      align: 'num',
      cell: (i) => t('siteWork.materialProgress.banner.points', { gap: fmt(i.gapPp ?? 0) }),
    },
  ];
  return (
    <StatusNotice tone="warning" density="roomy" flow role="status">
      <p className="font-semibold">{t('siteWork.materialProgress.banner.title', { count: warned.length })}</p>
      <p className="mt-1">{t('siteWork.materialProgress.banner.body', { threshold: fmt(progress.thresholdPct), progress: fmt(progress.progressPct) })}</p>
      <div className="mt-2 max-w-xl">
        <DataTable<MaterialProgressItem>
          embedded
          sortable={false}
          compactRows
          rows={warned}
          columns={columns}
          rowKey={(i) => i.itemId}
          tableId="wo-material-progress-banner"
          accessibleName={t('siteWork.materialProgress.banner.title', { count: warned.length })}
        />
      </div>
    </StatusNotice>
  );
};

/** For a page whose own read does not carry the comparison: reads it here (#2674). Outside the app's providers there is nothing
 *  to read, so it renders nothing. */
const Inner: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const q = useWorkOrderMaterialProgress(workOrderId);
  return <MaterialProgressBanner progress={q.data} />;
};

export const WorkOrderMaterialProgressBanner: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const auth = useContext(AuthContext);
  const hasProviders = Boolean(auth);
  return hasProviders ? <Inner workOrderId={workOrderId} /> : null;
};
