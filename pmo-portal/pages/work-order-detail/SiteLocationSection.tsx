import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { ListState } from '@/src/components/blocks/ListState';
import { formatNumberExact } from '@/src/lib/format';
import { usePermission } from '@/src/auth/usePermission';
import { WorkOrderListsProvider } from '@/src/components/WorkOrderListsProvider';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import { useDsrStockMutations, useDsrStockSettings, useSiteLocations } from '@/src/hooks/useDsrStockIssue';

interface SiteLocationSectionProps {
  workOrderId: string;
  projectId: string;
  siteWarehouseId: string | null;
  areaId?: string | null;
  groupId?: string | null;
  /** The radius of the check-in area in metres; null while no area is set. */
  checkInRadius?: number | null;
  status?: string;
}

/** One place of the work order: its name, its value and, when it is set on another screen, the way there. */
const PlacementRow: React.FC<{ label: string; to?: string | null; linkText?: string; children: React.ReactNode }> = ({ label, to, linkText, children }) => (
  <div className="grid gap-x-4 gap-y-1 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="flex min-w-0 items-start justify-between gap-3 text-foreground">
      <div className="min-w-0 flex-1">{children}</div>
      {to && <Link to={to} aria-label={`${linkText}: ${label}`} className="shrink-0 font-medium text-primary-text hover:underline">{linkText}</Link>}
    </dd>
  </div>
);

/**
 * #2676: the work order's site location, where validated daily reports take material from. Shown only while the organisation's setting is on.
 *
 * #3249: the location is the work order's own `site_warehouse_id`, which the page's record read already carries, so this
 * section reads no second copy of the row; only the project's location options are read.
 *
 * #3846: while the organisation keeps areas or groups, the panel shows every place of the work order. Each one is still set where it
 * was set before: area and group in the order's edit form, the check-in area on the Crews screen.
 */
const SiteLocationBody: React.FC<SiteLocationSectionProps> = ({ workOrderId, projectId, siteWarehouseId, areaId = null, groupId = null, checkInRadius = null, status = '' }) => {
  const { t } = useTranslation('workOrders');
  const may = usePermission();
  const lists = useWorkOrderLists();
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
  if (!on && !lists.hasLists) return null;
  const canEdit = may('create', 'workOrder');
  const name = (options.data ?? []).find((o) => o.id === siteWarehouseId)?.name;
  const siteLocation = options.isError
    ? <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void options.refetch()} />
    : <>
      {canEdit ? (
        <WarehouseField label={t('siteLocation.label', 'Material for daily reports comes from')} value={siteWarehouseId ?? ''} disabled={setLocation.isPending}
          clearable placeholder={t('siteLocation.none', 'Not set')} warehouses={options.data ?? []} helper={t('siteLocation.help', 'A validated daily report issues its material from here to this work order.')}
          onChange={(v) => setLocation.mutate({ workOrderId, warehouseId: v || null }, {
            onSuccess: () => setSaved(v ? t('siteLocation.saved', 'Site location saved. The next validated report issues its material from here.') : t('siteLocation.cleared', 'Site location cleared')),
          })} />
      ) : (
        <p className="text-foreground">{name ?? t('siteLocation.none', 'Not set')}</p>
      )}
      {saved && !setLocation.isError && <p role="status" className="mt-2 text-[hsl(var(--success-text))]" data-testid="wo-site-location-saved">{saved}</p>}
      {setLocation.isError && <p role="alert" className="text-destructive">{t('siteLocation.error', "Couldn't save the site location")}</p>}
    </>;
  if (!lists.hasLists) return (
    <div ref={anchor} id="site-location">
      <RecordSection title={t('siteLocation.title', 'Site location')} data-testid="wo-site-location">{siteLocation}</RecordSection>
    </div>
  );
  const editTo = may('edit', 'workOrder', { record: { status } })
    ? `/projects/${encodeURIComponent(projectId)}/contract?wo=${encodeURIComponent(workOrderId)}&action=edit&from=wo` : null;
  const linkText = (set: boolean) => (set ? t('scope.change', 'Change') : t('scope.setUp', 'Set up'));
  const notSet = t('scope.notSet', 'Not set');
  return (
    <div ref={anchor} id="site-location">
      <RecordSection title={t('scope.placement', 'Site and placement')} data-testid="wo-site-location">
        <dl className="text-control">
          {(lists.liveAreas.length > 0 || areaId) && <PlacementRow label={t('scope.area', 'Area')} to={editTo} linkText={linkText(Boolean(areaId))}>
            {lists.areas.find((entry) => entry.id === areaId)?.name ?? notSet}
          </PlacementRow>}
          {(lists.liveGroups.length > 0 || groupId) && <PlacementRow label={t('scope.group', 'Group')} to={editTo} linkText={linkText(Boolean(groupId))}>
            {lists.groups.find((entry) => entry.id === groupId)?.name ?? notSet}
          </PlacementRow>}
          {on && <PlacementRow label={t('siteLocation.title', 'Site location')}>{siteLocation}</PlacementRow>}
          <PlacementRow label={t('scope.checkIn', 'Check-in area')} to={canEdit ? '/crews?view=roster' : null} linkText={linkText(checkInRadius !== null)}>
            {checkInRadius === null ? notSet : t('scope.radius', 'Radius {{m}} m', { m: formatNumberExact(checkInRadius) })}
          </PlacementRow>
        </dl>
      </RecordSection>
    </div>
  );
};

/** The area and group lists are read with the panel, so a page that never reaches it never asks for them. */
export const SiteLocationSection: React.FC<SiteLocationSectionProps> = (props) => (
  <WorkOrderListsProvider><SiteLocationBody {...props} /></WorkOrderListsProvider>
);
