import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { SelectField } from '@/src/components/blocks/fields';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useDsrStockMutations, useDsrStockSettings, useSiteLocations } from '@/src/hooks/useDsrStockIssue';

/**
 * #2676: the work order's site location, where validated daily reports take material from. Shown only while the organisation's setting is on.
 *
 * #3249: the location is the work order's own `site_warehouse_id`, which the page's record read already carries, so this
 * section reads no second copy of the row; only the project's location options are read.
 */
export const SiteLocationSection: React.FC<{ workOrderId: string; projectId: string; siteWarehouseId: string | null }> = ({ workOrderId, projectId, siteWarehouseId }) => {
  const { t } = useTranslation('workOrders');
  const may = usePermission();
  const on = useDsrStockSettings().data?.enabled === true;
  const options = useSiteLocations(projectId, on);
  const { setLocation } = useDsrStockMutations();
  const [saved, setSaved] = useState<string | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  const ready = on;
  // The report's "set the site location" link lands here.
  useEffect(() => {
    if (ready && hash === '#site-location') anchor.current?.scrollIntoView?.({ block: 'center' });
  }, [ready, hash]);
  if (!on) return null;
  if (options.isError) return <RecordSection title={t('siteLocation.title', 'Site location')}><ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void options.refetch()} /></RecordSection>;
  const canEdit = may('create', 'workOrder');
  const name = (options.data ?? []).find((o) => o.id === siteWarehouseId)?.name;
  return (
    <div ref={anchor} id="site-location">
    <RecordSection title={t('siteLocation.title', 'Site location')} data-testid="wo-site-location">
      {canEdit ? (
        <SelectField label={t('siteLocation.label', 'Material for daily reports comes from')} value={siteWarehouseId ?? ''} disabled={setLocation.isPending}
          onChange={(v) => setLocation.mutate({ workOrderId, warehouseId: v || null }, {
            onSuccess: () => setSaved(v ? t('siteLocation.saved', 'Site location saved. The next validated report issues its material from here.') : t('siteLocation.cleared', 'Site location cleared')),
          })}
          options={[{ value: '', label: t('siteLocation.none', 'Not set') }, ...(options.data ?? []).map((o) => ({ value: o.id, label: o.name }))]}
          helper={t('siteLocation.help', 'A validated daily report issues its material from here to this work order.')} />
      ) : (
        <p className="text-foreground">{name ?? t('siteLocation.none', 'Not set')}</p>
      )}
      {saved && !setLocation.isError && <p role="status" className="mt-2 text-[hsl(var(--success-text))]" data-testid="wo-site-location-saved">{saved}</p>}
      {setLocation.isError && <p role="alert" className="text-destructive">{t('siteLocation.error', "Couldn't save the site location")}</p>}
    </RecordSection>
    </div>
  );
};
